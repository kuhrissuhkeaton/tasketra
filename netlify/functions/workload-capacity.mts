import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { withSentry } from "../lib/sentry.ts";

// Redesign (Workload screen): the weekly hours each person can give, as
// the signed-in account sees them. Read back by /api/workload (its
// `capacity` list). Keyed by the person's name as Workload shows it,
// compared without case or outer spaces, because task owners are often
// typed names rather than accounts. Each account keeps its own list, so
// nothing here is visible to, or changes anything for, anyone else.
//
//   PUT { personName, hoursPerWeek }   sets (or replaces) one person's hours
//   PUT { personName, hoursPerWeek: null }   clears it (back to "not set")

const MAX_NAME = 200;

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  if (req.method !== "PUT") return json({ error: "Method not allowed" }, { status: 405 });

  const database = db();
  if (!(await canWrite(database, userId))) {
    return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  }

  const body = await req.json().catch(() => null) as any;
  const personName = typeof body?.personName === "string" ? body.personName.trim() : "";
  if (!personName || personName.length > MAX_NAME) {
    return json({ error: "Add the person's name." }, { status: 400 });
  }
  if (!body || !("hoursPerWeek" in body)) {
    return json({ error: "hoursPerWeek is required (a number, or null to clear it)." }, { status: 400 });
  }
  const hours = body.hoursPerWeek;

  if (hours === null) {
    await database.sql`
      DELETE FROM workload_capacity
      WHERE account_user_id = ${userId} AND lower(btrim(person_name)) = lower(${personName})
    `;
    return json({ capacity: { person: personName, hoursPerWeek: null } });
  }
  if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0 || hours > 168) {
    return json({ error: "Hours a week must be a number from 0 to 168." }, { status: 400 });
  }

  const [row] = await database.sql`
    INSERT INTO workload_capacity (account_user_id, person_name, hours_per_week)
    VALUES (${userId}, ${personName}, ${hours})
    ON CONFLICT (account_user_id, lower(btrim(person_name)))
    DO UPDATE SET person_name = EXCLUDED.person_name, hours_per_week = EXCLUDED.hours_per_week, updated_at = now()
    RETURNING person_name, hours_per_week::float8 AS hours_per_week
  `;
  return json({ capacity: { person: row.person_name, hoursPerWeek: Number(row.hours_per_week) } });
});

export const config: Config = { path: "/api/workload-capacity" };
