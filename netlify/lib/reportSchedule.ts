// Redesign (Reports, mockup R6; draft, migration 20261210120000): emailed
// project reports. The report itself is built by the very same code as the
// Reports page (src/next/boardReport.ts), from what the person who set it up
// can see when it is sent, so the email and the screen never disagree.
import crypto from "node:crypto";
import type { DatabaseConnection } from "@netlify/database";
import { AUDIENCES, SECTIONS, buildReport, reportAsText, type Audience, type BoardReport, type Section } from "../../src/next/boardReport.ts";
import { gatherHealthInputs } from "./healthInputs.ts";
import { loadStageInputs } from "./stageData.ts";
import { stageChecklist } from "./stageChecklist.ts";
import { clockInZone } from "./format.ts";
import { brandedEmailHtml } from "./emailTemplate.ts";
import { getSiteUrl } from "./env.ts";

export const MAX_RECIPIENTS = 10;
export const MAX_SCHEDULES_PER_PROJECT = 10;
export const SEND_HOUR = 8;
export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const isAudience = (v: unknown): v is Audience => typeof v === "string" && AUDIENCES.some((a) => a.key === v);
export const cleanSections = (v: unknown): Section[] | null =>
  Array.isArray(v) && v.every((s) => typeof s === "string" && SECTIONS.some((x) => x.key === s)) ? [...new Set(v as Section[])] : null;

// Deliberately plain: one @, a dot in the domain, no spaces. The mail
// provider is the real judge; this only catches typos before they are saved.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Lower-cased, de-duplicated addresses, or the first one that does not look like an email. */
export function cleanRecipients(v: unknown): { ok: string[] } | { bad: string } {
  if (!Array.isArray(v)) return { bad: "" };
  const out: string[] = [];
  for (const raw of v) {
    const e = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (!EMAIL.test(e) || e.length > 254) return { bad: typeof raw === "string" ? raw.trim() : "" };
    if (!out.includes(e)) out.push(e);
  }
  return { ok: out };
}

export const newUnsubscribeToken = () => crypto.randomBytes(24).toString("hex");

export type Clock = { dayKey: string; hour: number; weekday: number; monthDay: number };

/** The date, hour, weekday and day of month right now in a time zone (UTC if it is unknown). */
export function localClock(now: Date, timeZone: string | null | undefined): Clock {
  return clockInZone(now, timeZone);
}

export type ScheduleTiming = { frequency: "weekly" | "monthly"; weekday: number | null; month_day: number | null; last_sent_on: string | null };

/** Due once it is 8am or later on the right day, and not already sent that day. */
export function isDue(s: ScheduleTiming, clock: Clock): boolean {
  if (clock.hour < SEND_HOUR) return false;
  if (s.last_sent_on && String(s.last_sent_on).slice(0, 10) === clock.dayKey) return false;
  return s.frequency === "weekly" ? s.weekday === clock.weekday : s.month_day === clock.monthDay;
}

/** "Every Friday", "Monthly, on the 1st" */
export function scheduleWords(s: Pick<ScheduleTiming, "frequency" | "weekday" | "month_day">): string {
  if (s.frequency === "weekly") return `Every ${WEEKDAY_NAMES[s.weekday ?? 5]}`;
  const d = s.month_day ?? 1;
  const suffix = d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th";
  return `Monthly, on the ${d}${suffix}`;
}

/**
 * The board report for one project, from the database. The caller must have
 * checked that `userId` can open the project: this only gathers.
 */
