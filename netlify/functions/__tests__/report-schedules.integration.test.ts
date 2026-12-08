import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";

// Every email goes to this stand-in: nothing is ever really sent.
const outbox: { to: string; subject: string; text: string; replyTo?: string; html?: string }[] = [];
vi.mock("../../lib/notify.ts", () => ({
  sendEmail: async (to: string, subject: string, text: string, replyTo?: string, html?: string) => {
    outbox.push({ to, subject, text, replyTo, html });
    return { sent: true };
  },
}));

import handler from "../report-schedules.mts";
import unsubscribe from "../report-unsubscribe.mts";
import { runDueReports } from "../send-reports.mts";
import { isDue, localClock, scheduleWords, cleanRecipients } from "../../lib/reportSchedule.ts";

// Redesign (Reports, mockup R6; draft, migration 20261210120000): emailed
// project reports. Runs against the throwaway test Postgres only.

const API = "https://tasketra.com/api";
type U = { id: string; email: string; cookie: string };
const call = async (user: U, method: string, path: string, body?: unknown) => {
  const res = await handler(asUser(user, { method, url: `${API}${path}`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};
const base = (projectId: string, o: any = {}) => ({
  projectId, audience: "sponsor", sections: ["health", "progress", "risks", "decisions"], frequency: "weekly", weekday: 5,
  recipients: ["Sponsor@Example.com", "board@example.org"], ...o,
});

// A Friday, 9am in New York (14:00 UTC), and the same Friday at 7am there.
const FRIDAY_9AM_NY = new Date("2026-12-11T14:00:00Z");
const FRIDAY_7AM_NY = new Date("2026-12-11T12:00:00Z");

async function seedProject(owner: U) {
  const p = await createTestProject(owner.id, "Case system modernization");
  await db().sql`INSERT INTO tasks (project_id, title, status, owner_name) VALUES (${p.id}, 'Draft requirements', 'done', 'Jordan'), (${p.id}, 'Pick vendor', 'not_started', 'Maria')`;
  await db().sql`INSERT INTO risks (project_id, title, probability, impact, status) VALUES (${p.id}, 'Contract award delayed', 'high', 'high', 'open')`;
  await db().sql`INSERT INTO decision_requests (project_id, title, deadline, status, options, public_token) VALUES (${p.id}, 'Steering committee meeting day', '2026-12-18', 'open', '["Tue", "Thu"]'::jsonb, ${'tok-' + p.id})`;
  return p.id;
}

describe("report timing (pure)", () => {
  it("reads the local clock and knows when a report is due", () => {
    const ny = localClock(FRIDAY_9AM_NY, "America/New_York");
    expect(ny).toEqual({ dayKey: "2026-12-11", hour: 9, weekday: 5, monthDay: 11 });
    expect(localClock(FRIDAY_9AM_NY, "nonsense/zone").hour).toBe(14);
    const weekly = { frequency: "weekly" as const, weekday: 5, month_day: null, last_sent_on: null };
    expect(isDue(weekly, ny)).toBe(true);
    expect(isDue(weekly, localClock(FRIDAY_7AM_NY, "America/New_York"))).toBe(false); // before 8am
    expect(isDue({ ...weekly, last_sent_on: "2026-12-11" }, ny)).toBe(false); // already sent today
    expect(isDue({ ...weekly, weekday: 1 }, ny)).toBe(false);
    expect(isDue({ frequency: "monthly", weekday: null, month_day: 11, last_sent_on: "2026-11-11" }, ny)).toBe(true);
    expect(scheduleWords(weekly)).toBe("Every Friday");
    expect(scheduleWords({ frequency: "monthly", weekday: null, month_day: 1 })).toBe("Monthly, on the 1st");
    expect(scheduleWords({ frequency: "monthly", weekday: null, month_day: 22 })).toBe("Monthly, on the 22nd");
    expect(cleanRecipients([" A@B.co ", "a@b.co"])).toEqual({ ok: ["a@b.co"] });
    expect(cleanRecipients(["not an email"])).toEqual({ bad: "not an email" });
  });
});

describe("report schedules (draft)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); outbox.length = 0; });

  it("schedules a report, lists it, and sends it at 8am on its day, once", async () => {
    const owner = await createTestUser("rep-owner@example.com");
    await db().sql`UPDATE users SET timezone = 'America/New_York', display_name = 'Jordan Lee' WHERE id = ${owner.id}`;
    const projectId = await seedProject(owner);

    const made = await call(owner, "POST", "/report-schedules", base(projectId, { note: "Here is this week's update." }));
    expect(made.status).toBe(201);
    expect(made.body.schedule).toMatchObject({ when: "Every Friday", recipients: ["sponsor@example.com", "board@example.org"], canManage: true, createdByName: "Jordan Lee", paused: false });
    expect((await call(owner, "GET", `/report-schedules?projectId=${projectId}`)).body.schedules).toHaveLength(1);

    expect(await runDueReports(FRIDAY_7AM_NY, async (...a: any[]) => { outbox.push({ to: a[0], subject: a[1], text: a[2] }); return { sent: true }; })).toEqual({ checked: 0, sent: 0 });
    const run = await runDueReports(FRIDAY_9AM_NY, async (to, subject, text, replyTo, html) => { outbox.push({ to, subject, text, replyTo, html }); return { sent: true }; });
    expect(run).toEqual({ checked: 1, sent: 2 });
    expect(outbox.map((m) => m.to)).toEqual(["sponsor@example.com", "board@example.org"]);
    const mail = outbox[0];
    expect(mail.subject).toBe("Case system modernization: project report, week of Dec 7, 2026");
    expect(mail.replyTo).toBe("rep-owner@example.com");
    expect(mail.text).toContain("Here is this week's update.");
    expect(mail.text).toContain("Tasks done: 1 of 2.");
    expect(mail.text).toContain("Contract award delayed. No owner yet. (High impact)");
    expect(mail.text).toContain("Steering committee meeting day, by Dec 18.");
    expect(mail.text).toContain("Jordan Lee (rep-owner@example.com) set up this report in Tasketra to arrive every friday.");
    expect(mail.text).toMatch(/To stop getting this report: .*\/api\/report-unsubscribe\?token=[0-9a-f]{48}/);
    expect(outbox[0].text.match(/token=([0-9a-f]+)/)![1]).not.toBe(outbox[1].text.match(/token=([0-9a-f]+)/)![1]);
    expect(mail.html).toContain("Case system modernization");

    // A second run the same day sends nothing.
    outbox.length = 0;
    expect((await runDueReports(new Date("2026-12-11T20:00:00Z"))).sent).toBe(0);
    const [row] = await db().sql`SELECT to_char(last_sent_on, 'YYYY-MM-DD') AS d, last_result FROM report_schedules`;
    expect(row).toEqual({ d: "2026-12-11", last_result: "sent to 2 of 2" });
  });

  it("unsubscribes one address from one report, and never adds it back silently", async () => {
    const owner = await createTestUser("rep-unsub@example.com");
    const projectId = await seedProject(owner);
    const { body } = await call(owner, "POST", "/report-schedules", base(projectId));
    const [r] = await db().sql`SELECT unsubscribe_token FROM report_recipients WHERE email = 'sponsor@example.com'`;
    const link = `${API}/report-unsubscribe?token=${r.unsubscribe_token}`;

    // Opening the link alone changes nothing.
    const view = await unsubscribe(new Request(link));
    expect(await view.text()).toContain("Stop these emails?");
    const res = await unsubscribe(new Request(link, { method: "POST" }));
    expect(await res.text()).toContain("sponsor@example.com will not get the Case system modernization report any more.");
    expect(await (await unsubscribe(new Request(`${API}/report-unsubscribe?token=${"0".repeat(48)}`))).text()).toContain("This link does not work");

    // Listing it again does not resubscribe it.
    const again = await call(owner, "PATCH", `/report-schedules?id=${body.schedule.id}`, { recipients: ["sponsor@example.com", "new@example.com"] });
    expect(again.body.schedule.recipients).toEqual(["new@example.com"]);
    expect(again.body.schedule.unsubscribed).toEqual(["sponsor@example.com"]);
    await runDueReports(FRIDAY_9AM_NY);
    expect(outbox.map((m) => m.to)).toEqual(["new@example.com"]);
  });

  it("sends once now without saving anything, a few times an hour at most", async () => {
    const owner = await createTestUser("rep-now@example.com");
    const projectId = await seedProject(owner);
    const now = await call(owner, "POST", "/report-schedules?action=send-now", base(projectId, { recipients: ["me@example.com"] }));
    expect(now.body).toEqual({ sent: 1, total: 1 });
    expect(outbox[0].text).not.toContain("To stop getting this report");
    expect(await db().sql`SELECT id FROM report_schedules`).toHaveLength(0);
    for (let i = 0; i < 4; i++) await call(owner, "POST", "/report-schedules?action=send-now", base(projectId, { recipients: ["me@example.com"] }));
    const sixth = await call(owner, "POST", "/report-schedules?action=send-now", base(projectId, { recipients: ["me@example.com"] }));
    expect(sixth.status).toBe(429);
    expect(sixth.body.error).toContain("up to 5 reports an hour");
  });

  it("checks what it is given, kindly", async () => {
    const owner = await createTestUser("rep-check@example.com");
    const projectId = await seedProject(owner);
    const bad = async (o: any) => (await call(owner, "POST", "/report-schedules", base(projectId, o))).body.error;
    expect(await bad({ recipients: ["sponsor@example"] })).toBe("sponsor@example does not look like an email address. Check it and try again.");
    expect(await bad({ recipients: [] })).toBe("Add at least one email address.");
    expect(await bad({ recipients: Array.from({ length: 11 }, (_, i) => `p${i}@example.com`) })).toBe("A report can go to up to 10 people.");
    expect(await bad({ sections: [] })).toBe("Choose at least one thing to include.");
    expect(await bad({ audience: "everyone" })).toBe("Choose who the report is for.");
    expect(await bad({ frequency: "daily" })).toBe("Choose how often to send it.");
    expect(await bad({ frequency: "monthly", monthDay: 31 })).toBe("Choose how often to send it.");
  });

  it("only people who can open the project see or schedule its reports; only the creator or manager changes them", async () => {
    const owner = await createTestUser("rep-own@example.com");
    const member = await createTestUser("rep-mem@example.com");
    const stranger = await createTestUser("rep-str@example.com");
    const projectId = await seedProject(owner);
    await db().sql`INSERT INTO project_members (project_id, user_id, invited_email, status) VALUES (${projectId}, ${member.id}, ${member.email}, 'active')`;
    expect((await call(stranger, "POST", "/report-schedules", base(projectId))).status).toBe(404);
    expect((await call(stranger, "GET", `/report-schedules?projectId=${projectId}`)).status).toBe(404);

    const mine = (await call(member, "POST", "/report-schedules", base(projectId))).body.schedule;
    const theirs = (await call(owner, "POST", "/report-schedules", base(projectId, { frequency: "monthly", monthDay: 1 }))).body.schedule;
    const seen = (await call(member, "GET", `/report-schedules?projectId=${projectId}`)).body.schedules;
    expect(seen.map((s: any) => [s.when, s.canManage])).toEqual([["Every Friday", true], ["Monthly, on the 1st", false]]);
    const denied = await call(member, "PATCH", `/report-schedules?id=${theirs.id}`, { paused: true });
    expect(denied.status).toBe(403);
    expect(denied.body.error).toContain("Only the person who set up this report");
    // The project owner manages the project, so can pause the member's report.
    expect((await call(owner, "PATCH", `/report-schedules?id=${mine.id}`, { paused: true })).body.schedule.paused).toBe(true);
    expect((await call(stranger, "DELETE", `/report-schedules?id=${mine.id}`)).status).toBe(404);
  });

  it("pauses a report whose creator lost access, and Undo brings back a deleted one", async () => {
    const owner = await createTestUser("rep-lost-owner@example.com");
    const member = await createTestUser("rep-lost@example.com");
    const projectId = await seedProject(owner);
    await db().sql`INSERT INTO project_members (project_id, user_id, invited_email, status) VALUES (${projectId}, ${member.id}, ${member.email}, 'active')`;
    const s = (await call(member, "POST", "/report-schedules", base(projectId))).body.schedule;
    await db().sql`DELETE FROM project_members WHERE user_id = ${member.id}`;
    expect((await runDueReports(FRIDAY_9AM_NY)).sent).toBe(0);
    expect(outbox).toEqual([]);
    const [row] = await db().sql`SELECT paused_at, last_result FROM report_schedules WHERE id = ${s.id}`;
    expect(row.paused_at).not.toBeNull();
    expect(row.last_result).toContain("can no longer open this project");

    const t = (await call(owner, "POST", "/report-schedules", base(projectId))).body.schedule;
    expect((await call(owner, "DELETE", `/report-schedules?id=${t.id}`)).status).toBe(200);
    expect((await call(owner, "GET", `/report-schedules?projectId=${projectId}`)).body.schedules.map((x: any) => x.id)).toEqual([s.id]);
    expect((await call(owner, "PATCH", `/report-schedules?id=${t.id}`, { restore: true })).body.schedule.id).toBe(t.id);
  });

  it("waits while the creator's account is paused, and refuses changes then", async () => {
    const owner = await createTestUser("rep-paused@example.com");
    const projectId = await seedProject(owner);
    await call(owner, "POST", "/report-schedules", base(projectId));
    await db().sql`INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) VALUES (${owner.id}, 'cus_rep', 'sub_rep', 'canceled')`;
    expect((await runDueReports(FRIDAY_9AM_NY)).sent).toBe(0);
    const [row] = await db().sql`SELECT last_sent_on, last_result, paused_at FROM report_schedules`;
    expect(row).toMatchObject({ last_sent_on: null, paused_at: null });
    expect(row.last_result).toContain("paused");
    expect((await call(owner, "POST", "/report-schedules", base(projectId))).status).toBe(403);
    expect((await call(owner, "GET", `/report-schedules?projectId=${projectId}`)).status).toBe(200);
  });

  it("asks you to sign in", async () => {
    expect((await handler(new Request(`${API}/report-schedules?projectId=x`))).status).toBe(401);
  });
});
