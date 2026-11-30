import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { createApiToken } from "../../lib/apiTokens.ts";
import { db } from "../../lib/db.ts";
import tasksHandler from "../tasks.mts";
import projectHandler from "../project.mts";
import projectsHandler from "../projects.mts";
import membersHandler from "../members.mts";
import portfolioHandler from "../portfolio.mts";
import myTodayHandler from "../my-today.mts";
import myCalendarHandler from "../my-calendar.mts";
import searchHandler from "../search.mts";
import weeklySyncHandler from "../weekly-sync.mts";
import workloadHandler from "../workload.mts";
import notificationsHandler from "../notifications.mts";
import myActivityHandler from "../my-activity.mts";
import sharePublicHandler from "../share-public.mts";
import decisionPublicHandler from "../decision-public.mts";
import mcpHandler from "../mcp.mts";

// R5 (Step 1 Foundation Plan §1, R5-PACKAGE §6): the access characterisation
// matrix. R5 changes NO access behaviour — it adds workspace schema and
// backfills it — so today's access outcomes are frozen here as tests and
// must return identical results before M1, after M2, and into R6. In R6,
// cells may change ONLY where the approved M3 widening report says they
// widen.
//
// THE 70 CELLS — 5 personas × 14 surface groups.
// Personas: O = project owner · M = active project member ·
//           I = invited-not-active member · X = account holder, no
//           relationship · V = signed-out visitor.
// Groups 1–13 are persona-sensitive. Group 14 (public token surfaces)
// collapses the persona axis to token-valid / token-revoked /
// token-absent, per the package — a public link answers the same way no
// matter who holds it, and the requests below are made signed-out.
//
// D = proven directly in this file · → = proven by the named existing
// suite (referenced, not duplicated, per the R5 build brief).
//
//  #  Surface group            O    M    I    X    V
//  1  Entity CRUD (tasks)      D    D    D    D    D   (+ full register CRUD: → correction-paths, correction-paths-wave2, role-owners, key-results, objectives, risks-scores, charter, stage-gate suites)
//  2  Settings / lifecycle     D    D    D    D    D   (+ DELETE lifecycle: → project-access.integration.test.ts)
//  3  Member admin             D    D    D    D    D
//  4  Projects list            D    D    D    D    D
//  5  Portfolio                D    D    D    D    D   (+ KPI/health cells: → portfolio.integration.test.ts, portfolioHealth.characterisation.test.ts)
//  6  My Today                 D    D    D    D    D   (+ per-project Today: → today-next-step.integration.test.ts)
//  7  My Calendar              D    D    D    D    D   (+ item-kind cells: → my-calendar.integration.test.ts)
//  8  Search                   D    D    D    D    D   (+ result-shape cells: → search.integration.test.ts)
//  9  Weekly Sync              D    D    D    D    D   (+ sync content cells: → weekly-sync coverage in correction-paths-wave2 / feed suites)
// 10  Workload                 D    D    D    D    D   (+ owner-resolution cells: → workload.integration.test.ts, role-owners.integration.test.ts)
// 11  Notifications            D    D    D    D    D   (status-level here; content cells: → notifications.integration.test.ts)
// 12  My Activity              D    D    D    D    D   (+ feed-shape cells: → my-activity.integration.test.ts)
// 13  MCP list + read + write  D    D    D    D    D   (token personas: O/M/I/X hold tokens; V = no token → 401. Full tool surface: → mcp.integration.test.ts)
// 14  Public share + decision  token-valid D · token-revoked D · token-absent D
//                              (+ payload-shape cells: → share-links.integration.test.ts, decision-link.integration.test.ts)
//
// Expected outcomes frozen here (today's behaviour):
//  - hasProjectAccess surfaces: O/M in, I/X get 404 (existence is not
//    leaked), V gets 401.
//  - Owner-only surfaces: O in; M/I/X get 404 on invite/delete-style
//    actions and 403 on the CCB flag PATCH (members.mts validates the
//    body, then the owner gate, so its denial is a 403); V gets 401.
//  - Aggregation surfaces (list/portfolio/today/calendar/search/sync/
//    workload): every signed-in persona gets a 200 — the cell outcome is
//    whether the project is VISIBLE in the payload. O/M see it; I/X don't.

const BASE = "https://tasketra.com";

