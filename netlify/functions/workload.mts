import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { gatherHealthInputs } from "../lib/healthInputs.ts";
import { getOwnerResolution } from "../lib/flags.ts";
import { withSentry } from "../lib/sentry.ts";
import { getAccessMode } from "../lib/flags.ts";
import { projectAccessCondition } from "../lib/ownership.ts";

// Read-only. The one call the Workload page needs: every open leaf task on
// every project the signed-in user can see (owned or an active member of --
// the same access rule /api/portfolio, /api/my-calendar and /api/weekly-sync
// use), with archived and closed projects out, plus the roadmap milestones
// that fall inside the grid's four-week window. Bucketing happens in the
// browser (src/lib/workloadGrid.ts) against the viewer's local "today",
// like /api/my-today, so the server never re-derives a day from a timestamp.
//
// Two deliberate choices, both pinned by the v147 spec:
// - A task's "owner" is resolved by the shared order (R6 §2.8): under
//   the legacy resolution, the free-text owner_name the task carries
//   (trimmed), falling back to the linked stakeholder's name, falling
//   back to "Unassigned" (the v147 spec). Under member_first, a real
//   member reference (owner_user_id) resolves first. Tasketra invented
//   no assignee the data didn't have; R6's picker is what creates the
//   member references the new order reads.
// - The milestone window is anchored server-side: windowStart is the Sunday
//   of the current week in UTC, and the window runs 28 days (through the
//   Saturday of the fourth week). The client anchors its week columns on
//   the returned windowStart so the two can never disagree about which
//   week a milestone belongs to; only the overdue line is drawn against
//   the viewer's own local today, as on every other screen. Timezones far
//   from UTC can see the columns shifted by a day against their local
//   week -- accepted for now, the counts themselves stay honest.
//
// Each project's computed health rides along on its tasks (the page flags
// owners whose work sits on at-risk projects): verdicts come from the
// one shared input assembly (netlify/lib/healthInputs.ts), so the
// verdict matches the Dashboard's by construction. Dates are formatted with to_char in SQL: some drivers hand
// DATE columns back as Date objects, and the string form of one of those
// is not a date key (the my-calendar lesson). Nothing is written and no
// state lives here. Capped so a large account can't return an unbounded
// list.

const TASK_LIMIT = 2000;
const WINDOW_DAYS = 28;

