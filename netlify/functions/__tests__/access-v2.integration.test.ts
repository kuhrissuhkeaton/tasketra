import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { createApiToken } from "../../lib/apiTokens.ts";
import { setFlagForTests } from "../../lib/flags.ts";
import { db } from "../../lib/db.ts";
import projectsHandler from "../projects.mts";
import projectHandler from "../project.mts";
import searchHandler from "../search.mts";
import myTodayHandler from "../my-today.mts";
import workspaceHandler from "../workspace.mts";
import sharePublicHandler from "../share-public.mts";
import decisionPublicHandler from "../decision-public.mts";
import adminAccountsHandler from "../admin-accounts.mts";
import mcpHandler from "../mcp.mts";

// R6 (R6-PACKAGE §6): the V2 pass of the access matrix, on a
// production-shaped world — a workspace holding two projects, where the
// second person is a legacy member of P1 only. The M3 widening report
// licenses exactly one change: under access_mode=v2 that person gains
// P2 (Example B), in the visibility cells only. Everything else —
// gates, public surfaces, admin separation — must be identical, and
// flipping the flag back must restore the legacy baseline exactly
// (the T7 rollback drill, executed here in test).

const BASE = "https://tasketra.com";

type World = {
  owner: Awaited<ReturnType<typeof createTestUser>>;
  member: Awaited<ReturnType<typeof createTestUser>>;
  workspaceId: string;
  p1: { id: string; name: string };
  p2: { id: string; name: string };
};

