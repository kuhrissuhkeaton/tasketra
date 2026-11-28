// gatherHealthInputs (R3, plan §2.3 C2): the one input assembly every
// status consumer shares. These tests pin (a) the verdict/reasons/counts
// it returns for known data, and (b) the WS3 day-key seam: overdue is
// counted against the project OWNER's stored-zone day, with a UTC
// fallback when no zone is stored (Kk's R3 decision, 2026-11-28).
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "./testDb.ts";
import { createTestUser, createTestProject } from "../../functions/__tests__/fixtures.ts";
import { db } from "../db.ts";
import { gatherHealthInputs } from "../healthInputs.ts";
import { projectHealth } from "../portfolioHealth.ts";
import { localDateKeyInZone } from "../delight.ts";

async function insertTask(projectId: string, opts: { status?: string; dueDate?: string } = {}) {
  const database = db();
  await database.sql`
    INSERT INTO tasks (project_id, title, status, due_date)
    VALUES (${projectId}, 'Seed task', ${opts.status ?? "not_started"}, ${opts.dueDate ?? null})
  `;
}

async function insertRisk(projectId: string, opts: { probability?: string; impact?: string } = {}) {
  const database = db();
  await database.sql`
    INSERT INTO risks (project_id, title, probability, impact, status)
    VALUES (${projectId}, 'Seed risk', ${opts.probability ?? "high"}, ${opts.impact ?? "high"}, 'open')
  `;
}

async function insertIssue(projectId: string, severity = "high") {
  const database = db();
  await database.sql`
    INSERT INTO issues (project_id, title, severity, status)
    VALUES (${projectId}, 'Seed issue', ${severity}, 'open')
  `;
}

async function setTimezone(userId: string, timezone: string | null) {
  const database = db();
  await database.sql`UPDATE users SET timezone = ${timezone} WHERE id = ${userId}`;
}

/** Shift a YYYY-MM-DD key by whole days (UTC arithmetic on the key). */
function shiftKey(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describe("gatherHealthInputs", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("returns an empty map for no projects, and a clean verdict for an empty project", async () => {
    const database = db();
    expect((await gatherHealthInputs(database, [])).size).toBe(0);
    const owner = await createTestUser("hi-empty@example.com");
    const p = await createTestProject(owner.id, "Empty");
    const got = await gatherHealthInputs(database, [p.id]);
    const g = got.get(p.id)!;
    expect(g.health).toBe("on_track");
    expect(g.score).toBe(0);
    expect(g.reasons).toEqual([]);
    expect(g.counts.overdueTasks).toBe(0);
  });

  it("assembles the same verdict the engine gives the same counts, with reasons attached", async () => {
    const database = db();
    const owner = await createTestUser("hi-verdict@example.com");
    const p = await createTestProject(owner.id, "Troubled");
    const yesterdayUtc = shiftKey(new Date().toISOString().slice(0, 10), -1);
    await insertTask(p.id, { dueDate: yesterdayUtc });
    await insertTask(p.id, { dueDate: yesterdayUtc });
    await insertRisk(p.id);
    await insertIssue(p.id);

    const g = (await gatherHealthInputs(database, [p.id])).get(p.id)!;
    // 2 overdue (owner has no stored zone → UTC day) + 1 high risk + 1
    // high issue (which forces off_track on its own).
    expect(g.input).toEqual({
      overdueTasks: 2, highRisks: 1, highIssues: 1,
      cpi: null, spi: null, offTrackObjectives: 0, atRiskObjectives: 0,
    });
    expect(g.health).toBe(projectHealth(g.input).health);
    expect(g.health).toBe("off_track");
    expect(g.reasons).toEqual([
      { code: "overdue_tasks", count: 2 },
      { code: "high_issues", count: 1 },
      { code: "high_risks", count: 1 },
    ]);
    expect(g.counts.openRisks).toBe(1);
    expect(g.counts.openIssues).toBe(1);
    expect(g.counts.leafOverdueTasks).toBe(2);
  });

  it("counts overdue against the owner's stored-zone day, not the server's UTC day", async () => {
    const database = db();
    const now = new Date();
    const utcToday = now.toISOString().slice(0, 10);
    // At any hour, at least one of these zones is a day ahead of UTC or a
    // day behind it; pick whichever currently differs so the case is
    // deterministic whenever the suite runs.
    const ahead = "Pacific/Kiritimati"; // UTC+14
    const behind = "Pacific/Midway"; // UTC-11 (no DST since 2009... Samoa time)
    const aheadKey = localDateKeyInZone(now, ahead);
    const behindKey = localDateKeyInZone(now, behind);

    if (aheadKey !== utcToday) {
      // Owner's local today is UTC tomorrow: a task due on the UTC day is
      // already past due where the owner lives, though the old UTC rule
      // would not count it yet.
      const owner = await createTestUser("hi-ahead@example.com");
      await setTimezone(owner.id, ahead);
      const p = await createTestProject(owner.id, "Ahead");
      await insertTask(p.id, { dueDate: utcToday });
      const g = (await gatherHealthInputs(database, [p.id])).get(p.id)!;
      expect(g.counts.overdueTasks).toBe(1);
    } else {
      // Owner's local today is UTC yesterday: a task due on the UTC-yesterday
      // day is due TODAY where the owner lives — not yet overdue — though
      // the old UTC rule would already count it.
      expect(behindKey).not.toBe(utcToday);
      const owner = await createTestUser("hi-behind@example.com");
      await setTimezone(owner.id, behind);
      const p = await createTestProject(owner.id, "Behind");
      await insertTask(p.id, { dueDate: shiftKey(utcToday, -1) });
      const g = (await gatherHealthInputs(database, [p.id])).get(p.id)!;
      expect(g.counts.overdueTasks).toBe(0);
    }
  });

  it("an unrecognized stored zone falls back to the UTC day instead of failing", async () => {
    const database = db();
    const owner = await createTestUser("hi-badzone@example.com");
    await setTimezone(owner.id, "Not/ARealZone");
    const p = await createTestProject(owner.id, "Bad zone");
    const yesterdayUtc = shiftKey(new Date().toISOString().slice(0, 10), -1);
    await insertTask(p.id, { dueDate: yesterdayUtc });
    const g = (await gatherHealthInputs(database, [p.id])).get(p.id)!;
    expect(g.counts.overdueTasks).toBe(1);
  });
});