function dateKeyOf(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The Sunday of the current week in UTC, and the Saturday four weeks on. */
function currentWindow(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + WINDOW_DAYS - 1);
  return {
    start: dateKeyOf(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
    end: dateKeyOf(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()),
  };
}

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, { status: 405 });

  const database = db();
  // R6: the shared access fragment (ownership.ts) — one SQL shape for
  // "projects this user can see", parameterised by the access_mode flag
  // read once for this request. A fresh fragment per embedding.
  const accessMode = await getAccessMode(database);
  const cond = () => projectAccessCondition(database, accessMode, userId);
  const { start: windowStart, end: windowEnd } = currentWindow();

  // R6 (§2.8): the owner resolution order, behind owner_resolution.
  // Legacy keeps today's exact order (typed text → stakeholder →
  // Unassigned). member_first resolves the member reference first —
  // display name from the user row — then the stakeholder, then the
  // typed text, then Unassigned (plan §1.6 step 6).
  const resolution = await getOwnerResolution(database);
  const ownerExpr = resolution === "member_first"
    ? database.sql`COALESCE(NULLIF(btrim(u.display_name), ''), u.email, s.name, NULLIF(btrim(t.owner_name), ''), 'Unassigned')`
    : database.sql`COALESCE(NULLIF(btrim(t.owner_name), ''), s.name, 'Unassigned')`;

  const [
    projects,
    taskRows,
    milestoneRows,
  ] = await Promise.all([
    database.sql`
      SELECT p.id, p.name
      FROM projects p
      WHERE p.archived = false
        AND p.closed_at IS NULL
        AND ${cond()}
    `,
    // The grid's raw material: open leaf tasks only (a parent task's due
    // date is a rollup, not a deadline -- the my-calendar leaf rule). The
    // owner fallback is resolved in SQL so the client never has to know
    // the order: ownerExpr above carries it (legacy: trimmed owner_name,
    // then the stakeholder's name, then the literal "Unassigned";
    // member_first puts the member reference first, §2.8).
    database.sql`
      SELECT t.id, t.title, ${ownerExpr} AS owner,
             to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
             to_char(t.start_date, 'YYYY-MM-DD') AS start_date,
             t.project_id, p.name AS project_name,
             t.effort_hours::float8 AS effort_hours
      FROM tasks t
      JOIN projects p ON p.id = t.project_id
      LEFT JOIN stakeholders s ON s.id = t.stakeholder_id
      LEFT JOIN users u ON u.id = t.owner_user_id
      WHERE t.deleted_at IS NULL
        AND t.status != 'done'
        AND p.archived = false
        AND p.closed_at IS NULL
        AND ${cond()}
        AND t.id NOT IN (SELECT DISTINCT parent_task_id FROM tasks WHERE parent_task_id IS NOT NULL AND deleted_at IS NULL)
      ORDER BY owner, t.due_date NULLS LAST, t.title
      LIMIT ${TASK_LIMIT}
    `,
    // Milestones inside the window only: type 'milestone' alone (releases
    // and events are not milestones, whatever the calendar shows), not
    // done, not deleted.
    database.sql`
      SELECT to_char(ri.start_date, 'YYYY-MM-DD') AS date, ri.title,
             ri.project_id, p.name AS project_name
      FROM roadmap_items ri
      JOIN projects p ON p.id = ri.project_id
      WHERE ri.deleted_at IS NULL
        AND ri.type = 'milestone'
        AND ri.status != 'done'
        AND ri.start_date >= ${windowStart}::date
        AND ri.start_date <= ${windowEnd}::date
        AND p.archived = false
        AND p.closed_at IS NULL
        AND ${cond()}
      ORDER BY ri.start_date, ri.title
    `,
  ]);

  // Health per project, from the one shared input assembly
  // (netlify/lib/healthInputs.ts), so the verdict matches the
  // Dashboard's for the same project by construction.
  const gathered = await gatherHealthInputs(database, (projects as any[]).map((p) => p.id));
  const healthById = new Map<string, string>();
  for (const p of projects as any[]) {
    healthById.set(p.id, gathered.get(p.id)?.health ?? "on_track");
  }

  const tasks = (taskRows as any[]).map((t) => ({
    // Redesign (additive): which task, and when it starts, so the new
    // Workload can spread a task's hours across the days it is open and
    // point at a task to move.
    id: t.id as string,
    title: t.title as string,
    startDate: t.start_date as string | null,
    owner: t.owner as string,
    dueDate: t.due_date as string | null,
    projectId: t.project_id,
    projectName: t.project_name,
    projectHealth: healthById.get(t.project_id) ?? "on_track",
    // Redesign (additive): hours estimated for the task, null when nobody
    // has estimated it -- never read as zero.
    effortHours: t.effort_hours === null || t.effort_hours === undefined ? null : Number(t.effort_hours),
  }));

  const milestones = (milestoneRows as any[]).map((r) => ({
    date: r.date as string,
    title: r.title,
    // v209: the Workload strip links each milestone to its project's
    // Roadmap tab, so the project id rides along (additive field).
    projectId: r.project_id,
    projectName: r.project_name,
  }));

  // Redesign (additive): the weekly hours this account has set for each
  // person (netlify/functions/workload-capacity.mts writes them). Each
  // account keeps its own list; a person missing here has no capacity set.
  const capacityRows = await database.sql`
    SELECT person_name, hours_per_week::float8 AS hours_per_week
    FROM workload_capacity WHERE account_user_id = ${userId}
    ORDER BY lower(person_name)
  `;
  const capacity = (capacityRows as any[]).map((r) => ({ person: r.person_name as string, hoursPerWeek: Number(r.hours_per_week) }));

  // Redesign (additive): days off and holidays this account recorded that
  // touch the four-week window (netlify/functions/time-off.mts writes them).
  // person null = everyone (a holiday).
  const timeOffRows = await database.sql`
    SELECT id, person_name, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, note
    FROM time_off
    WHERE account_user_id = ${userId} AND end_date >= ${windowStart}::date AND start_date <= ${windowEnd}::date
    ORDER BY start_date, person_name NULLS FIRST
  `;
  const timeOff = (timeOffRows as any[]).map((r) => ({
    id: r.id as string, person: (r.person_name ?? null) as string | null,
    startDate: r.start_date as string, endDate: r.end_date as string, note: (r.note ?? null) as string | null,
  }));

  return json({ tasks, milestones, windowStart, capacity, timeOff });
});

export const config: Config = { path: "/api/workload" };
