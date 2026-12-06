import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import projectsHandler from "../projects.mts";
import tasksHandler from "../tasks.mts";
import decisionsHandler from "../decisions.mts";
import risksHandler from "../risks.mts";
import syncTemplatesHandler from "../sync-templates.mts";

// v219: a workspace whose trial ended without a subscription is PAUSED --
// read-only. These tests drive the real handlers: a paused user keeps
// full read access but every representative write is refused 403 with the
// reason, while trialing and founding users write exactly as before.

const API = "https://tasketra.com/api";
const SECTIONS = { order: ["counts", "decisions"], off: [] as string[] };

async function giveSubscription(userId: string, status: string) {
  const database = db();
  await database.sql`
    INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status)
    VALUES (${userId}, 'cus_paused', 'sub_paused', ${status})
  `;
}

async function pausedUser(email: string) {
  const user = await createTestUser(email);
  await giveSubscription(user.id, "canceled");
  return user;
}

describe("v219 paused (read-only) enforcement", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("refuses representative writes with 403 and the reason", async () => {
    const user = await pausedUser("paused-writes@example.com");
    const project = await createTestProject(user.id, "Paused project");

    const projectCreate = await projectsHandler(
      asUser(user, { method: "POST", url: `${API}/projects`, body: { name: "Nope" } })
    );
    expect(projectCreate.status).toBe(403);
    const projectBody = await jsonBody<{ error: string }>(projectCreate);
    expect(projectBody.error).toContain("read-only");

    const taskCreate = await tasksHandler(
      asUser(user, { method: "POST", url: `${API}/tasks`, body: { projectId: project.id, title: "Nope" } })
    );
    expect(taskCreate.status).toBe(403);

    const decisionCreate = await decisionsHandler(
      asUser(user, {
        method: "POST",
        url: `${API}/decisions`,
        body: { projectId: project.id, title: "Nope?", options: ["Yes", "No"] },
      })
    );
    expect(decisionCreate.status).toBe(403);

    const riskCreate = await risksHandler(
      asUser(user, { method: "POST", url: `${API}/risks`, body: { projectId: project.id, title: "Nope" } })
    );
    expect(riskCreate.status).toBe(403);

    const templateCreate = await syncTemplatesHandler(
      asUser(user, {
        method: "POST",
        url: `${API}/sync-templates`,
        body: { audience: "team", name: "Nope", sections: SECTIONS },
      })
    );
    expect(templateCreate.status).toBe(403);

    // And nothing was written behind the refusals.
    const database = db();
    const [{ count: projectCount }] = await database.sql<{ count: number }>`
      SELECT count(*)::int AS count FROM projects WHERE owner_id = ${user.id}
    `;
    expect(projectCount).toBe(1);
    const [{ count: taskCount }] = await database.sql<{ count: number }>`
      SELECT count(*)::int AS count FROM tasks WHERE project_id = ${project.id}
    `;
    expect(taskCount).toBe(0);
  });

  it("keeps reads fully open for a paused user", async () => {
    const user = await pausedUser("paused-reads@example.com");
    const project = await createTestProject(user.id, "Readable project");

    const projects = await projectsHandler(asUser(user, { method: "GET", url: `${API}/projects` }));
    expect(projects.status).toBe(200);

    const tasks = await tasksHandler(
      asUser(user, { method: "GET", url: `${API}/tasks?projectId=${project.id}` })
    );
    expect(tasks.status).toBe(200);

    const templates = await syncTemplatesHandler(
      asUser(user, { method: "GET", url: `${API}/sync-templates?audience=team` })
    );
    expect(templates.status).toBe(200);
  });

  it("lets a trialing user write normally", async () => {
    const user = await createTestUser("trialing-writes@example.com");
    await giveSubscription(user.id, "trialing");
    const project = await createTestProject(user.id, "Trial project");

    const taskCreate = await tasksHandler(
      asUser(user, { method: "POST", url: `${API}/tasks`, body: { projectId: project.id, title: "Real task" } })
    );
    expect(taskCreate.status).toBe(201);

    const templateCreate = await syncTemplatesHandler(
      asUser(user, {
        method: "POST",
        url: `${API}/sync-templates`,
        body: { audience: "team", name: "Trial pack", sections: SECTIONS },
      })
    );
    expect(templateCreate.status).toBe(200);
  });

  it("lets a founding member write normally (founding is never paused)", async () => {
    const user = await createTestUser("founding-writes@example.com", { foundingMember: true });
    // Even with a dead subscription row on file, founding wins.
    await giveSubscription(user.id, "canceled");
    const project = await createTestProject(user.id, "Founding project");

    const riskCreate = await risksHandler(
      asUser(user, { method: "POST", url: `${API}/risks`, body: { projectId: project.id, title: "Real risk" } })
    );
    expect(riskCreate.status).toBe(201);
  });

  it("treats a past_due user inside the grace period as writable, and one past it as paused", async () => {
    const database = db();
    const user = await createTestUser("grace@example.com");
    await giveSubscription(user.id, "past_due");
    const project = await createTestProject(user.id, "Grace project");

    const inside = await tasksHandler(
      asUser(user, { method: "POST", url: `${API}/tasks`, body: { projectId: project.id, title: "Inside grace" } })
    );
    expect(inside.status).toBe(201);

    await database.sql`UPDATE subscriptions SET past_due_since = now() - interval '30 days' WHERE user_id = ${user.id}`;
    const beyond = await tasksHandler(
      asUser(user, { method: "POST", url: `${API}/tasks`, body: { projectId: project.id, title: "Beyond grace" } })
    );
    expect(beyond.status).toBe(403);
  });
});
