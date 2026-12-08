import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { createWorkspaceInvite, hashInviteToken } from "../../lib/workspaces.ts";
import { db } from "../../lib/db.ts";
import workspaceHandler from "../workspace.mts";
import invitePublicHandler from "../workspace-invite-public.mts";

// R6 T6 (R6-PACKAGE §2.3/§6): the workspace invite lifecycle — send,
// land, accept, decline, revoke, resend, expiry, suspension — plus the
// bounded-disclosure rules: the landing payload carries the team name
// and the inviter's name ONLY, and acceptance is always the invitee's
// own act (SR-1.1), never a side effect of having an account.

const BASE = "https://tasketra.com";

type World = {
  owner: Awaited<ReturnType<typeof createTestUser>>;
  workspaceId: string;
  project: { id: string; name: string };
};

async function buildWorld(): Promise<World> {
  const owner = await createTestUser("inv-owner@example.com");
  const database = db();
  await database.sql`UPDATE users SET display_name = 'Ivy Owner' WHERE id = ${owner.id}`;
  const [ws] = await database.sql`
    INSERT INTO workspaces (created_by, name) VALUES (${owner.id}, 'Ivy Studio') RETURNING id
  `;
  await database.sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
    VALUES (${ws.id}, ${owner.id}, ${owner.email}, 'admin', 'active', now())
  `;
  const project = await createTestProject(owner.id, "Secret Project Name");
  await database.sql`UPDATE projects SET workspace_id = ${ws.id} WHERE id = ${project.id}`;
  return { owner, workspaceId: ws.id, project };
}

const inviteViaApi = (w: World, email: string) =>
  workspaceHandler(asUser(w.owner, {
    method: "POST", url: `${BASE}/api/workspace?action=invite`,
    body: { workspaceId: w.workspaceId, email },
  }));

const landing = (token: string) =>
  invitePublicHandler(new Request(`${BASE}/api/workspace-invite-public?token=${encodeURIComponent(token)}`, { method: "GET" }));

const respond = (user: { cookie: string } | null, action: "accept" | "decline", token?: string) => {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (user) headers.cookie = user.cookie;
  return invitePublicHandler(new Request(`${BASE}/api/workspace-invite-public`, {
    method: "POST", headers, body: JSON.stringify({ action, token }),
  }));
};

describe("R6 T6 — workspace invite lifecycle", () => {
  beforeAll(setupTestDb);
  afterAll(teardownTestDb);
  beforeEach(resetTestDb);

  it("send: creates an invited row with a hashed token; an existing account is linked at creation", async () => {
    const w = await buildWorld();
    const existing = await createTestUser("inv-existing@example.com");
    const res = await inviteViaApi(w, "inv-existing@example.com");
    expect(res.status).toBe(201);
    const body = await jsonBody<any>(res);
    expect(body.toast).toBe("Invitation sent to inv-existing@example.com. They'll see your team name and your name — nothing else.");
    const database = db();
    const [row] = await database.sql`
      SELECT * FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-existing@example.com'
    `;
    expect(row.status).toBe("invited");
    expect(row.user_id).toBe(existing.id);
    expect(row.invite_token_hash).toBeTruthy();
    expect(String(row.invite_token_hash)).not.toContain("tk_");
    // A brand-new email stays unlinked until the account exists.
    const res2 = await inviteViaApi(w, "inv-new@example.com");
    expect(res2.status).toBe(201);
    const [row2] = await database.sql`
      SELECT * FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-new@example.com'
    `;
    expect(row2.user_id).toBeNull();
  });

  it("send: duplicates and existing members are refused plainly; non-Admins cannot send", async () => {
    const w = await buildWorld();
    expect((await inviteViaApi(w, "inv-dup@example.com")).status).toBe(201);
    const dup = await inviteViaApi(w, "inv-dup@example.com");
    expect(dup.status).toBe(400);
    expect((await jsonBody<any>(dup)).error).toMatch(/already has a pending invitation/);
    const memberRes = await inviteViaApi(w, "inv-owner@example.com");
    expect(memberRes.status).toBe(400);
    const outsider = await createTestUser("inv-outsider@example.com");
    const denied = await workspaceHandler(asUser(outsider, {
      method: "POST", url: `${BASE}/api/workspace?action=invite`,
      body: { workspaceId: w.workspaceId, email: "inv-x@example.com" },
    }));
    expect(denied.status).toBe(404);
  });

  it("landing: shows team + inviter only — never a project name — and accept requires the matching signed-in account", async () => {
    const w = await buildWorld();
    const invitee = await createTestUser("inv-guest@example.com");
    const created = await createWorkspaceInvite(db(), { workspaceId: w.workspaceId, email: "inv-guest@example.com", invitedBy: w.owner.id });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("invite failed");
    const res = await landing(created.rawToken);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("Ivy Studio");
    expect(text).toContain("Ivy Owner");
    expect(text).toContain("inv-guest@example.com");
    expect(text).not.toContain("Secret Project Name");
    // Signed-out accept → 401.
    expect((await respond(null, "accept", created.rawToken)).status).toBe(401);
    // Wrong account → 403 with the uniform wording.
    const wrong = await createTestUser("inv-wrong@example.com");
    const wrongRes = await respond(wrong, "accept", created.rawToken);
    expect(wrongRes.status).toBe(403);
    expect((await jsonBody<any>(wrongRes)).error).toBe(
      "This invitation was sent to a different address and cannot be accepted from your account."
    );
    // The matching account accepts: row flips active, token dies.
    const ok = await respond(invitee, "accept", created.rawToken);
    expect(ok.status).toBe(200);
    const database = db();
    const [row] = await database.sql`
      SELECT * FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-guest@example.com'
    `;
    expect(row.status).toBe("active");
    expect(row.invite_token_hash).toBeNull();
    expect(row.joined_at).not.toBeNull();
    // Replay: the dead token resolves to gone.
    const replay = await landing(created.rawToken);
    expect((await jsonBody<any>(replay)).state).toBe("gone");
  });

  it("acceptance links the tasks the picker assigned to the invited email", async () => {
    const w = await buildWorld();
    const database = db();
    await database.sql`
      INSERT INTO tasks (project_id, title, status, owner_name)
      VALUES (${w.project.id}, 'Guest task', 'not_started', 'inv-guest2@example.com')
    `;
    const invitee = await createTestUser("inv-guest2@example.com");
    const created = await createWorkspaceInvite(database, { workspaceId: w.workspaceId, email: "inv-guest2@example.com", invitedBy: w.owner.id });
    if (!created.ok) throw new Error("invite failed");
    expect((await respond(invitee, "accept", created.rawToken)).status).toBe(200);
    const [task] = await database.sql`
      SELECT owner_user_id FROM tasks WHERE project_id = ${w.project.id} AND title = 'Guest task'
    `;
    expect(task.owner_user_id).toBe(invitee.id);
  });

  it("tells the inviter when an invitation is accepted, unless they turned that email off (Settings > Notifications)", async () => {
    const realFetch = globalThis.fetch;
    const sent: string[] = [];
    process.env.RESEND_API_KEY = "k";
    globalThis.fetch = vi.fn(async (_u: any, init: any) => { const b = JSON.parse(init.body); sent.push(`${b.to}|${b.subject}`); return new Response("{}", { status: 200 }); }) as any;
    try {
      const w = await buildWorld();
      const database = db();
      const accept = async (email: string) => {
        const invitee = await createTestUser(email);
        const created = await createWorkspaceInvite(database, { workspaceId: w.workspaceId, email, invitedBy: w.owner.id });
        if (!created.ok) throw new Error("invite failed");
        sent.length = 0;
        expect((await respond(invitee, "accept", created.rawToken)).status).toBe(200);
      };
      await accept("inv-yes@example.com");
      expect(sent.filter((s) => s.startsWith("inv-owner@example.com|") && s.includes("accepted your invitation"))).toHaveLength(1);
      await database.sql`UPDATE users SET email_invite_accepted = false WHERE id = ${w.owner.id}`;
      await accept("inv-no@example.com");
      expect(sent.filter((s) => s.startsWith("inv-owner@example.com|"))).toHaveLength(0);
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.RESEND_API_KEY;
    }
  });

  it("decline deletes the row (the invitee's private answer); revoke does the same from the Admin side", async () => {
    const w = await buildWorld();
    const created = await createWorkspaceInvite(db(), { workspaceId: w.workspaceId, email: "inv-decline@example.com", invitedBy: w.owner.id });
    if (!created.ok) throw new Error("invite failed");
    expect((await respond(null, "decline", created.rawToken)).status).toBe(200);
    const database = db();
    const rows = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-decline@example.com'
    `;
    expect(rows.length).toBe(0);

    expect((await inviteViaApi(w, "inv-revoke@example.com")).status).toBe(201);
    const [pending] = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-revoke@example.com'
    `;
    const revoked = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=revoke`,
      body: { workspaceId: w.workspaceId, rowId: pending.id },
    }));
    expect(revoked.status).toBe(200);
    const after = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-revoke@example.com'
    `;
    expect(after.length).toBe(0);
  });

  it("resend: 24h cooldown, then a fresh token — the old one dies", async () => {
    const w = await buildWorld();
    const created = await createWorkspaceInvite(db(), { workspaceId: w.workspaceId, email: "inv-resend@example.com", invitedBy: w.owner.id });
    if (!created.ok) throw new Error("invite failed");
    const database = db();
    const [row] = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-resend@example.com'
    `;
    const early = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=resend`,
      body: { workspaceId: w.workspaceId, rowId: row.id },
    }));
    expect(early.status).toBe(429);
    await database.sql`
      UPDATE workspace_members SET invited_at = now() - interval '25 hours' WHERE id = ${row.id}
    `;
    const resent = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=resend`,
      body: { workspaceId: w.workspaceId, rowId: row.id },
    }));
    expect(resent.status).toBe(200);
    expect((await jsonBody<any>(await landing(created.rawToken))).state).toBe("gone");
    const [after] = await database.sql`SELECT invite_token_hash FROM workspace_members WHERE id = ${row.id}`;
    expect(after.invite_token_hash).not.toBe(hashInviteToken(created.rawToken));
  });

  it("expiry: an invite older than 7 days resolves as expired and the row is deleted lazily", async () => {
    const w = await buildWorld();
    const created = await createWorkspaceInvite(db(), { workspaceId: w.workspaceId, email: "inv-old@example.com", invitedBy: w.owner.id });
    if (!created.ok) throw new Error("invite failed");
    const database = db();
    await database.sql`
      UPDATE workspace_members SET invited_at = now() - interval '8 days'
      WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-old@example.com'
    `;
    const res = await landing(created.rawToken);
    expect((await jsonBody<any>(res)).state).toBe("expired");
    const rows = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-old@example.com'
    `;
    expect(rows.length).toBe(0);
  });

  it("suspension: when the inviter leaves, the invite is unusable until an Admin resends it as their own", async () => {
    const w = await buildWorld();
    const database = db();
    // A second Admin joins and sends an invite, then is removed.
    const admin2 = await createTestUser("inv-admin2@example.com");
    await database.sql`
      INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
      VALUES (${w.workspaceId}, ${admin2.id}, ${admin2.email}, 'admin', 'active', now())
    `;
    const created = await createWorkspaceInvite(database, { workspaceId: w.workspaceId, email: "inv-susp@example.com", invitedBy: admin2.id });
    if (!created.ok) throw new Error("invite failed");
    const [admin2Row] = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND user_id = ${admin2.id}
    `;
    const removed = await workspaceHandler(asUser(w.owner, {
      method: "DELETE", url: `${BASE}/api/workspace?workspaceId=${w.workspaceId}&rowId=${admin2Row.id}`,
    }));
    expect(removed.status).toBe(200);
    expect((await jsonBody<any>(await landing(created.rawToken))).state).toBe("suspended");
    // The remaining Admin resends it as their own (cooldown waived for the remedy).
    const [suspRow] = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND invited_email = 'inv-susp@example.com'
    `;
    const remedy = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=suspended`,
      body: { workspaceId: w.workspaceId, rowId: suspRow.id, remedy: "resend" },
    }));
    expect(remedy.status).toBe(200);
    const [after] = await database.sql`SELECT invited_by FROM workspace_members WHERE id = ${suspRow.id}`;
    expect(after.invited_by).toBe(w.owner.id);
  });

  it("cap: pending invites count toward the 25-member workspace cap", async () => {
    const w = await buildWorld();
    const database = db();
    // Owner (1) + 23 invited = 24 seats; one more fits, the next refuses.
    for (let i = 0; i < 23; i++) {
      await database.sql`
        INSERT INTO workspace_members (workspace_id, invited_email, role, status, invited_by)
        VALUES (${w.workspaceId}, ${`inv-cap${i}@example.com`}, 'member', 'invited', ${w.owner.id})
      `;
    }
    expect((await inviteViaApi(w, "inv-cap-fits@example.com")).status).toBe(201);
    const over = await inviteViaApi(w, "inv-cap-over@example.com");
    expect(over.status).toBe(402);
    expect((await jsonBody<any>(over)).error).toBe(
      "Your workspace is at its 25-member limit. Remove someone, or contact us for larger teams."
    );
  });

  it("send limit: the 11th send in a day is refused with a plain message", async () => {
    const w = await buildWorld();
    for (let i = 0; i < 10; i++) {
      expect((await inviteViaApi(w, `inv-flood${i}@example.com`)).status).toBe(201);
    }
    const eleventh = await inviteViaApi(w, "inv-flood10@example.com");
    expect(eleventh.status).toBe(429);
  });
});
