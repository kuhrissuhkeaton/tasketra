import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { setFlagForTests } from "../../lib/flags.ts";
import { ROLE_REFUSALS } from "../../lib/roles.ts";
import { mcpAddRisk, mcpCreateTask, mcpUpdateTask } from "../../lib/mcpWrite.ts";
import tasksHandler from "../tasks.mts";
import risksHandler from "../risks.mts";
import issuesHandler from "../issues.mts";
import meetingsHandler from "../meetings.mts";
import trashHandler from "../trash.mts";

// Five roles, step 3 batch 2: who may change what (draft migration
// 20261213120000_add_roles). Against the throwaway test Postgres only.

const API = "https://tasketra.com/api";
type U = { id: string; email: string; cookie: string };
const call = async (h: (r: Request) => Promise<Response>, u: U, method: string, path: string, body?: unknown) => {
  const res = await h(asUser(u, { method, url: `${API}${path}`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};

async function world() {
  const pm = await createTestUser("pm@example.com");
  const project = await createTestProject(pm.id, "Case system");
  const add = async (email: string, role: string | null) => {
    const u = await createTestUser(email);
    await db().sql`
      INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at, access_role)
      VALUES (${project.id}, ${u.id}, ${u.email}, 'active', now(), ${role})
    `;
    return u;
  };
  const team = await add("lee@example.com", "team_member");
  const stake = await add("sam@example.com", "stakeholder");
  const guest = await add("alex@example.com", "guest");
  const task = async (title: string, owner: U | null) => {
    const [t] = await db().sql`
      INSERT INTO tasks (project_id, title, status, owner_user_id) VALUES (${project.id}, ${title}, 'not_started', ${owner?.id ?? null}) RETURNING id
    `;
    return t.id as string;
  };
  const leeTask = await task("Lee's task", team);
  const otherTask = await task("Someone else's task", null);
  return { pm, project, team, stake, guest, leeTask, otherTask };
}

describe("five roles: who may change what", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("switched off, everyone in the project can change anything, exactly as today", async () => {
    const w = await world();
    for (const u of [w.team, w.stake, w.guest]) {
      expect((await call(tasksHandler, u, "POST", "/tasks", { projectId: w.project.id, title: `By ${u.email}` })).status).toBe(201);
    }
    expect((await call(tasksHandler, w.guest, "PATCH", "/tasks", { id: w.otherTask, title: "Renamed" })).status).toBe(200);
  });

  describe("switched on", () => {
    beforeEach(async () => { await setFlagForTests(db(), "roles_mode", "on"); });

    it("Project managers change the plan as before", async () => {
      const w = await world();
      const made = await call(tasksHandler, w.pm, "POST", "/tasks", { projectId: w.project.id, title: "Plan the pilot" });
      expect(made.status).toBe(201);
      expect((await call(tasksHandler, w.pm, "PATCH", "/tasks", { id: w.otherTask, title: "Renamed", status: "in_progress" })).status).toBe(200);
      expect((await call(tasksHandler, w.pm, "DELETE", `/tasks?id=${made.body.task.id}`)).status).toBe(200);
    });

    it("Team members update their own task's status, notes and hours, and nothing else", async () => {
      const w = await world();
      expect((await call(tasksHandler, w.team, "PATCH", "/tasks", { id: w.leeTask, status: "in_progress", description: "Started", effortHours: 3 })).status).toBe(200);
      const [t] = await db().sql`SELECT status, description FROM tasks WHERE id = ${w.leeTask}`;
      expect(t).toMatchObject({ status: "in_progress", description: "Started" });

      const rename = await call(tasksHandler, w.team, "PATCH", "/tasks", { id: w.leeTask, title: "Renamed" });
      expect(rename).toEqual({ status: 403, body: { error: ROLE_REFUSALS.edit_plan } });
      expect((await call(tasksHandler, w.team, "PATCH", "/tasks", { id: w.otherTask, status: "done" })).status).toBe(403);
      expect((await call(tasksHandler, w.team, "POST", "/tasks", { projectId: w.project.id, title: "New" })).status).toBe(403);
      expect((await call(tasksHandler, w.team, "DELETE", `/tasks?id=${w.leeTask}`)).status).toBe(403);
      const [still] = await db().sql`SELECT title, deleted_at FROM tasks WHERE id = ${w.leeTask}`;
      expect(still).toMatchObject({ title: "Lee's task", deleted_at: null }); // nothing changed
    });

    it("Team members can raise risks and issues, but not change or delete them", async () => {
      const w = await world();
      const risk = await call(risksHandler, w.team, "POST", "/risks", { projectId: w.project.id, title: "Vendor may slip" });
      expect(risk.status).toBe(201);
      expect((await call(issuesHandler, w.team, "POST", "/issues", { projectId: w.project.id, title: "Login is slow" })).status).toBe(201);
      expect((await call(risksHandler, w.team, "PATCH", "/risks", { id: risk.body.risk.id, title: "Changed" })).status).toBe(403);
      expect((await call(risksHandler, w.team, "DELETE", `/risks?id=${risk.body.risk.id}`)).status).toBe(403);
    });

    it("Stakeholders and Guests can look but not change anything, and are told why in plain words", async () => {
      const w = await world();
      for (const u of [w.stake, w.guest]) {
        expect((await call(tasksHandler, u, "GET", `/tasks?projectId=${w.project.id}`)).status).toBe(200);
        expect(await call(risksHandler, u, "POST", "/risks", { projectId: w.project.id, title: "x" }))
          .toEqual({ status: 403, body: { error: ROLE_REFUSALS.raise_risk } });
        expect(await call(meetingsHandler, u, "POST", "/meetings", { projectId: w.project.id, title: "Sync", meetingType: "other" }))
          .toEqual({ status: 403, body: { error: ROLE_REFUSALS.edit_plan } });
        expect((await call(tasksHandler, u, "PATCH", "/tasks", { id: w.otherTask, status: "done" })).status).toBe(403);
        expect((await call(trashHandler, u, "DELETE", `/trash?projectId=${w.project.id}`)).status).toBe(403);
      }
    });

    it("the AI connector can do no more than the person who owns the token", async () => {
      const w = await world();
      await expect(mcpCreateTask(db(), w.stake.id, { project_id: w.project.id, title: "Sneaky" })).rejects.toThrow(ROLE_REFUSALS.edit_plan);
      await expect(mcpAddRisk(db(), w.guest.id, { project_id: w.project.id, title: "x", probability: "low", impact: "low" })).rejects.toThrow(ROLE_REFUSALS.raise_risk);
      await expect(mcpUpdateTask(db(), w.team.id, { project_id: w.project.id, task_id: w.leeTask, due_date: "2027-01-05" })).rejects.toThrow(ROLE_REFUSALS.edit_plan);
      const ok = await mcpUpdateTask(db(), w.team.id, { project_id: w.project.id, task_id: w.leeTask, status: "done" });
      expect(ok).toBeTruthy();
    });

    it("switching off again restores today's rights at once", async () => {
      const w = await world();
      expect((await call(tasksHandler, w.guest, "POST", "/tasks", { projectId: w.project.id, title: "x" })).status).toBe(403);
      await setFlagForTests(db(), "roles_mode", "off");
      expect((await call(tasksHandler, w.guest, "POST", "/tasks", { projectId: w.project.id, title: "x" })).status).toBe(201);
    });
  });

  it("every endpoint that changes project data asks the role check (a guard for new endpoints)", async () => {
    // @ts-ignore node builtins
    const { readdirSync, readFileSync } = await import("node:fs");
    const dir = "netlify/functions";
    // Reviewed exceptions, each with its reason.
    const EXEMPT: Record<string, string> = {
      "report-schedules.mts": "receiving reports is viewing; its own creator-or-manager rule stays",
      "workspace.mts": "workspace-level: only Admins act, via requireAdmin (tested in roles-approvals)",
      "portfolio.mts": "read only",
      "send-reports.mts": "scheduled sender, re-checks access per schedule",
    };
    const missing: string[] = [];
    for (const f of readdirSync(dir) as string[]) {
      if (!f.endsWith(".mts") || f in EXEMPT) continue;
      const src: string = readFileSync(`${dir}/${f}`, "utf8");
      const writes = /req\.method === "(POST|PATCH|PUT|DELETE)"/.test(src);
      // isProjectManager follows the switch too (project settings, rule 5).
      const asks = src.includes("refuseUnlessRole(") || src.includes("isProjectManager(");
      if (writes && src.includes("hasProjectAccess(") && !asks) missing.push(f);
    }
    expect(missing).toEqual([]);
  });
});
