import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { buildPeoplePayload, buildProjectPeople } from "../../lib/workspaces.ts";
import { hashPassword } from "../../lib/auth.ts";
import { db } from "../../lib/db.ts";
import workspaceHandler from "../workspace.mts";

// R6 (R6-PACKAGE §2.4): the People surface — payload privacy (emails
// are Admin-only), role changes behind the last-Admin guard, soft
// removal with open-task unassignment, leaving, ownership transfer,
// and the project panel's derived truth list (Panel C).

const BASE = "https://tasketra.com";

type World = {
  owner: Awaited<ReturnType<typeof createTestUser>>;
  member: Awaited<ReturnType<typeof createTestUser>>;
  workspaceId: string;
  project: { id: string; name: string };
  memberRowId: string;
};

async function buildWorld(): Promise<World> {
  const owner = await createTestUser("ppl-owner@example.com");
  const member = await createTestUser("ppl-member@example.com");
  const database = db();
  await database.sql`UPDATE users SET display_name = 'Pat Member' WHERE id = ${member.id}`;
  const [ws] = await database.sql`
    INSERT INTO workspaces (created_by, name) VALUES (${owner.id}, 'Pat Team') RETURNING id
  `;
  await database.sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
    VALUES (${ws.id}, ${owner.id}, ${owner.email}, 'admin', 'active', now())
  `;
  const [mrow] = await database.sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
    VALUES (${ws.id}, ${member.id}, ${member.email}, 'member', 'active', now())
    RETURNING id
  `;
  const project = await createTestProject(owner.id, "People Project");
  await database.sql`UPDATE projects SET workspace_id = ${ws.id} WHERE id = ${project.id}`;
  return { owner, member, workspaceId: ws.id, project, memberRowId: mrow.id };
}

