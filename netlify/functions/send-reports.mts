import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { sendEmail } from "../lib/notify.ts";
import { withSentry } from "../lib/sentry.ts";
import { canWrite } from "../lib/billing.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { deliverReport, isAudience, isDue, localClock, scheduleWords, type Sender } from "../lib/reportSchedule.ts";
import type { Section } from "../../src/next/boardReport.ts";

// Redesign (Reports, mockup R6; draft, migration 20261210120000): sends the
// scheduled project reports that are due. Runs once an hour; a report is due
// from 8am in its creator's time zone on its day, so whichever hourly run
// comes first after 8am sends it, and last_sent_on (claimed before sending)
// means it can never go twice in one day, even if two runs overlap.
//
// Before sending it checks, every time:
//   - the creator can still open the project (if not, the report is paused
//     and says why, rather than leaking a project they have left);
//   - the creator's account can still make changes (a paused or cancelled
//     account's reports wait, and start again once it is active).
// Each recipient gets their own email with their own unsubscribe link.

const MAX_PER_RUN = 200;

export async function runDueReports(now = new Date(), send = sendEmail) {
  const database = db();
  const rows = await database.sql<any>`
    SELECT s.id, s.project_id, s.audience, s.sections, s.frequency, s.weekday, s.month_day, s.note,
      to_char(s.last_sent_on, 'YYYY-MM-DD') AS last_sent_on,
      u.id AS user_id, u.email, u.display_name, u.timezone
    FROM report_schedules s JOIN users u ON u.id = s.created_by
    WHERE s.deleted_at IS NULL AND s.paused_at IS NULL
    ORDER BY s.last_sent_on NULLS FIRST, s.created_at
  `;
  let sent = 0;
  let checked = 0;
  for (const s of rows) {
    if (checked >= MAX_PER_RUN) break;
    const clock = localClock(now, s.timezone);
    if (!isDue(s, clock)) continue;
    checked++;
    if (!(await hasProjectAccess(s.user_id, s.project_id))) {
      await database.sql`UPDATE report_schedules SET paused_at = now(), last_result = 'paused: the person who set it up can no longer open this project', updated_at = now() WHERE id = ${s.id}`;
      continue;
    }
    if (!(await canWrite(database, s.user_id))) {
      await database.sql`UPDATE report_schedules SET last_result = 'waiting: the account that set it up is paused', updated_at = now() WHERE id = ${s.id}`;
      continue;
    }
    // Claim today before sending, so an overlapping run skips it.
    const [claimed] = await database.sql`
      UPDATE report_schedules SET last_sent_on = ${clock.dayKey}, updated_at = now()
      WHERE id = ${s.id} AND (last_sent_on IS NULL OR last_sent_on <> ${clock.dayKey}::date)
      RETURNING id
    `;
    if (!claimed) continue;
    const recipients = await database.sql<{ email: string; unsubscribe_token: string }>`
      SELECT email, unsubscribe_token FROM report_recipients WHERE schedule_id = ${s.id} AND unsubscribed_at IS NULL ORDER BY created_at
    `;
    if (recipients.length === 0) {
      await database.sql`UPDATE report_schedules SET last_result = 'not sent: everyone has unsubscribed' WHERE id = ${s.id}`;
      continue;
    }
    const sender: Sender = { id: s.user_id, email: s.email, display_name: s.display_name, timezone: s.timezone };
    const result = await deliverReport(database, send, {
      scheduledDay: clock.dayKey, projectId: s.project_id, sender, audience: isAudience(s.audience) ? s.audience : "sponsor",
      sections: s.sections as Section[], note: s.note, when: scheduleWords(s),
      recipients: recipients.map((r) => ({ email: r.email, token: r.unsubscribe_token })),
    });
    sent += result.sent;
    const words = result.missing ? "not sent: the project is no longer available" : `sent to ${result.sent} of ${result.total}`;
    await database.sql`UPDATE report_schedules SET last_result = ${words} WHERE id = ${s.id}`;
  }
  return { checked, sent };
}

export default withSentry(async () => {
  const result = await runDueReports();
  return new Response(JSON.stringify(result), { headers: { "content-type": "application/json" } });
});

// Hourly. Most runs find nothing due and finish in one small query.
export const config: Config = { schedule: "0 * * * *" };
