import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { withSentry } from "../lib/sentry.ts";
import { hasProjectAccess, isProjectManager } from "../lib/ownership.ts";
import { requireVerifiedEmail } from "../lib/emailVerification.ts";
import { checkRateLimit } from "../lib/rate-limit.ts";
import { sendEmail } from "../lib/notify.ts";
import {
  MAX_RECIPIENTS, MAX_SCHEDULES_PER_PROJECT, cleanRecipients, cleanSections, deliverReport, isAudience, newUnsubscribeToken, scheduleWords, type Sender,
} from "../lib/reportSchedule.ts";

// Redesign (Reports, mockup R6; draft, migration 20261210120000): project
// reports emailed on a schedule, or once right now.
//
//   GET    ?projectId=   the project's scheduled reports, for anyone who can
//          open the project (so everyone can see what is being sent, and to whom).
//   POST   { projectId, audience, sections, frequency, weekday | monthDay,
//            recipients, note? }   schedule a report
//   POST   ?action=send-now { projectId, audience, sections, recipients, note? }
//          "Once": email it now; nothing is saved. At most 5 sends an hour.
//   PATCH  ?id=  { audience?, sections?, frequency?, weekday?, monthDay?,
//                  recipients?, note?, paused?, restore? }
//   DELETE ?id=   soft delete (the screen's Undo sends restore: true)
//
// Anyone who can open the project may schedule a report. Its creator, or
// whoever manages the project, may change or delete it. It is sent at 8am in
// the creator's time zone by send-reports.mts, built from what the creator
// can see at that moment. Recipients can be any address, at most 10, and
// every email carries its own unsubscribe link. An address that
// unsubscribed is never silently added back.

const MAX_NOTE = 500;
const SEND_NOW_PER_HOUR = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const NOT_FOUND = "That report was not found. It may have been deleted.";

type Row = {
  id: string; project_id: string; created_by: string; creator_name: string | null; creator_email: string;
  audience: string; sections: string[]; frequency: "weekly" | "monthly"; weekday: number | null; month_day: number | null;
  note: string | null; last_sent_on: string | null; last_result: string | null; paused_at: string | null; created_at: string;
};

function timing(body: any, current?: Row): { frequency: "weekly" | "monthly"; weekday: number | null; month_day: number | null } | null {
  const frequency = body.frequency ?? current?.frequency;
  if (frequency === "weekly") {
    const w = body.weekday ?? current?.weekday ?? 5;
    return Number.isInteger(w) && w >= 0 && w <= 6 ? { frequency, weekday: w, month_day: null } : null;
  }
  if (frequency === "monthly") {
    const d = body.monthDay ?? current?.month_day ?? 1;
    return Number.isInteger(d) && d >= 1 && d <= 28 ? { frequency, weekday: null, month_day: d } : null;
  }
  return null;
}

function cleanNote(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || typeof v !== "string") return null;
  return v.trim().slice(0, MAX_NOTE) || null;
}