describe("R6 — People payloads and membership lifecycle", () => {
  beforeAll(setupTestDb);
  afterAll(teardownTestDb);
  beforeEach(resetTestDb);

  it("payload privacy: members see names and roles; emails are Admin-only", async () => {
    const w = await buildWorld();
    const asAdmin = await buildPeoplePayload(db(), w.workspaceId, w.owner.id);
    const adminMember = asAdmin!.members.find((m: any) => m.userId === w.member.id);
    expect(adminMember!.email).toBe("ppl-member@example.com");
    const asMember = await buildPeoplePayload(db(), w.workspaceId, w.member.id);
    const memberView = asMember!.members.find((m: any) => m.userId === w.owner.id);
    expect(memberView!.email).toBeNull();
    expect(asAdmin!.workspace.displayName).toBe("Pat Team");
    expect(asAdmin!.workspace.seatsUsed).toBe(2);
    expect(asAdmin!.workspace.cap).toBe(25);
  });

  it("display name falls back to \"{creator}'s team\" until an Admin renames", async () => {
    const owner = await createTestUser("ppl-noname@example.com");
    const database = db();
    await database.sql`UPDATE users SET display_name = 'Nia Creator' WHERE id = ${owner.id}`;
    const [ws] = await database.sql`INSERT INTO workspaces (created_by) VALUES (${owner.id}) RETURNING id`;
    await database.sql`
      INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
      VALUES (${ws.id}, ${owner.id}, ${owner.email}, 'admin', 'active', now())
    `;
    const payload = await buildPeoplePayload(database, ws.id, owner.id);
    expect(payload!.workspace.displayName).toBe("Nia Creator's team");
    const renamed = await workspaceHandler(asUser(owner, {
      method: "POST", url: `${BASE}/api/workspace?action=rename`,
      body: { workspaceId: ws.id, name: "Nia Studio" },
    }));
    expect(renamed.status).toBe(200);
    const after = await buildPeoplePayload(database, ws.id, owner.id);
    expect(after!.workspace.displayName).toBe("Nia Studio");
  });

  it("role changes: an Admin promotes and demotes; a plain member cannot", async () => {
    const w = await buildWorld();
    const promote = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=role`,
      body: { workspaceId: w.workspaceId, rowId: w.memberRowId, role: "admin" },
    }));
    expect(promote.status).toBe(200);
    const demote = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=role`,
      body: { workspaceId: w.workspaceId, rowId: w.memberRowId, role: "member" },
    }));
    expect(demote.status).toBe(200);
    const denied = await workspaceHandler(asUser(w.member, {
      method: "POST", url: `${BASE}/api/workspace?action=role`,
      body: { workspaceId: w.workspaceId, rowId: w.memberRowId, role: "admin" },
    }));
    expect(denied.status).toBe(403);
  });

  it("removal is soft: the row stays as the record, open tasks unassign, completed keep attribution, re-invite creates a fresh row", async () => {
    const w = await buildWorld();
    const database = db();
    await database.sql`
      INSERT INTO tasks (project_id, title, status, owner_name, owner_user_id)
      VALUES (${w.project.id}, 'Open mine', 'in_progress', 'Pat Member', ${w.member.id}),
             (${w.project.id}, 'Done mine', 'done', 'Pat Member', ${w.member.id})
    `;
    const res = await workspaceHandler(asUser(w.owner, {
      method: "DELETE", url: `${BASE}/api/workspace?workspaceId=${w.workspaceId}&rowId=${w.memberRowId}`,
    }));
    expect(res.status).toBe(200);
    expect((await jsonBody<any>(res)).unassignedOpenTasks).toBe(1);
    const [row] = await database.sql`SELECT deleted_at FROM workspace_members WHERE id = ${w.memberRowId}`;
    expect(row.deleted_at).not.toBeNull();
    const tasks = await database.sql`
      SELECT title, owner_user_id, owner_name FROM tasks WHERE project_id = ${w.project.id} ORDER BY title
    `;
    const done = tasks.find((t: any) => t.title === "Done mine");
    const open = tasks.find((t: any) => t.title === "Open mine");
    expect(open!.owner_user_id).toBeNull();
    expect(done!.owner_user_id).toBe(w.member.id);
    expect(done!.owner_name).toBe("Pat Member");
    // Re-invite: a FRESH row, the removed one untouched.
    const reinvite = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=invite`,
      body: { workspaceId: w.workspaceId, email: "ppl-member@example.com" },
    }));
    expect(reinvite.status).toBe(201);
    const rows = await database.sql`
      SELECT id, status, deleted_at FROM workspace_members
      WHERE workspace_id = ${w.workspaceId} AND invited_email = 'ppl-member@example.com' ORDER BY deleted_at DESC NULLS LAST
    `;
    expect(rows.length).toBe(2);
    expect(rows[1].status).toBe("invited");
    expect(rows[1].deleted_at).toBeNull();
  });

  it("leave: a member ends their own membership; the creator cannot leave their own workspace", async () => {
    const w = await buildWorld();
    const database = db();
    const [ownerRow] = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND user_id = ${w.owner.id}
    `;
    const creatorLeave = await workspaceHandler(asUser(w.owner, {
      method: "DELETE", url: `${BASE}/api/workspace?workspaceId=${w.workspaceId}&rowId=${ownerRow.id}`,
    }));
    expect(creatorLeave.status).toBe(400);
    const leave = await workspaceHandler(asUser(w.member, {
      method: "DELETE", url: `${BASE}/api/workspace?workspaceId=${w.workspaceId}&rowId=${w.memberRowId}`,
    }));
    expect(leave.status).toBe(200);
    const [row] = await database.sql`SELECT deleted_at FROM workspace_members WHERE id = ${w.memberRowId}`;
    expect(row.deleted_at).not.toBeNull();
  });

  it("transfer: owner-only, password-checked, target must be an Admin; the previous owner stays Admin", async () => {
    const w = await buildWorld();
    const database = db();
    // The fixture password is known: set the owner's to a known value.
    await database.sql`UPDATE users SET password_hash = ${await hashPassword("owner-password-123")} WHERE id = ${w.owner.id}`;
    // Member is not an Admin yet — transfer must refuse.
    const early = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=transfer`,
      body: { workspaceId: w.workspaceId, newOwnerId: w.member.id, password: "owner-password-123" },
    }));
    expect(early.status).toBe(400);
    await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=role`,
      body: { workspaceId: w.workspaceId, rowId: w.memberRowId, role: "admin" },
    }));
    const wrongPw = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=transfer`,
      body: { workspaceId: w.workspaceId, newOwnerId: w.member.id, password: "not-the-password" },
    }));
    expect(wrongPw.status).toBe(400);
    const ok = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=transfer`,
      body: { workspaceId: w.workspaceId, newOwnerId: w.member.id, password: "owner-password-123" },
    }));
    expect(ok.status).toBe(200);
    const [ws] = await database.sql`SELECT created_by FROM workspaces WHERE id = ${w.workspaceId}`;
    expect(ws.created_by).toBe(w.member.id);
    const payload = await buildPeoplePayload(database, w.workspaceId, w.owner.id);
    const oldOwner = payload!.members.find((m: any) => m.userId === w.owner.id);
    expect(oldOwner!.role).toBe("admin");
  });

  it("Panel C: the project people list is derived — workspace members marked, legacy-only members marked, CCB stays on legacy rows", async () => {
    const w = await buildWorld();
    const database = db();
    const legacyOnly = await createTestUser("ppl-legacy@example.com");
    await database.sql`
      INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at, is_ccb_reviewer)
      VALUES (${w.project.id}, ${legacyOnly.id}, ${legacyOnly.email}, 'active', now(), true)
    `;
    const payload = await buildProjectPeople(database, w.project.id, w.owner.id);
    const markers = new Map(payload!.people.map((p: any) => [p.userId, p]));
    expect(markers.get(w.owner.id)?.marker).toBe("Project owner");
    expect(markers.get(w.member.id)?.marker).toBe("via your workspace");
    const legacy = markers.get(legacyOnly.id);
    expect(legacy?.marker).toBe("added to this project");
    expect(legacy?.isCcbReviewer).toBe(true);
    expect(legacy?.legacyRowId).toBeTruthy();
    expect(payload!.viewerIsWorkspaceAdmin).toBe(true);
    const memberView = await buildProjectPeople(database, w.project.id, w.member.id);
    expect(memberView!.viewerIsWorkspaceAdmin).toBe(false);
  });

  it("summary: the Account card data — own workspace, other memberships, actionable invitations", async () => {
    const w = await buildWorld();
    const res = await workspaceHandler(asUser(w.member, { method: "GET", url: `${BASE}/api/workspace` }));
    expect(res.status).toBe(200);
    const body = await jsonBody<any>(res);
    expect(body.ownWorkspace).toBeNull();
    expect(body.memberships.some((m: any) => m.workspaceId === w.workspaceId)).toBe(true);
    const ownerRes = await workspaceHandler(asUser(w.owner, { method: "GET", url: `${BASE}/api/workspace` }));
    const ownerBody = await jsonBody<any>(ownerRes);
    expect(ownerBody.ownWorkspace.displayName).toBe("Pat Team");
    expect(ownerBody.ownWorkspace.seatsUsed).toBe(2);
  });
});