type World = {
  owner: Awaited<ReturnType<typeof createTestUser>>;
  member: Awaited<ReturnType<typeof createTestUser>>;
  invitee: Awaited<ReturnType<typeof createTestUser>>;
  outsider: Awaited<ReturnType<typeof createTestUser>>;
  project: { id: string; name: string };
  taskTitle: string;
};

async function buildWorld(): Promise<World> {
  const owner = await createTestUser("char-owner@example.com");
  const member = await createTestUser("char-member@example.com");
  const invitee = await createTestUser("char-invitee@example.com");
  const outsider = await createTestUser("char-outsider@example.com");
  const project = await createTestProject(owner.id, "Char Matrix Project");
  const database = db();
  await database.sql`
    INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at)
    VALUES (${project.id}, ${member.id}, ${member.email}, 'active', now())
  `;
  await database.sql`
    INSERT INTO project_members (project_id, user_id, invited_email, status)
    VALUES (${project.id}, ${invitee.id}, ${invitee.email}, 'invited')
  `;
  const today = new Date().toISOString().slice(0, 10);
  await database.sql`
    INSERT INTO tasks (project_id, title, status, due_date, owner_name)
    VALUES (${project.id}, 'Char matrix task', 'not_started', ${today}, 'Char Owner')
  `;
  await database.sql`
    INSERT INTO decision_requests (project_id, title, context, deadline, status, options, public_token)
    VALUES (${project.id}, 'Char matrix decision', 'Needs a call', NULL, 'open', '[]'::jsonb, 'char-decision-token')
  `;
  await database.sql`
    INSERT INTO share_links (project_id, kind, token, created_by)
    VALUES (${project.id}, 'snapshot', 'char-share-token', ${owner.id})
  `;
  return { owner, member, invitee, outsider, project, taskTitle: "Char matrix task" };
}

function anon(url: string): Request {
  return new Request(url);
}

