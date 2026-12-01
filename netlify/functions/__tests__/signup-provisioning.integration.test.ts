import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, asUser, jsonBody } from "./fixtures.ts";
import { markEmailVerified } from "../../lib/emailVerification.ts";
import { db } from "../../lib/db.ts";
import registerHandler from "../auth-register.mts";
import projectsHandler from "../projects.mts";

// R6 (§2.6): signup provisioning — a new account is born with its
// workspace and its creator-admin membership, in the same statement
// as the user row; and email verification LINKS workspace invitations
// to the account without ever accepting them (SR-1.1: acceptance is
// the invitee's own act).

const BASE = "https://tasketra.com";

function registerRequest(email: string, ip: string) {
  return new Request(`${BASE}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-nf-client-connection-ip": ip },
    body: JSON.stringify({ email, password: "correcthorse123" }),
  });
}

describe("R6 — signup provisioning and verification linking", () => {
  beforeAll(setupTestDb);
  afterAll(teardownTestDb);
  beforeEach(resetTestDb);

  it("register: the account, its workspace, and its creator-admin membership land together", async () => {
    const res = await registerHandler(registerRequest("prov-new@example.com", "203.0.113.41"));
    expect(res.status).toBe(201);
    const database = db();
    const [user] = await database.sql`SELECT id FROM users WHERE email = 'prov-new@example.com'`;
    expect(user).toBeTruthy();
    const [ws] = await database.sql`SELECT id, name FROM workspaces WHERE created_by = ${user.id}`;
    expect(ws).toBeTruthy();
    expect(ws.name).toBeNull();
    const [membership] = await database.sql`
      SELECT role, status, joined_at FROM workspace_members WHERE workspace_id = ${ws.id} AND user_id = ${user.id}
    `;
    expect(membership.role).toBe("admin");
    expect(membership.status).toBe("active");
    expect(membership.joined_at).not.toBeNull();
    // Exactly one workspace per account — the invariant holds from birth.
    const all = await database.sql`SELECT id FROM workspaces WHERE created_by = ${user.id}`;
    expect(all.length).toBe(1);
  });

  it("register: a duplicate signup fails whole — no second workspace appears", async () => {
    expect((await registerHandler(registerRequest("prov-dupe@example.com", "203.0.113.42"))).status).toBe(201);
    const dupe = await registerHandler(registerRequest("prov-dupe@example.com", "203.0.113.42"));
    expect(dupe.status).toBe(409);
    const database = db();
    const users = await database.sql`SELECT id FROM users WHERE email = 'prov-dupe@example.com'`;
    expect(users.length).toBe(1);
    const workspaces = await database.sql`SELECT id FROM workspaces WHERE created_by = ${users[0].id}`;
    expect(workspaces.length).toBe(1);
  });

  it("the new account's first project is born inside its workspace", async () => {
    const res = await registerHandler(registerRequest("prov-proj@example.com", "203.0.113.43"));
    expect(res.status).toBe(201);
    const cookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(cookie).toContain("tasketra_session=");
    // Project creation requires a verified email (the pre-R6 rule) —
    // verify, then create with the same session.
    const database0 = db();
    const [newUser] = await database0.sql`SELECT id FROM users WHERE email = 'prov-proj@example.com'`;
    await markEmailVerified(database0, newUser.id);
    const created = await projectsHandler(new Request(`${BASE}/api/projects`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "First Project" }),
    }));
    expect(created.status).toBe(201);
    const { project } = await jsonBody<any>(created);
    const database = db();
    const [row] = await database.sql`SELECT workspace_id FROM projects WHERE id = ${project.id}`;
    const [user] = await database.sql`SELECT id FROM users WHERE email = 'prov-proj@example.com'`;
    const [ws] = await database.sql`SELECT id FROM workspaces WHERE created_by = ${user.id}`;
    expect(row.workspace_id).toBe(ws.id);
  });

  it("verification links a pending workspace invitation to the account — and does NOT accept it", async () => {
    const database = db();
    // Someone else's workspace, with an invitation out to the new email.
    const host = await createTestUser("prov-host@example.com");
    const [ws] = await database.sql`INSERT INTO workspaces (created_by) VALUES (${host.id}) RETURNING id`;
    await database.sql`
      INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
      VALUES (${ws.id}, ${host.id}, ${host.email}, 'admin', 'active', now())
    `;
    const [invite] = await database.sql`
      INSERT INTO workspace_members (workspace_id, invited_email, role, status, invited_by)
      VALUES (${ws.id}, 'prov-guest@example.com', 'member', 'invited', ${host.id})
      RETURNING id
    `;
    const res = await registerHandler(registerRequest("prov-guest@example.com", "203.0.113.44"));
    expect(res.status).toBe(201);
    const [guest] = await database.sql`SELECT id FROM users WHERE email = 'prov-guest@example.com'`;
    await markEmailVerified(database, guest.id);
    const [row] = await database.sql`SELECT user_id, status FROM workspace_members WHERE id = ${invite.id}`;
    expect(row.user_id).toBe(guest.id);
    expect(row.status).toBe("invited");
  });

  it("the summary endpoint sees the provisioned workspace immediately", async () => {
    const res = await registerHandler(registerRequest("prov-sum@example.com", "203.0.113.45"));
    expect(res.status).toBe(201);
    const database = db();
    const [user] = await database.sql`SELECT id FROM users WHERE email = 'prov-sum@example.com'`;
    const summaryRes = await (await import("../workspace.mts")).default(
      asUser({ cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "" } as any, { method: "GET", url: `${BASE}/api/workspace` })
    );
    expect(summaryRes.status).toBe(200);
    const body = await jsonBody<any>(summaryRes);
    expect(body.ownWorkspace).toBeTruthy();
    expect(body.ownWorkspace.workspaceId).toBeTruthy();
    void user;
  });
});