export async function buildProjectReport(database: DatabaseConnection, projectId: string, audience: Audience, todayKey: string): Promise<BoardReport | null> {
  const [project] = await database.sql<{ name: string; stage: string; closed_at: string | null }>`
    SELECT name, stage, closed_at FROM projects WHERE id = ${projectId} AND archived = false
  `;
  if (!project) return null;
  const [health, inputs, risks, decisions, tasks] = await Promise.all([
    gatherHealthInputs(database, [projectId]),
    loadStageInputs(database as any, projectId),
    database.sql`SELECT id, title, probability, impact, owner_name, status, created_at FROM risks WHERE project_id = ${projectId} AND deleted_at IS NULL`,
    database.sql`SELECT id, title, to_char(deadline, 'YYYY-MM-DD') AS deadline, status, created_at FROM decision_requests WHERE project_id = ${projectId} AND deleted_at IS NULL`,
    database.sql`SELECT id, status, owner_name, to_char(due_date, 'YYYY-MM-DD') AS due_date FROM tasks WHERE project_id = ${projectId} AND deleted_at IS NULL`,
  ]);
  if (!inputs) return null;
  const h = health.get(projectId)!;
  const checklist = stageChecklist(inputs.stage, inputs.counts, inputs.size);
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ""));
  return buildReport({
    summary: {
      name: project.name, stage: inputs.stage, closed_at: project.closed_at, health: h.health,
      doneTasks: h.counts.doneTasks, totalTasks: h.counts.totalTasks, overdueTasks: h.counts.overdueTasks, bac: h.counts.bac, ac: h.counts.ac,
    } as any,
    stage: { stage: inputs.stage, checklist: { done: checklist.done, total: checklist.total } } as any,
    risks: (risks as any[]).map((r) => ({ ...r, created_at: iso(r.created_at) })),
    decisions: (decisions as any[]).map((d) => ({ ...d, created_at: iso(d.created_at), recipients: [] })),
    tasks: tasks as any[],
    audience,
    todayKey,
  });
}

export function unsubscribeUrl(token: string): string {
  return `${getSiteUrl()}/api/report-unsubscribe?token=${encodeURIComponent(token)}`;
}

/** The email for one recipient: the report as text, who set it up, and how to stop it. */
export function reportEmail(input: { report: BoardReport; sections: Section[]; senderName: string; senderEmail: string; note?: string | null; when?: string; unsubscribeToken?: string | null }) {
  const { report, sections, senderName } = input;
  const body = reportAsText(report, sections);
  const subject = `${report.projectName}: project report, ${report.weekOf.replace(/^Week of /, "week of ")}`;
  const who = `${senderName} (${input.senderEmail}) set up this report in Tasketra${input.when ? ` to arrive ${input.when.toLowerCase()}` : ""}. Reply to this email to reach them.`;
  const stop = input.unsubscribeToken ? `To stop getting this report: ${unsubscribeUrl(input.unsubscribeToken)}` : null;
  const text = [input.note?.trim() || null, body, "", "--", who, stop].filter((l) => l !== null).join("\n");
  const html = brandedEmailHtml({
    headline: report.projectName,
    intro: [...(input.note?.trim() ? [input.note.trim()] : []), ...body.split("\n").slice(1).filter((l) => l.trim() !== "")],
    outro: [who, ...(stop ? [stop] : [])],
  });
  return { subject, text, html };
}

export type Sender = { id: string; email: string; display_name: string | null; timezone: string | null };

/**
 * Builds the report once and emails it to each recipient separately, so each
 * gets their own unsubscribe link. Replies go to the person who set it up.
 * Returns how many went out.
 */
export async function deliverReport(
  database: DatabaseConnection,
  send: (to: string, subject: string, text: string, replyTo?: string, html?: string) => Promise<{ sent: boolean }>,
  input: { scheduledDay?: string; projectId: string; sender: Sender; audience: Audience; sections: Section[]; note?: string | null; when?: string; recipients: { email: string; token: string | null }[] },
): Promise<{ sent: number; total: number; missing?: boolean }> {
  const today = input.scheduledDay ?? localClock(new Date(), input.sender.timezone).dayKey;
  const report = await buildProjectReport(database, input.projectId, input.audience, today);
  if (!report) return { sent: 0, total: input.recipients.length, missing: true };
  const senderName = input.sender.display_name?.trim() || input.sender.email;
  let sent = 0;
  for (const r of input.recipients) {
    const mail = reportEmail({ report, sections: input.sections, senderName, senderEmail: input.sender.email, note: input.note, when: input.when, unsubscribeToken: r.token });
    const result = await send(r.email, mail.subject, mail.text, input.sender.email, mail.html);
    if (result.sent) sent++;
  }
  return { sent, total: input.recipients.length };
}