export default withSentry(async (req: Request) => {
  const signedIn = await getUserIdFromRequest(req);
  if (!signedIn) return json({ error: "Not authenticated" }, { status: 401 });
  const userId: string = signedIn;
  if (!["GET", "POST", "PATCH", "DELETE"].includes(req.method)) return json({ error: "Method not allowed" }, { status: 405 });
  const database = db();
  const url = new URL(req.url);

  async function load(where: { projectId?: string; id?: string }) {
    const rows = await database.sql<Row>`
      SELECT s.id, s.project_id, s.created_by, u.display_name AS creator_name, u.email AS creator_email,
        s.audience, s.sections, s.frequency, s.weekday, s.month_day, s.note,
        to_char(s.last_sent_on, 'YYYY-MM-DD') AS last_sent_on, s.last_result, s.paused_at, s.created_at
      FROM report_schedules s JOIN users u ON u.id = s.created_by
      WHERE s.deleted_at IS NULL
        ${where.projectId ? database.sql`AND s.project_id = ${where.projectId}` : database.sql``}
        ${where.id ? database.sql`AND s.id = ${where.id}` : database.sql``}
      ORDER BY s.created_at
    `;
    if (rows.length === 0) return [];
    const recips = await database.sql<{ schedule_id: string; email: string; unsubscribed_at: string | null }>`
      SELECT schedule_id, email, unsubscribed_at FROM report_recipients
      WHERE schedule_id = ANY(${rows.map((r) => r.id)}::uuid[]) ORDER BY created_at, email
    `;
    const manager = rows.length ? await isProjectManager(userId, rows[0].project_id) : false;
    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      createdBy: r.created_by,
      createdByName: r.creator_name?.trim() || r.creator_email,
      audience: r.audience,
      sections: r.sections,
      frequency: r.frequency,
      weekday: r.weekday,
      monthDay: r.month_day,
      when: scheduleWords(r),
      note: r.note,
      lastSentOn: r.last_sent_on,
      lastResult: r.last_result,
      paused: r.paused_at !== null,
      canManage: r.created_by === userId || manager,
      recipients: recips.filter((x) => x.schedule_id === r.id && !x.unsubscribed_at).map((x) => x.email),
      unsubscribed: recips.filter((x) => x.schedule_id === r.id && x.unsubscribed_at).map((x) => x.email),
    }));
  }

  if (req.method === "GET") {
    const projectId = url.searchParams.get("projectId");
    if (!isId(projectId) || !(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    return json({ schedules: await load({ projectId }) });
  }

  if (!(await canWrite(database, userId))) return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  const body = (await req.json().catch(() => null)) as any;
  if (req.method !== "DELETE" && (!body || typeof body !== "object")) return json({ error: "Send the report settings." }, { status: 400 });

  const recipientsOf = (v: unknown): { ok: string[] } | Response => {
    const r = cleanRecipients(v);
    if ("bad" in r) return json({ error: r.bad ? `${r.bad} does not look like an email address. Check it and try again.` : "Add at least one email address." }, { status: 400 });
    if (r.ok.length === 0) return json({ error: "Add at least one email address." }, { status: 400 });
    if (r.ok.length > MAX_RECIPIENTS) return json({ error: `A report can go to up to ${MAX_RECIPIENTS} people.` }, { status: 400 });
    return r;
  };

  if (req.method === "POST") {
    if (!isId(body.projectId) || !(await hasProjectAccess(userId, body.projectId))) return json({ error: "Not found" }, { status: 404 });
    const unverified = await requireVerifiedEmail(database, userId);
    if (unverified) return unverified;
    if (!isAudience(body.audience)) return json({ error: "Choose who the report is for." }, { status: 400 });
    const sections = cleanSections(body.sections);
    if (!sections || sections.length === 0) return json({ error: "Choose at least one thing to include." }, { status: 400 });
    const recips = recipientsOf(body.recipients);
    if (recips instanceof Response) return recips;
    const note = cleanNote(body.note) ?? null;

    if (url.searchParams.get("action") === "send-now") {
      if (!(await checkRateLimit(database, `report-send-now:${userId}`, SEND_NOW_PER_HOUR, 60))) {
        return json({ error: `You can send up to ${SEND_NOW_PER_HOUR} reports an hour. Try again a little later.` }, { status: 429 });
      }
      const [sender] = await database.sql<Sender>`SELECT id, email, display_name, timezone FROM users WHERE id = ${userId}`;
      const result = await deliverReport(database, sendEmail, {
        projectId: body.projectId, sender, audience: body.audience, sections, note,
        recipients: recips.ok.map((email) => ({ email, token: null })),
      });
      if (result.missing) return json({ error: "Not found" }, { status: 404 });
      if (result.sent === 0) return json({ error: "The report did not send. Try again in a moment." }, { status: 502 });
      return json({ sent: result.sent, total: result.total });
    }

    const t = timing(body);
    if (!t) return json({ error: "Choose how often to send it." }, { status: 400 });
    const [{ n }] = await database.sql<{ n: number }>`SELECT count(*)::int AS n FROM report_schedules WHERE project_id = ${body.projectId} AND deleted_at IS NULL`;
    if (n >= MAX_SCHEDULES_PER_PROJECT) return json({ error: `A project can have up to ${MAX_SCHEDULES_PER_PROJECT} scheduled reports. Delete one to add another.` }, { status: 400 });
    const [row] = await database.sql<{ id: string }>`
      INSERT INTO report_schedules (project_id, created_by, audience, sections, frequency, weekday, month_day, note)
      VALUES (${body.projectId}, ${userId}, ${body.audience}, ${sections}, ${t.frequency}, ${t.weekday}, ${t.month_day}, ${note})
      RETURNING id
    `;
    for (const email of recips.ok) {
      await database.sql`INSERT INTO report_recipients (schedule_id, email, unsubscribe_token) VALUES (${row.id}, ${email}, ${newUnsubscribeToken()})`;
    }
    const [schedule] = await load({ id: row.id });
    return json({ schedule }, { status: 201 });
  }

  // PATCH and DELETE act on one schedule. Deleted ones are found too, for Undo.
  const id = url.searchParams.get("id");
  if (!isId(id)) return json({ error: "Say which report." }, { status: 400 });
  const [found] = await database.sql<Row & { deleted_at: string | null }>`SELECT * FROM report_schedules WHERE id = ${id}`;
  if (!found || !(await hasProjectAccess(userId, found.project_id))) return json({ error: NOT_FOUND }, { status: 404 });
  if (found.created_by !== userId && !(await isProjectManager(userId, found.project_id))) {
    return json({ error: "Only the person who set up this report, or whoever manages the project, can change it." }, { status: 403 });
  }

  if (req.method === "DELETE") {
    await database.sql`UPDATE report_schedules SET deleted_at = COALESCE(deleted_at, now()), updated_at = now() WHERE id = ${id}`;
    return json({ ok: true });
  }

  if (found.deleted_at && body.restore !== true) return json({ error: NOT_FOUND }, { status: 404 });
  if (body.audience !== undefined && !isAudience(body.audience)) return json({ error: "Choose who the report is for." }, { status: 400 });
  const sections = body.sections === undefined ? undefined : cleanSections(body.sections);
  if (sections === null || (sections && sections.length === 0)) return json({ error: "Choose at least one thing to include." }, { status: 400 });
  const t = body.frequency !== undefined || body.weekday !== undefined || body.monthDay !== undefined ? timing(body, found) : undefined;
  if (t === null) return json({ error: "Choose how often to send it." }, { status: 400 });
  let recips: string[] | undefined;
  if (body.recipients !== undefined) {
    const r = recipientsOf(body.recipients);
    if (r instanceof Response) return r;
    recips = r.ok;
  }
  const note = cleanNote(body.note);

  await database.sql`
    UPDATE report_schedules SET
      audience = ${body.audience ?? found.audience},
      sections = ${sections ?? found.sections},
      frequency = ${t ? t.frequency : found.frequency},
      weekday = ${t ? t.weekday : found.weekday},
      month_day = ${t ? t.month_day : found.month_day},
      note = ${note === undefined ? found.note : note},
      paused_at = ${body.paused === true ? database.sql`COALESCE(paused_at, now())` : body.paused === false ? null : database.sql`paused_at`},
      deleted_at = ${body.restore === true ? null : database.sql`deleted_at`},
      updated_at = now()
    WHERE id = ${id}
  `;
  if (recips) {
    // Keep unsubscribed rows (they stay unsubscribed); drop active ones no longer listed; add new ones.
    await database.sql`
      DELETE FROM report_recipients WHERE schedule_id = ${id} AND unsubscribed_at IS NULL AND NOT (email = ANY(${recips}::text[]))
    `;
    for (const email of recips) {
      await database.sql`
        INSERT INTO report_recipients (schedule_id, email, unsubscribe_token) VALUES (${id}, ${email}, ${newUnsubscribeToken()})
        ON CONFLICT (schedule_id, email) DO NOTHING
      `;
    }
  }
  const [schedule] = await load({ id });
  return json({ schedule });
});

export const config: Config = { path: "/api/report-schedules" };
