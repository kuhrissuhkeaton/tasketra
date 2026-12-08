import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { withSentry } from "../lib/sentry.ts";

// Redesign (Workload): days off and holidays, as the signed-in account
// records them. Read back by GET /api/workload (its `timeOff` list, for
// the four-week window). Each account keeps its own list, like weekly
// capacity, so nothing here is visible to anyone else.
//
//   GET    ?from=YYYY-MM-DD   read-only: this account's entries that end on
//          or after `from` (My work uses it to leave your days off out of
//          its hours). Allowed while paused: reading never changes anything.
//   POST   { personName | null, startDate, endDate, note? }   add days off
//          (personName null = everyone: a holiday)
//   DELETE ?id=   remove an entry (the screen's Undo adds it back)

const MAX_NAME = 200;
const MAX_NOTE = 200;
const MAX_ROWS = 500;
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

function shape(r: any) {
  return { id: r.id as string, person: (r.person_name ?? null) as string | null, startDate: r.start_date as string, endDate: r.end_date as string, note: (r.note ?? null) as string | null };
}

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "DELETE") return json({ error: "Method not allowed" }, { status: 405 });
  const database = db();

  if (req.method === "GET") {
    const from = new URL(req.url).searchParams.get("from");
    if (!isDay(from)) return json({ error: "Say which day to start from (YYYY-MM-DD)." }, { status: 400 });
    const rows = await database.sql`
      SELECT id, person_name, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, note
      FROM time_off
      WHERE account_user_id = ${userId} AND end_date >= ${from}::date
      ORDER BY start_date, created_at
      LIMIT ${MAX_ROWS}
    `;
    return json({ timeOff: (rows as any[]).map(shape) });
  }

  if (!(await canWrite(database, userId))) {
    return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    if (!body) return json({ error: "Send the days off." }, { status: 400 });
    const personName = body.personName === null || body.personName === undefined ? null : String(body.personName).trim();
    if (personName !== null && (!personName || personName.length > MAX_NAME)) {
      return json({ error: "Say whose time off it is, or choose everyone for a holiday." }, { status: 400 });
    }
    if (!isDay(body.startDate) || !isDay(body.endDate)) {
      return json({ error: "Give the first and last day off as dates (YYYY-MM-DD)." }, { status: 400 });
    }
    if (body.endDate < body.startDate) return json({ error: "The last day off cannot be before the first." }, { status: 400 });
    const days = (Date.parse(`${body.endDate}T00:00:00Z`) - Date.parse(`${body.startDate}T00:00:00Z`)) / 86400000;
    if (days > 366) return json({ error: "Time off can be up to a year at a time." }, { status: 400 });
    const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, MAX_NOTE) : null;

    const [row] = await database.sql`
      INSERT INTO time_off (account_user_id, person_name, start_date, end_date, note)
      VALUES (${userId}, ${personName}, ${body.startDate}, ${body.endDate}, ${note})
      RETURNING id, person_name, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, note
    `;
    return json({ timeOff: shape(row) }, { status: 201 });
  }

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return json({ error: "id required" }, { status: 400 });
  const [gone] = await database.sql`DELETE FROM time_off WHERE id = ${id} AND account_user_id = ${userId} RETURNING id`;
  if (!gone) return json({ error: "Not found" }, { status: 404 });
  return json({ ok: true });
});

export const config: Config = { path: "/api/time-off" };
