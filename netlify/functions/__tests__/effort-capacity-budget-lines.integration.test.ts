import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import tasksHandler from "../tasks.mts";
import workloadHandler from "../workload.mts";
import capacityHandler from "../workload-capacity.mts";
import budgetHandler from "../budget.mts";
import budgetLinesHandler from "../budget-lines.mts";

// Redesign (draft, migration 20261208120000): effort hours per task, weekly
// capacity per person, budget lines with planned and committed amounts,
// spending entries sorted into lines, and the fiscal-year start month.
// Runs against the throwaway test Postgres only.

const API = "https://tasketra.com/api";
type U = { id: string; cookie: string };

const call = async (handler: (r: Request) => Promise<Response>, user: U, method: string, path: string, body?: unknown) => {
  const res = await handler(asUser(user, { method, url: `${API}${path}`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};

async function pausedUser(email: string) {
  const user = await createTestUser(email);
  await db().sql`
    INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status)
    VALUES (${user.id}, 'cus_paused', 'sub_paused', 'canceled')
  `;
  return user;
}

describe("effort, capacity and budget lines (draft)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  describe("effort hours on tasks", () => {
    it("is not estimated by default, and sets, keeps and clears like the other set-or-clear fields", async () => {
      const user = await createTestUser("effort@example.com");
      const project = await createTestProject(user.id);
      const created = await call(tasksHandler, user, "POST", "/tasks", { projectId: project.id, title: "Draft plan" });
      expect(created.status).toBe(201);
      expect(created.body.task.effort_hours).toBeNull();
      const id = created.body.task.id;

      const set = await call(tasksHandler, user, "PATCH", "/tasks", { id, effortHours: 6.5 });
      expect(set.body.task.effort_hours).toBe(6.5);

      // Leaving the key out keeps it.
      const other = await call(tasksHandler, user, "PATCH", "/tasks", { id, title: "Draft the plan" });
      expect(other.body.task.effort_hours).toBe(6.5);

      // 0 is a real estimate, not a clear.
      expect((await call(tasksHandler, user, "PATCH", "/tasks", { id, effortHours: 0 })).body.task.effort_hours).toBe(0);
      expect((await call(tasksHandler, user, "PATCH", "/tasks", { id, effortHours: null })).body.task.effort_hours).toBeNull();

      const list = await call(tasksHandler, user, "GET", `/tasks?projectId=${project.id}`);
      expect(list.body.tasks[0].effort_hours).toBeNull();
    });

    it("accepts it on create and refuses nonsense", async () => {
      const user = await createTestUser("effort-bad@example.com");
      const project = await createTestProject(user.id);
      const ok = await call(tasksHandler, user, "POST", "/tasks", { projectId: project.id, title: "Sized", effortHours: 3 });
      expect(ok.body.task.effort_hours).toBe(3);
      for (const bad of [-1, 1001, "4"]) {
        expect((await call(tasksHandler, user, "POST", "/tasks", { projectId: project.id, title: "x", effortHours: bad })).status).toBe(400);
        expect((await call(tasksHandler, user, "PATCH", "/tasks", { id: ok.body.task.id, effortHours: bad })).status).toBe(400);
      }
    });

    it("records the change in the activity log", async () => {
      const user = await createTestUser("effort-log@example.com");
      const project = await createTestProject(user.id);
      const { body } = await call(tasksHandler, user, "POST", "/tasks", { projectId: project.id, title: "Logged" });
      await call(tasksHandler, user, "PATCH", "/tasks", { id: body.task.id, effortHours: 4 });
      const [row] = await db().sql`SELECT summary FROM activity_log WHERE entity_id = ${body.task.id} AND action = 'updated'`;
      expect(row.summary).toBe("effort: not set → 4h");
    });
  });

  describe("weekly capacity", () => {
    it("is set per person, matched without case or spaces, cleared with null, and returned by workload", async () => {
      const user = await createTestUser("cap@example.com");
      const project = await createTestProject(user.id, "Case system");
      await db().sql`INSERT INTO tasks (project_id, title, owner_name, due_date, effort_hours) VALUES (${project.id}, 'Sized', 'Samira', '2026-12-10', 5)`;
      await db().sql`INSERT INTO tasks (project_id, title, owner_name, due_date) VALUES (${project.id}, 'Unsized', 'Samira', '2026-12-11')`;

      expect((await call(capacityHandler, user, "PUT", "/workload-capacity", { personName: "Samira", hoursPerWeek: 32 })).body.capacity).toEqual({ person: "Samira", hoursPerWeek: 32 });
      // Same person, different case and spacing: replaces, never duplicates.
      await call(capacityHandler, user, "PUT", "/workload-capacity", { personName: "  samira ", hoursPerWeek: 30 });
      await call(capacityHandler, user, "PUT", "/workload-capacity", { personName: "Jordan Lee", hoursPerWeek: 40 });

      const wl = await call(workloadHandler, user, "GET", "/workload");
      expect(wl.body.capacity).toEqual([{ person: "Jordan Lee", hoursPerWeek: 40 }, { person: "samira", hoursPerWeek: 30 }]);
      const hours = wl.body.tasks.map((t: any) => t.effortHours).sort();
      expect(hours).toEqual([5, null]);

      await call(capacityHandler, user, "PUT", "/workload-capacity", { personName: "Jordan Lee", hoursPerWeek: null });
      expect((await call(workloadHandler, user, "GET", "/workload")).body.capacity).toEqual([{ person: "samira", hoursPerWeek: 30 }]);
    });

    it("names each workload task and its start date, so hours can be spread and a task can be opened", async () => {
      const user = await createTestUser("wl-ids@example.com");
      const project = await createTestProject(user.id);
      const [row] = await db().sql`INSERT INTO tasks (project_id, title, owner_name, start_date, due_date, effort_hours) VALUES (${project.id}, 'Spread me', 'Samira', '2026-12-07', '2026-12-11', 10) RETURNING id`;
      const { body } = await call(workloadHandler, user, "GET", "/workload");
      expect(body.tasks[0]).toMatchObject({ id: row.id, title: "Spread me", startDate: "2026-12-07", dueDate: "2026-12-11", effortHours: 10 });
    });

    it("keeps each account's list to itself", async () => {
      const a = await createTestUser("cap-a@example.com");
      const b = await createTestUser("cap-b@example.com");
      await call(capacityHandler, a, "PUT", "/workload-capacity", { personName: "Samira", hoursPerWeek: 20 });
      expect((await call(workloadHandler, b, "GET", "/workload")).body.capacity).toEqual([]);
    });

    it("refuses bad input, other methods, signed-out and paused accounts", async () => {
      const user = await createTestUser("cap-bad@example.com");
      for (const body of [{ personName: "", hoursPerWeek: 10 }, { personName: "A", hoursPerWeek: 169 }, { personName: "A", hoursPerWeek: -1 }, { personName: "A" }]) {
        expect((await call(capacityHandler, user, "PUT", "/workload-capacity", body)).status).toBe(400);
      }
      expect((await call(capacityHandler, user, "GET", "/workload-capacity")).status).toBe(405);
      expect((await capacityHandler(new Request(`${API}/workload-capacity`, { method: "PUT" }))).status).toBe(401);
      const paused = await pausedUser("cap-paused@example.com");
      expect((await call(capacityHandler, paused, "PUT", "/workload-capacity", { personName: "A", hoursPerWeek: 10 })).status).toBe(403);
    });
  });

  describe("budget lines", () => {
    it("adds lines in order, sorts spending into them, and reports planned, committed and spent", async () => {
      const user = await createTestUser("lines@example.com");
      const project = await createTestProject(user.id);
      const labor = await call(budgetLinesHandler, user, "POST", "/budget-lines", { projectId: project.id, category: "Labor", planned: 30000, committed: 12000 });
      expect(labor.status).toBe(201);
      expect(labor.body.budgetLine).toMatchObject({ category: "Labor", planned: 30000, committed: 12000, sortOrder: 0 });
      const tools = await call(budgetLinesHandler, user, "POST", "/budget-lines", { projectId: project.id, category: "Software" });
      expect(tools.body.budgetLine).toMatchObject({ planned: 0, committed: 0, sortOrder: 1 });

      const spend = await call(budgetHandler, user, "POST", "/budget", { projectId: project.id, description: "Contractor week 1", amount: 2500, budgetLineId: labor.body.budgetLine.id });
      expect(spend.body.costEntry.budget_line_id).toBe(labor.body.budgetLine.id);
      const loose = await call(budgetHandler, user, "POST", "/budget", { projectId: project.id, description: "Snacks", amount: 40 });
      expect(loose.body.costEntry.budget_line_id).toBeNull();

      // Move the loose entry into Software, then back out.
      await call(budgetHandler, user, "PATCH", "/budget", { id: loose.body.costEntry.id, budgetLineId: tools.body.budgetLine.id });
      let data = (await call(budgetHandler, user, "GET", `/budget?projectId=${project.id}`)).body;
      expect(data.budgetLines.map((l: any) => [l.category, l.spent])).toEqual([["Labor", 2500], ["Software", 40]]);
      await call(budgetHandler, user, "PATCH", "/budget", { id: loose.body.costEntry.id, budgetLineId: null });
      data = (await call(budgetHandler, user, "GET", `/budget?projectId=${project.id}`)).body;
      expect(data.budgetLines[1].spent).toBe(0);
      expect(data.metrics.ac).toBe(2540); // totals are unchanged by lines
    });

    it("edits, removes and restores a line, and logs each step", async () => {
      const user = await createTestUser("lines-edit@example.com");
      const project = await createTestProject(user.id);
      const { body } = await call(budgetLinesHandler, user, "POST", "/budget-lines", { projectId: project.id, category: "Travel", planned: 1000 });
      const id = body.budgetLine.id;
      const edited = await call(budgetLinesHandler, user, "PATCH", "/budget-lines", { id, planned: 1500, committed: 200 });
      expect(edited.body.budgetLine).toMatchObject({ category: "Travel", planned: 1500, committed: 200 });

      await call(budgetLinesHandler, user, "DELETE", `/budget-lines?id=${id}`);
      expect((await call(budgetHandler, user, "GET", `/budget?projectId=${project.id}`)).body.budgetLines).toEqual([]);
      await call(budgetLinesHandler, user, "PATCH", "/budget-lines", { id, restore: true });
      expect((await call(budgetHandler, user, "GET", `/budget?projectId=${project.id}`)).body.budgetLines).toHaveLength(1);

      const log = await db().sql`SELECT action, summary FROM activity_log WHERE entity_type = 'budget_line' ORDER BY created_at, action`;
      expect(log.map((r: any) => r.action).sort()).toEqual(["created", "deleted", "restored", "updated"]);
      expect(log.find((r: any) => r.action === "updated")?.summary).toBe("planned: $1000 → $1500; committed: $0 → $200");
    });

    it("refuses bad input, other projects' lines, strangers and paused accounts", async () => {
      const user = await createTestUser("lines-bad@example.com");
      const project = await createTestProject(user.id);
      const other = await createTestProject(user.id, "Other");
      expect((await call(budgetLinesHandler, user, "POST", "/budget-lines", { projectId: project.id, category: "  " })).status).toBe(400);
      expect((await call(budgetLinesHandler, user, "POST", "/budget-lines", { projectId: project.id, category: "X", planned: -5 })).status).toBe(400);
      const otherLine = (await call(budgetLinesHandler, user, "POST", "/budget-lines", { projectId: other.id, category: "Elsewhere" })).body.budgetLine;
      expect((await call(budgetHandler, user, "POST", "/budget", { projectId: project.id, description: "x", amount: 5, budgetLineId: otherLine.id })).status).toBe(400);

      const stranger = await createTestUser("lines-stranger@example.com");
      expect((await call(budgetLinesHandler, stranger, "POST", "/budget-lines", { projectId: project.id, category: "Mine now" })).status).toBe(404);
      expect((await call(budgetLinesHandler, stranger, "DELETE", `/budget-lines?id=${otherLine.id}`)).status).toBe(404);
      expect((await call(budgetLinesHandler, user, "GET", "/budget-lines")).status).toBe(405);

      const paused = await pausedUser("lines-paused@example.com");
      const pausedProject = await createTestProject(paused.id);
      expect((await call(budgetLinesHandler, paused, "POST", "/budget-lines", { projectId: pausedProject.id, category: "X" })).status).toBe(403);
    });
  });

  describe("fiscal year", () => {
    it("is calendar years by default, set only when sent, and checked", async () => {
      const user = await createTestUser("fy@example.com");
      const project = await createTestProject(user.id);
      const get = async () => (await call(budgetHandler, user, "GET", `/budget?projectId=${project.id}`)).body;
      expect((await get()).fiscalYearStartMonth).toBeNull();

      await call(budgetHandler, user, "PATCH", "/budget", { projectId: project.id, budgetAtCompletion: 5000, contingencyReserve: null, fiscalYearStartMonth: 7 });
      expect((await get()).fiscalYearStartMonth).toBe(7);
      // The existing Budget tab never sends the key: the month stays.
      await call(budgetHandler, user, "PATCH", "/budget", { projectId: project.id, budgetAtCompletion: 6000, contingencyReserve: null });
      expect((await get())).toMatchObject({ fiscalYearStartMonth: 7, budgetAtCompletion: 6000 });
      await call(budgetHandler, user, "PATCH", "/budget", { projectId: project.id, budgetAtCompletion: 6000, contingencyReserve: null, fiscalYearStartMonth: null });
      expect((await get()).fiscalYearStartMonth).toBeNull();

      for (const bad of [0, 13, 2.5, "7"]) {
        expect((await call(budgetHandler, user, "PATCH", "/budget", { projectId: project.id, budgetAtCompletion: 1, contingencyReserve: null, fiscalYearStartMonth: bad })).status).toBe(400);
      }
    });
  });

  it("the migration leaves existing rows as they were: every new column starts empty", async () => {
    const user = await createTestUser("additive@example.com");
    const project = await createTestProject(user.id);
    await db().sql`INSERT INTO tasks (project_id, title) VALUES (${project.id}, 'Old task')`;
    await db().sql`INSERT INTO cost_entries (project_id, description, amount) VALUES (${project.id}, 'Old cost', 10)`;
    const [t] = await db().sql`SELECT effort_hours FROM tasks WHERE project_id = ${project.id}`;
    const [c] = await db().sql`SELECT budget_line_id FROM cost_entries WHERE project_id = ${project.id}`;
    const [p] = await db().sql`SELECT fiscal_year_start_month FROM projects WHERE id = ${project.id}`;
    expect([t.effort_hours, c.budget_line_id, p.fiscal_year_start_month]).toEqual([null, null, null]);
  });
});
