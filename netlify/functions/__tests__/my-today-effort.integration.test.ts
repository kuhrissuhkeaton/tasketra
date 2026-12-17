import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import importHandler from "../project-import.mts";
import tasksHandler from "../tasks.mts";
import myTodayHandler from "../my-today.mts";

// Redesign (My work): /api/my-today carries each task's hours of work, so
// the week strip can show how full each day is. Read-only; needs the
// effort_hours column from migration 20261208120000.

const API = "https://tasketra.com/api";
type U = { id: string; cookie: string };
const call = async (handler: (r: Request) => Promise<Response>, user: U, method: string, path: string, body?: unknown) => {
  const res = await handler(asUser(user, { method, url: `${API}${path}`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};

describe("my-today hours of work", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("returns effort_hours as a number, or null when nobody estimated it", async () => {
    const user = await createTestUser("hours@example.com");
    const project = await createTestProject(user.id, "Hours project");
    await call(tasksHandler, user, "POST", "/tasks", { projectId: project.id, title: "Sized", effortHours: 6.5 });
    await call(tasksHandler, user, "POST", "/tasks", { projectId: project.id, title: "Unsized" });
    const res = await call(myTodayHandler, user, "GET", "/my-today");
    expect(res.status).toBe(200);
    const byTitle = Object.fromEntries(res.body.tasks.map((t: any) => [t.title, t.effort_hours]));
    expect(byTitle).toEqual({ Sized: 6.5, Unsized: null });
  });

  it("returns decisions only for the viewer's active projects and when the briefing asks for them", async () => {
    const viewer = await createTestUser("viewer@example.com");
    const other = await createTestUser("other@example.com");
    const visible = await createTestProject(viewer.id, "Visible");
    const hidden = await createTestProject(other.id, "Hidden");
    for (const project of [visible, hidden]) {
      const [recipient] = await db().sql`INSERT INTO stakeholders (project_id,name,email) VALUES (${project.id}, 'Viewer', 'viewer@example.com') RETURNING id`;
      const [decision] = await db().sql`INSERT INTO decision_requests (project_id,title,options,public_token)
        VALUES (${project.id}, ${project.name}, '[]', ${crypto.randomUUID()}) RETURNING id`;
      await db().sql`INSERT INTO decision_request_recipients (decision_request_id,stakeholder_id) VALUES (${decision.id}, ${recipient.id})`;
    }
    const normal = await call(myTodayHandler, viewer, "GET", "/my-today");
    expect(normal.body).not.toHaveProperty("briefingDecisions");
    const briefing = await call(myTodayHandler, viewer, "GET", "/my-today?briefing=1");
    expect(briefing.body.briefingDecisions.map((d: any) => d.title)).toEqual(["Visible"]);
  });

  it("validates the whole import, then writes a project and tasks once even on a retry", async () => {
    const user = await createTestUser("importer@example.com", { foundingMember: true });
    const id = crypto.randomUUID();
    const input = { id, name: "Imported", tasks: [{ title: "Plan kickoff", dueDate: "2027-02-30", description: "Agree the brief." }] };
    expect((await call(importHandler, user, "POST", "/project-import", input)).status).toBe(400);
    expect(await db().sql`SELECT id FROM projects WHERE id = ${id}`).toHaveLength(0);
    input.tasks[0].dueDate = "2027-02-28";
    expect((await call(importHandler, user, "POST", "/project-import", input)).status).toBe(201);
    expect((await call(importHandler, user, "POST", "/project-import", input)).status).toBe(200);
    const rows = await db().sql`SELECT title, to_char(due_date, 'YYYY-MM-DD') AS due_date FROM tasks WHERE project_id = ${id}`;
    expect(rows).toEqual([{ title: "Plan kickoff", due_date: "2027-02-28" }]);
  });
});
