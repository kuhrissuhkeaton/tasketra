import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import timeOffHandler from "../time-off.mts";
import workloadHandler from "../workload.mts";

// Redesign (draft, migration 20261208130000): days off and holidays, per
// account, read back by /api/workload for its four-week window. Runs
// against the throwaway test Postgres only.

const API = "https://tasketra.com/api";
type U = { id: string; cookie: string };
const call = async (handler: (r: Request) => Promise<Response>, user: U, method: string, path: string, body?: unknown) => {
  const res = await handler(asUser(user, { method, url: `${API}${path}`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};

// The workload window is anchored to the real current week (Sunday, UTC).
function windowStart(): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}
const plus = (key: string, n: number) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

describe("time off (draft)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("adds days off for a person and holidays for everyone, and workload returns those in its window", async () => {
    const user = await createTestUser("off@example.com");
    const w = windowStart();
    const away = await call(timeOffHandler, user, "POST", "/time-off", { personName: "  Maria  ", startDate: plus(w, 1), endDate: plus(w, 2), note: "Dentist" });
    expect(away.status).toBe(201);
    expect(away.body.timeOff).toMatchObject({ person: "Maria", startDate: plus(w, 1), endDate: plus(w, 2), note: "Dentist" });
    const holiday = await call(timeOffHandler, user, "POST", "/time-off", { personName: null, startDate: plus(w, 18), endDate: plus(w, 18), note: "Holiday" });
    expect(holiday.body.timeOff.person).toBeNull();
    // Outside the window: not returned.
    await call(timeOffHandler, user, "POST", "/time-off", { personName: "Maria", startDate: plus(w, 60), endDate: plus(w, 61) });
    // Overlapping the window's first day from before: returned.
    await call(timeOffHandler, user, "POST", "/time-off", { personName: "Lee", startDate: plus(w, -3), endDate: w });

    const wl = await call(workloadHandler, user, "GET", "/workload");
    expect(wl.body.timeOff.map((t: any) => `${t.person ?? "everyone"} ${t.startDate}`)).toEqual([
      `Lee ${plus(w, -3)}`, `Maria ${plus(w, 1)}`, `everyone ${plus(w, 18)}`,
    ]);
  });

  it("removes an entry, and only the account's own", async () => {
    const a = await createTestUser("off-a@example.com");
    const b = await createTestUser("off-b@example.com");
    const w = windowStart();
    const { body } = await call(timeOffHandler, a, "POST", "/time-off", { personName: "Maria", startDate: w, endDate: w });
    expect((await call(timeOffHandler, b, "DELETE", `/time-off?id=${body.timeOff.id}`)).status).toBe(404);
    expect((await call(workloadHandler, b, "GET", "/workload")).body.timeOff).toEqual([]);
    expect((await call(timeOffHandler, a, "DELETE", `/time-off?id=${body.timeOff.id}`)).status).toBe(200);
    expect((await call(workloadHandler, a, "GET", "/workload")).body.timeOff).toEqual([]);
  });

  it("lists the account's own entries that end on or after a day, even while paused", async () => {
    const a = await createTestUser("off-list-a@example.com");
    const b = await createTestUser("off-list-b@example.com");
    const w = windowStart();
    await call(timeOffHandler, a, "POST", "/time-off", { personName: "Maria", startDate: plus(w, -10), endDate: plus(w, -8) }); // over before w
    await call(timeOffHandler, a, "POST", "/time-off", { personName: null, startDate: plus(w, 3), endDate: plus(w, 3), note: "Holiday" });
    await call(timeOffHandler, a, "POST", "/time-off", { personName: "Jordan", startDate: plus(w, -1), endDate: plus(w, 1) });
    await call(timeOffHandler, b, "POST", "/time-off", { personName: "Jordan", startDate: w, endDate: w });
    const list = await call(timeOffHandler, a, "GET", `/time-off?from=${w}`);
    expect(list.status).toBe(200);
    expect(list.body.timeOff.map((t: any) => `${t.person ?? "everyone"} ${t.startDate}`)).toEqual([`Jordan ${plus(w, -1)}`, `everyone ${plus(w, 3)}`]);
    expect((await call(timeOffHandler, a, "GET", "/time-off?from=soon")).status).toBe(400);
    await db().sql`INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) VALUES (${a.id}, 'cus_l', 'sub_l', 'canceled')`;
    expect((await call(timeOffHandler, a, "GET", `/time-off?from=${w}`)).body.timeOff).toHaveLength(2);
  });

  it("refuses bad dates, backwards and overlong ranges, other methods, signed-out and paused accounts", async () => {
    const user = await createTestUser("off-bad@example.com");
    for (const body of [
      { personName: "A", startDate: "2026-13-01", endDate: "2026-13-02" },
      { personName: "A", startDate: "2026-12-10", endDate: "2026-12-09" },
      { personName: "A", startDate: "2026-01-01", endDate: "2027-06-01" },
      { personName: "   ", startDate: "2026-12-10", endDate: "2026-12-10" },
    ]) {
      expect((await call(timeOffHandler, user, "POST", "/time-off", body)).status).toBe(400);
    }
    expect((await call(timeOffHandler, user, "PUT", "/time-off")).status).toBe(405);
    expect((await call(timeOffHandler, user, "GET", "/time-off")).status).toBe(400); // GET needs ?from=
    expect((await timeOffHandler(new Request(`${API}/time-off`, { method: "POST" }))).status).toBe(401);
    const paused = await createTestUser("off-paused@example.com");
    await db().sql`INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) VALUES (${paused.id}, 'cus_p', 'sub_p', 'canceled')`;
    expect((await call(timeOffHandler, paused, "POST", "/time-off", { personName: null, startDate: "2026-12-25", endDate: "2026-12-25" })).status).toBe(403);
  });

  it("the database itself refuses a backwards range", async () => {
    const user = await createTestUser("off-check@example.com");
    await expect(db().sql`INSERT INTO time_off (account_user_id, person_name, start_date, end_date) VALUES (${user.id}, 'A', '2026-12-10', '2026-12-09')`).rejects.toThrow();
  });
});