describe("access characterisation matrix (R5 baseline — must be zero-diff after M1+M2)", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  describe("1 · entity CRUD via hasProjectAccess (tasks)", () => {
    it("GET: owner and active member read; invited, outsider 404; signed-out 401", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/tasks?projectId=${w.project.id}`;
      expect((await tasksHandler(asUser(w.owner, { method: "GET", url }))).status).toBe(200);
      expect((await tasksHandler(asUser(w.member, { method: "GET", url }))).status).toBe(200);
      expect((await tasksHandler(asUser(w.invitee, { method: "GET", url }))).status).toBe(404);
      expect((await tasksHandler(asUser(w.outsider, { method: "GET", url }))).status).toBe(404);
      expect((await tasksHandler(anon(url))).status).toBe(401);
    });

    it("POST: owner and active member create; invited and outsider 404; signed-out 401", async () => {
      const w = await buildWorld();
      const mk = (u: any) =>
        tasksHandler(asUser(u, { method: "POST", url: `${BASE}/api/tasks`, body: { projectId: w.project.id, title: "Char extra task" } }));
      expect((await mk(w.owner)).status).toBe(201);
      expect((await mk(w.member)).status).toBe(201);
      expect((await mk(w.invitee)).status).toBe(404);
      expect((await mk(w.outsider)).status).toBe(404);
      expect(
        (await tasksHandler(new Request(`${BASE}/api/tasks`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: w.project.id, title: "Anon task" }) }))).status
      ).toBe(401);
    });
  });

  describe("2 · project settings / lifecycle via isProjectOwner", () => {
    it("PATCH rename: owner only; member, invited, outsider 404; signed-out 401", async () => {
      const w = await buildWorld();
      const mk = (u: any) =>
        projectHandler(asUser(u, { method: "PATCH", url: `${BASE}/api/project`, body: { id: w.project.id, name: "Renamed" } }));
      expect((await mk(w.owner)).status).toBe(200);
      expect((await mk(w.member)).status).toBe(404);
      expect((await mk(w.invitee)).status).toBe(404);
      expect((await mk(w.outsider)).status).toBe(404);
      expect(
        (await projectHandler(new Request(`${BASE}/api/project`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: w.project.id, name: "Renamed" }) }))).status
      ).toBe(401);
      const [row] = await db().sql`SELECT name FROM projects WHERE id = ${w.project.id}`;
      expect(row.name).toBe("Renamed"); // exactly one rename landed: the owner's
    });
  });

  describe("3 · member admin", () => {
    it("GET list: owner and active member 200; invited and outsider 404; signed-out 401", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/members?projectId=${w.project.id}`;
      expect((await membersHandler(asUser(w.owner, { method: "GET", url }))).status).toBe(200);
      expect((await membersHandler(asUser(w.member, { method: "GET", url }))).status).toBe(200);
      expect((await membersHandler(asUser(w.invitee, { method: "GET", url }))).status).toBe(404);
      expect((await membersHandler(asUser(w.outsider, { method: "GET", url }))).status).toBe(404);
      expect((await membersHandler(anon(url))).status).toBe(401);
    });

    it("POST invite: owner only (201); member, invited, outsider 404; signed-out 401", async () => {
      const w = await buildWorld();
      const mk = (u: any) =>
        membersHandler(asUser(u, { method: "POST", url: `${BASE}/api/members`, body: { projectId: w.project.id, email: "char-newcomer@example.com" } }));
      expect((await mk(w.member)).status).toBe(404);
      expect((await mk(w.invitee)).status).toBe(404);
      expect((await mk(w.outsider)).status).toBe(404);
      expect((await mk(w.owner)).status).toBe(201);
      expect(
        (await membersHandler(new Request(`${BASE}/api/members`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: w.project.id, email: "char-newcomer@example.com" }) }))).status
      ).toBe(401);
    });

    it("PATCH CCB flag: owner 200; every other signed-in persona 403; signed-out 401", async () => {
      const w = await buildWorld();
      const [pm] = await db().sql`SELECT id FROM project_members WHERE project_id = ${w.project.id} AND user_id = ${w.member.id}`;
      const mk = (u: any) =>
        membersHandler(asUser(u, { method: "PATCH", url: `${BASE}/api/members`, body: { id: pm.id, projectId: w.project.id, isCcbReviewer: true } }));
      expect((await mk(w.member)).status).toBe(403);
      expect((await mk(w.invitee)).status).toBe(403);
      expect((await mk(w.outsider)).status).toBe(403);
      expect((await mk(w.owner)).status).toBe(200);
      expect(
        (await membersHandler(new Request(`${BASE}/api/members`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: pm.id, projectId: w.project.id, isCcbReviewer: true }) }))).status
      ).toBe(401);
    });
  });

  describe("4 · projects list", () => {
    it("owner and active member see the project; invited and outsider do not; signed-out 401", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/projects`;
      const sees = async (u: any) => {
        const res = await projectsHandler(asUser(u, { method: "GET", url }));
        expect(res.status).toBe(200);
        const body = await jsonBody<any>(res);
        return body.projects.some((p: any) => p.id === w.project.id);
      };
      expect(await sees(w.owner)).toBe(true);
      expect(await sees(w.member)).toBe(true);
      expect(await sees(w.invitee)).toBe(false);
      expect(await sees(w.outsider)).toBe(false);
      expect((await projectsHandler(anon(url))).status).toBe(401);
    });
  });

  describe("5 · portfolio", () => {
    it("owner and active member see the project; invited and outsider do not; signed-out 401", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/portfolio`;
      const sees = async (u: any) => {
        const res = await portfolioHandler(asUser(u, { method: "GET", url }));
        expect(res.status).toBe(200);
        const body = await jsonBody<any>(res);
        return body.projects.some((p: any) => p.name === w.project.name);
      };
      expect(await sees(w.owner)).toBe(true);
      expect(await sees(w.member)).toBe(true);
      expect(await sees(w.invitee)).toBe(false);
      expect(await sees(w.outsider)).toBe(false);
      expect((await portfolioHandler(anon(url))).status).toBe(401);
    });
  });

  describe("6 · my-today", () => {
    it("owner and active member see the project's open task; invited and outsider do not; signed-out 401", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/my-today`;
      const sees = async (u: any) => {
        const res = await myTodayHandler(asUser(u, { method: "GET", url }));
        expect(res.status).toBe(200);
        const body = await jsonBody<any>(res);
        return body.tasks.some((t: any) => t.project_id === w.project.id);
      };
      expect(await sees(w.owner)).toBe(true);
      expect(await sees(w.member)).toBe(true);
      expect(await sees(w.invitee)).toBe(false);
      expect(await sees(w.outsider)).toBe(false);
      expect((await myTodayHandler(anon(url))).status).toBe(401);
    });
  });

  describe("7 · my-calendar", () => {
    it("owner and active member see the project's items; invited and outsider do not; signed-out 401", async () => {
      const w = await buildWorld();
      const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
      const url = `${BASE}/api/my-calendar?from=${day(-10)}&to=${day(10)}`;
      const sees = async (u: any) => {
        const res = await myCalendarHandler(asUser(u, { method: "GET", url }));
        expect(res.status).toBe(200);
        const body = await jsonBody<any>(res);
        return body.items.some((i: any) => i.title === w.taskTitle);
      };
      expect(await sees(w.owner)).toBe(true);
      expect(await sees(w.member)).toBe(true);
      expect(await sees(w.invitee)).toBe(false);
      expect(await sees(w.outsider)).toBe(false);
      expect((await myCalendarHandler(anon(url))).status).toBe(401);
    });
  });

  describe("8 · search", () => {
    it("owner and active member find the project; invited and outsider find nothing; signed-out 401", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/search?q=${encodeURIComponent("Char Matrix")}`;
      const sees = async (u: any) => {
        const res = await searchHandler(asUser(u, { method: "GET", url }));
        expect(res.status).toBe(200);
        const body = await jsonBody<any>(res);
        return body.projects.some((p: any) => p.name === w.project.name);
      };
      expect(await sees(w.owner)).toBe(true);
      expect(await sees(w.member)).toBe(true);
      expect(await sees(w.invitee)).toBe(false);
      expect(await sees(w.outsider)).toBe(false);
      expect((await searchHandler(anon(url))).status).toBe(401);
    });
  });

  describe("9 · weekly-sync", () => {
    it("owner and active member see the project; invited and outsider do not; signed-out 401", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/weekly-sync`;
      const sees = async (u: any) => {
        const res = await weeklySyncHandler(asUser(u, { method: "GET", url }));
        expect(res.status).toBe(200);
        const body = await jsonBody<any>(res);
        return body.projects.some((p: any) => p.id === w.project.id);
      };
      expect(await sees(w.owner)).toBe(true);
      expect(await sees(w.member)).toBe(true);
      expect(await sees(w.invitee)).toBe(false);
      expect(await sees(w.outsider)).toBe(false);
      expect((await weeklySyncHandler(anon(url))).status).toBe(401);
    });
  });

  describe("10 · workload", () => {
    it("owner and active member carry the project's task; invited and outsider do not; signed-out 401", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/workload`;
      const sees = async (u: any) => {
        const res = await workloadHandler(asUser(u, { method: "GET", url }));
        expect(res.status).toBe(200);
        const body = await jsonBody<any>(res);
        // Workload rows carry owner/dueDate/projectId — no task title.
        return body.tasks.some((t: any) => t.projectId === w.project.id);
      };
      expect(await sees(w.owner)).toBe(true);
      expect(await sees(w.member)).toBe(true);
      expect(await sees(w.invitee)).toBe(false);
      expect(await sees(w.outsider)).toBe(false);
      expect((await workloadHandler(anon(url))).status).toBe(401);
    });
  });

  describe("11 · notifications", () => {
    it("every signed-in persona gets 200; signed-out 401 (content cells: notifications.integration.test.ts)", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/notifications`;
      for (const u of [w.owner, w.member, w.invitee, w.outsider]) {
        expect((await notificationsHandler(asUser(u, { method: "GET", url }))).status).toBe(200);
      }
      expect((await notificationsHandler(anon(url))).status).toBe(401);
    });
  });

  describe("12 · my-activity", () => {
    it("shows each persona only their own actions on projects they can access", async () => {
      const w = await buildWorld();
      const url = `${BASE}/api/my-activity`;
      // The owner acts on the project; the member acts on the project.
      await tasksHandler(asUser(w.owner, { method: "POST", url: `${BASE}/api/tasks`, body: { projectId: w.project.id, title: "Owner-made task" } }));
      await tasksHandler(asUser(w.member, { method: "POST", url: `${BASE}/api/tasks`, body: { projectId: w.project.id, title: "Member-made task" } }));
      const titles = async (u: any) => {
        const res = await myActivityHandler(asUser(u, { method: "GET", url }));
        expect(res.status).toBe(200);
        const body = await jsonBody<any>(res);
        return body.items.map((i: any) => i.entityTitle);
      };
      expect(await titles(w.owner)).toContain("Owner-made task");
      expect(await titles(w.owner)).not.toContain("Member-made task");
      expect(await titles(w.member)).toContain("Member-made task");
      expect(await titles(w.member)).not.toContain("Owner-made task");
      expect(await titles(w.invitee)).toEqual([]);
      expect(await titles(w.outsider)).toEqual([]);
      expect((await myActivityHandler(anon(url))).status).toBe(401);
    });
  });

  describe("13 · MCP (list + read + write, token personas)", () => {
    const MCP_URL = `${BASE}/api/mcp`;
    function rpc(raw: string | null, body: unknown) {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (raw) headers.authorization = `Bearer ${raw}`;
      return mcpHandler(new Request(MCP_URL, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...(body as any) }) }));
    }
    async function callTool(raw: string, name: string, args: Record<string, unknown> = {}) {
      const res = await rpc(raw, { method: "tools/call", params: { name, arguments: args } });
      expect(res.status).toBe(200);
      const body = await jsonBody<any>(res);
      return body.result;
    }
    const toolJson = (result: any) => JSON.parse(result.content[0].text);

    it("list_projects: owner and member tokens see the project; invitee and outsider tokens do not; no token 401", async () => {
      const w = await buildWorld();
      const database = db();
      const tokens: Record<string, string> = {};
      for (const [key, u] of Object.entries({ owner: w.owner, member: w.member, invitee: w.invitee, outsider: w.outsider })) {
        tokens[key] = (await createApiToken(database, (u as any).id, "char token", "read")).raw;
      }
      const sees = async (raw: string) => {
        const projects = toolJson(await callTool(raw, "list_projects"));
        const list = Array.isArray(projects) ? projects : projects.projects;
        return list.some((p: any) => p.id === w.project.id || p.name === w.project.name);
      };
      expect(await sees(tokens.owner)).toBe(true);
      expect(await sees(tokens.member)).toBe(true);
      expect(await sees(tokens.invitee)).toBe(false);
      expect(await sees(tokens.outsider)).toBe(false);
      expect((await rpc(null, { method: "tools/list" })).status).toBe(401);
    });

    it("create_task: a member's write token writes into the project; an outsider's write token is refused", async () => {
      const w = await buildWorld();
      const database = db();
      const memberWrite = (await createApiToken(database, w.member.id, "char write", "write")).raw;
      const outsiderWrite = (await createApiToken(database, w.outsider.id, "char write", "write")).raw;
      const okResult = await callTool(memberWrite, "create_task", { project_id: w.project.id, title: "MCP member task" });
      expect(okResult.isError).toBeFalsy();
      const badResult = await callTool(outsiderWrite, "create_task", { project_id: w.project.id, title: "MCP outsider task" });
      expect(badResult.isError).toBe(true);
      const rows = await database.sql`SELECT title FROM tasks WHERE project_id = ${w.project.id}`;
      const titles = rows.map((r: any) => r.title);
      expect(titles).toContain("MCP member task");
      expect(titles).not.toContain("MCP outsider task");
    });
  });

  describe("14 · public token surfaces (persona axis collapsed to token states)", () => {
    it("share link: valid token 200; revoked token 404; absent token 404", async () => {
      const w = await buildWorld();
      const ok = await sharePublicHandler(anon(`${BASE}/api/share-public?token=char-share-token`));
      expect(ok.status).toBe(200);
      const body = await jsonBody<any>(ok);
      expect(body.project.name).toBe(w.project.name);

      await db().sql`UPDATE share_links SET revoked_at = now() WHERE token = 'char-share-token'`;
      expect((await sharePublicHandler(anon(`${BASE}/api/share-public?token=char-share-token`))).status).toBe(404);
      expect((await sharePublicHandler(anon(`${BASE}/api/share-public?token=char-no-such-token`))).status).toBe(404);
    });

    it("decision link: valid token 200; wrong token 404; missing token 400", async () => {
      await buildWorld();
      const ok = await decisionPublicHandler(anon(`${BASE}/api/decision-public?token=char-decision-token`));
      expect(ok.status).toBe(200);
      const body = await jsonBody<any>(ok);
      expect(body.decision.title).toBe("Char matrix decision");
      expect((await decisionPublicHandler(anon(`${BASE}/api/decision-public?token=char-wrong-token`))).status).toBe(404);
      expect((await decisionPublicHandler(anon(`${BASE}/api/decision-public`))).status).toBe(400);
    });
  });
});
