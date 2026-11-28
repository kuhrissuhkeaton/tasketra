// The joint WS2×WS3 test (Step 1 plan §3.6), completed by R4: the status
// engine's overdue count is computed from the project OWNER's stored
// zone — the same day key the owner's Today screen buckets by — so the
// two agree across zones, and the count does not depend on the server
// process's own zone. R4's lifecycle is what fills the zone this test
// exercises; before it, effectively every owner sat on the UTC fallback.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "./testDb.ts";
import { createTestUser, createTestProject } from "../../functions/__tests__/fixtures.ts";
import { db } from "../db.ts";
import { gatherHealthInputs } from "../healthInputs.ts";
import { dayKeyInZone } from "../format.ts";
import { bucketTasks, type TodayTask } from "../../../src/lib/today.ts";

/** Shift a YYYY-MM-DD key by whole days (UTC arithmetic on the key). */
function shiftKey(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function insertTask(projectId: string, dueDate: string) {
  const database = db();
  await database.sql`
    INSERT INTO tasks (project_id, title, status, due_date)
    VALUES (${projectId}, 'Seed task', 'not_started', ${dueDate})
  `;
}

async function setTimezone(userId: string, timezone: string | null) {
  const database = db();
  await database.sql`UPDATE users SET timezone = ${timezone} WHERE id = ${userId}`;
}

describe("engine × timezone (joint)", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("an Auckland owner's yesterday is overdue for the engine AND for their Today, while UTC is still on an earlier day", async () => {
    const now = new Date();
    const aucklandToday = dayKeyInZone(now, "Pacific/Auckland");
    const dueYesterdayAuckland = shiftKey(aucklandToday, -1);

    const owner = await createTestUser("auckland@example.com");
    await setTimezone(owner.id, "Pacific/Auckland");
    const project = await createTestProject(owner.id);
    await insertTask(project.id, dueYesterdayAuckland);

    const gathered = await gatherHealthInputs(db(), [project.id]);
    expect(gathered.get(project.id)?.counts.overdueTasks).toBe(1);
    // R4 also moved the leaf-due count in the same query onto the
    // owner-zone day, so EVM "due" and the engine's "overdue" agree.
    expect(gathered.get(project.id)?.counts.leafOverdueTasks).toBe(1);

    // The owner's Today screen, bucketing by the owner's own day key,
    // reaches the same verdict about the same task.
    const task: TodayTask = {
      id: "t1", title: "Seed task", status: "not_started", owner_name: null,
      due_date: dueYesterdayAuckland, project_id: project.id,
      project_name: project.name, project_stage: "plan",
    };
    expect(bucketTasks([task], aucklandToday).overdue).toHaveLength(1);
  });

  it("the same physical due date is judged against each owner's own today", async () => {
    const now = new Date();
    const aucklandToday = dayKeyInZone(now, "Pacific/Auckland");
    const utcToday = dayKeyInZone(now, "UTC");
    const due = shiftKey(aucklandToday, -1);

    const utcOwner = await createTestUser("utc@example.com");
    await setTimezone(utcOwner.id, "UTC");
    const utcProject = await createTestProject(utcOwner.id);
    await insertTask(utcProject.id, due);

    const gathered = await gatherHealthInputs(db(), [utcProject.id]);
    // The UTC owner's verdict follows UTC's today — which may or may not
    // have rolled past the due date yet, depending on the hour. The
    // engine must match the owner's zone either way (and whenever
    // Auckland's today is ahead of UTC's, the two owners disagree about
    // the same date: overdue in Auckland, not yet in UTC).
    expect(gathered.get(utcProject.id)?.counts.overdueTasks).toBe(due < utcToday ? 1 : 0);
    if (aucklandToday > utcToday) {
      expect(gathered.get(utcProject.id)?.counts.overdueTasks).toBe(0);
    }
  });

  it("the count is identical whatever zone the server process runs in", async () => {
    const now = new Date();
    const aucklandToday = dayKeyInZone(now, "Pacific/Auckland");
    const owner = await createTestUser("anywhere@example.com");
    await setTimezone(owner.id, "Pacific/Auckland");
    const project = await createTestProject(owner.id);
    await insertTask(project.id, shiftKey(aucklandToday, -1));

    for (const tz of ["UTC", "America/New_York", "Pacific/Auckland"]) {
      vi.stubEnv("TZ", tz);
      const gathered = await gatherHealthInputs(db(), [project.id]);
      expect(gathered.get(project.id)?.counts.overdueTasks).toBe(1);
    }
  });

  it("a NULL-zone owner keeps the UTC fallback (the dormant-account case)", async () => {
    const now = new Date();
    const utcToday = dayKeyInZone(now, "UTC");
    const owner = await createTestUser("dormant@example.com");
    await setTimezone(owner.id, null);
    const project = await createTestProject(owner.id);
    await insertTask(project.id, shiftKey(utcToday, -1));
    await insertTask(project.id, utcToday);

    const gathered = await gatherHealthInputs(db(), [project.id]);
    expect(gathered.get(project.id)?.counts.overdueTasks).toBe(1);
  });
});
