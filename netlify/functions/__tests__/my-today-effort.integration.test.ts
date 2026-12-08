import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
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
});
