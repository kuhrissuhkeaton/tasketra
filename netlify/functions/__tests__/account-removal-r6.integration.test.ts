import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser } from "./fixtures.ts";
import { previewRemoval, deleteOwnAccount } from "../../lib/accountRemoval.ts";
import { db } from "../../lib/db.ts";

// R6 (SR-5.2): account deletion's three workspace cases. Case 3
// (active subscription) is the pre-existing blocker, covered by the
// account suites; R6 adds case 1 (a shared workspace blocks, with the
// transfer/remove exits) and case 2 (an ordinary member's deletion
// proceeds and their memberships end as soft-removed records).

const noBlob = async (_key: string) => {};

async function workspaceWith(ownerId: string, ownerEmail: string) {
  const database = db();
  const [ws] = await database.sql`INSERT INTO workspaces (created_by) VALUES (${ownerId}) RETURNING id`;
  await database.sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
    VALUES (${ws.id}, ${ownerId}, ${ownerEmail}, 'admin', 'active', now())
  `;
  return ws.id as string;
}

async function addMember(workspaceId: string, user: { id: string; email: string }) {
  const database = db();
  const [row] = await database.sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
    VALUES (${workspaceId}, ${user.id}, ${user.email}, 'member', 'active', now())
    RETURNING id
  `;
  return row.id as string;
}

describe("R6 SR-5.2 — account deletion and workspaces", () => {
  beforeAll(setupTestDb);
  afterAll(teardownTestDb);
  beforeEach(resetTestDb);

  it("case 1: a creator with other active members is blocked — preview names it, self-delete refuses", async () => {
    const database = db();
    const owner = await createTestUser("del-owner@example.com");
    const member = await createTestUser("del-member@example.com");
    const wsId = await workspaceWith(owner.id, owner.email);
    await addMember(wsId, member);
    const preview = await previewRemoval(database, owner.id, { id: "site-admin", email: "admin@example.com" });
    expect(preview!.sharedWorkspaces.length).toBe(1);
    expect(preview!.blockers.map((b) => b.code)).toContain("shared_workspace");
    const attempt = await deleteOwnAccount(database, owner.id, null, noBlob);
    expect(attempt.ok).toBe(false);
    if (!attempt.ok) {
      expect(attempt.status).toBe(409);
      expect(attempt.error).toMatch(/Transfer ownership/);
    }
    // Nothing was deleted.
    const [user] = await database.sql`SELECT id FROM users WHERE id = ${owner.id}`;
    expect(user).toBeTruthy();
  });

  it("case 1 exit: once the other members are removed, the same deletion proceeds", async () => {
    const database = db();
    const owner = await createTestUser("del-owner2@example.com");
    const member = await createTestUser("del-member2@example.com");
    const wsId = await workspaceWith(owner.id, owner.email);
    const memberRow = await addMember(wsId, member);
    await database.sql`UPDATE workspace_members SET deleted_at = now() WHERE id = ${memberRow}`;
    const preview = await previewRemoval(database, owner.id, { id: "site-admin", email: "admin@example.com" });
    expect(preview!.sharedWorkspaces.length).toBe(0);
    const done = await deleteOwnAccount(database, owner.id, null, noBlob);
    expect(done.ok).toBe(true);
    const gone = await database.sql`SELECT id FROM workspaces WHERE id = ${wsId}`;
    expect(gone.length).toBe(0);
  });

  it("case 2: an ordinary member's deletion proceeds; their membership row remains, soft-removed, with their email as the record", async () => {
    const database = db();
    const owner = await createTestUser("del-owner3@example.com");
    const member = await createTestUser("del-member3@example.com");
    const wsId = await workspaceWith(owner.id, owner.email);
    const memberRow = await addMember(wsId, member);
    // The member also has their own solo workspace (provisioned shape).
    await workspaceWith(member.id, member.email);
    const done = await deleteOwnAccount(database, member.id, null, noBlob);
    expect(done.ok).toBe(true);
    const [row] = await database.sql`
      SELECT deleted_at, user_id, invited_email FROM workspace_members WHERE id = ${memberRow}
    `;
    expect(row).toBeTruthy();
    expect(row.deleted_at).not.toBeNull();
    expect(row.user_id).toBeNull();
    expect(row.invited_email).toBe("del-member3@example.com");
    // The host's workspace survives intact.
    const [ws] = await database.sql`SELECT id FROM workspaces WHERE id = ${wsId}`;
    expect(ws).toBeTruthy();
  });
});