async function buildWorld(): Promise<World> {
  const owner = await createTestUser("v2-owner@example.com");
  const member = await createTestUser("v2-member@example.com");
  const database = db();
  const [ws] = await database.sql`
    INSERT INTO workspaces (created_by) VALUES (${owner.id}) RETURNING id
  `;
  await database.sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
    VALUES (${ws.id}, ${owner.id}, ${owner.email}, 'admin', 'active', now()),
           (${ws.id}, ${member.id}, ${member.email}, 'member', 'active', now())
  `;
  const p1 = await createTestProject(owner.id, "V2 Project One");
  const p2 = await createTestProject(owner.id, "V2 Project Two");
  await database.sql`UPDATE projects SET workspace_id = ${ws.id} WHERE id IN (${p1.id}, ${p2.id})`;
  // The member is a LEGACY member of P1 only — the Example B shape.
  await database.sql`
    INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at)
    VALUES (${p1.id}, ${member.id}, ${member.email}, 'active', now())
  `;
  await database.sql`
    INSERT INTO tasks (project_id, title, status, due_date)
    VALUES (${p2.id}, 'P2 only task', 'not_started', ${new Date().toISOString().slice(0, 10)})
  `;
  await database.sql`
    INSERT INTO share_links (project_id, kind, token, created_by)
    VALUES (${p2.id}, 'snapshot', 'v2-share-token', ${owner.id})
  `;
  await database.sql`
    INSERT INTO decision_requests (project_id, title, context, deadline, status, options, public_token)
    VALUES (${p2.id}, 'V2 decision', 'Needs a call', NULL, 'open', '[]'::jsonb, 'v2-decision-token')
  `;
  return { owner, member, workspaceId: ws.id, p1, p2 };
}

async function memberSeesP2(w: World): Promise<{ list: boolean; get: number; search: boolean; today: boolean }> {
  const listRes = await projectsHandler(asUser(w.member, { method: "GET", url: `${BASE}/api/projects` }));
  const list = await jsonBody<any>(listRes);
  const getRes = await projectHandler(asUser(w.member, { method: "GET", url: `${BASE}/api/project?id=${w.p2.id}` }));
  const searchRes = await searchHandler(asUser(w.member, { method: "GET", url: `${BASE}/api/search?q=P2%20only` }));
  const search = await jsonBody<any>(searchRes);
  const todayRes = await myTodayHandler(asUser(w.member, { method: "GET", url: `${BASE}/api/my-today` }));
  const today = await jsonBody<any>(todayRes);
  return {
    list: (list.projects ?? []).some((p: any) => p.id === w.p2.id),
    get: getRes.status,
    search: JSON.stringify(search).includes("P2 only task"),
    today: (today.tasks ?? []).some((t: any) => t.project_id === w.p2.id),
  };
}

describe("R6 access v2 — Example B widening, T7 drill, T-W5 conformance", () => {
  beforeAll(setupTestDb);
  afterAll(teardownTestDb);
  beforeEach(resetTestDb);

  it("legacy baseline: the workspace member sees P1 only — P2 is invisible on every surface", async () => {
    const w = await buildWorld();
    expect(await memberSeesP2(w)).toEqual({ list: false, get: 404, search: false, today: false });
  });

  it("v2: Example B — the member gains P2 in exactly the visibility cells", async () => {
    const w = await buildWorld();
    await setFlagForTests(db(), "access_mode", "v2");
    expect(await memberSeesP2(w)).toEqual({ list: true, get: 200, search: true, today: true });
  });

  it("v2 does not widen the gates: a plain workspace member still cannot manage members or delete the project", async () => {
    const w = await buildWorld();
    await setFlagForTests(db(), "access_mode", "v2");
    // Project DELETE is a Class B (manager) action — owner or workspace
    // Admin only. The denial keeps the frozen convention: 404, so a
    // delete-style action never confirms what it cannot do.
    const del = await projectHandler(asUser(w.member, { method: "DELETE", url: `${BASE}/api/project?id=${w.p2.id}` }));
    expect(del.status).toBe(404);
    const stillThere = await projectHandler(asUser(w.owner, { method: "GET", url: `${BASE}/api/project?id=${w.p2.id}` }));
    expect(stillThere.status).toBe(200);
  });

  it("T7 rollback drill: legacy → v2 → legacy restores the baseline exactly", async () => {
    const w = await buildWorld();
    const baseline = await memberSeesP2(w);
    await setFlagForTests(db(), "access_mode", "v2");
    const widened = await memberSeesP2(w);
    expect(widened.list).toBe(true);
    await setFlagForTests(db(), "access_mode", "legacy");
    expect(await memberSeesP2(w)).toEqual(baseline);
    // And the drill is repeatable: v2 again widens again.
    await setFlagForTests(db(), "access_mode", "v2");
    expect((await memberSeesP2(w)).list).toBe(true);
  });

  it("T-W5-2: removing a workspace member shrinks their API token's reach with it", async () => {
    const w = await buildWorld();
    const database = db();
    await setFlagForTests(database, "access_mode", "v2");
    const raw = (await createApiToken(database, w.member.id, "v2 token", "read")).raw;
    const rpc = (body: unknown) => mcpHandler(new Request(`${BASE}/api/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${raw}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...(body as any) }),
    }));
    const seesP2 = async () => {
      const res = await rpc({ method: "tools/call", params: { name: "list_projects", arguments: {} } });
      const body = await jsonBody<any>(res);
      const list = JSON.parse(body.result.content[0].text);
      const arr = Array.isArray(list) ? list : list.projects;
      return arr.some((p: any) => p.id === w.p2.id);
    };
    expect(await seesP2()).toBe(true);
    // Soft-remove the member through the real endpoint (as the owner).
    const [row] = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND user_id = ${w.member.id}
    `;
    const removed = await workspaceHandler(asUser(w.owner, {
      method: "DELETE",
      url: `${BASE}/api/workspace?workspaceId=${w.workspaceId}&rowId=${row.id}`,
    }));
    expect(removed.status).toBe(200);
    expect(await seesP2()).toBe(false);
    // The row remains as the record — soft, never hard-deleted.
    const [after] = await database.sql`
      SELECT deleted_at FROM workspace_members WHERE id = ${row.id}
    `;
    expect(after.deleted_at).not.toBeNull();
  });

  it("T-W5-3: the last Admin cannot be demoted", async () => {
    const w = await buildWorld();
    const database = db();
    const [ownerRow] = await database.sql`
      SELECT id FROM workspace_members WHERE workspace_id = ${w.workspaceId} AND user_id = ${w.owner.id}
    `;
    const res = await workspaceHandler(asUser(w.owner, {
      method: "POST",
      url: `${BASE}/api/workspace?action=role`,
      body: { workspaceId: w.workspaceId, rowId: ownerRow.id, role: "member" },
    }));
    expect(res.status).toBe(400);
    const body = await jsonBody<any>(res);
    expect(body.error).toMatch(/at least one Admin/i);
  });

  it("T-W5-4: a workspace Admin is not a site admin — admin surfaces stay closed", async () => {
    const w = await buildWorld();
    // Promote the member to workspace Admin; the site-admin gate must not move.
    const database = db();
    await database.sql`
      UPDATE workspace_members SET role = 'admin' WHERE workspace_id = ${w.workspaceId} AND user_id = ${w.member.id}
    `;
    const res = await adminAccountsHandler(asUser(w.member, { method: "GET", url: `${BASE}/api/admin-accounts` }));
    expect([403, 404]).toContain(res.status);
    const ownerRes = await adminAccountsHandler(asUser(w.owner, { method: "GET", url: `${BASE}/api/admin-accounts` }));
    expect([403, 404]).toContain(ownerRes.status);
  });

  it("T-W5-5: public token surfaces answer identically under legacy and v2", async () => {
    const w = await buildWorld();
    const anon = (url: string) => new Request(url, { method: "GET" });
    const shareLegacy = await sharePublicHandler(anon(`${BASE}/api/share-public?token=v2-share-token`));
    const decisionLegacy = await decisionPublicHandler(anon(`${BASE}/api/decision-public?token=v2-decision-token`));
    await setFlagForTests(db(), "access_mode", "v2");
    const shareV2 = await sharePublicHandler(anon(`${BASE}/api/share-public?token=v2-share-token`));
    const decisionV2 = await decisionPublicHandler(anon(`${BASE}/api/decision-public?token=v2-decision-token`));
    expect(shareV2.status).toBe(shareLegacy.status);
    expect(decisionV2.status).toBe(decisionLegacy.status);
    expect(shareLegacy.status).toBe(200);
    expect(decisionLegacy.status).toBe(200);
  });
});
