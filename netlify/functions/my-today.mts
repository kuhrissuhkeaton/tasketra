import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { withSentry } from "../lib/sentry.ts";
import { getOwnerResolution } from "../lib/flags.ts";
import { getVisibility, projectAccessCondition } from "../lib/ownership.ts";

// Read-only. The one call the Today screen needs: the open tasks across every
// project the signed-in user can see (owned, or an active member of -- the
// same access rule /api/portfolio and /api/projects already use), plus the
// tasks finished in the last two days so the screen can say how many were
// closed today in the viewer's own timezone.
//
// No state lives here and nothing is written. Bucketing (overdue, today,
// this week) happens in the browser, against the viewer's local date, so a
// server in another timezone can't disagree with what the viewer sees.
//
// Parent tasks that have live sub-tasks are left out, matching the leaf rule
// /api/portfolio uses for its counts: the sub-tasks are the real work.
// Capped so a very large account can't return an unbounded list.

const OPEN_LIMIT = 400;
const DONE_LIMIT = 100;

/** A date column as a YYYY-MM-DD day key, whichever shape the driver
 *  returns it in (string, or a Date at UTC midnight). */
function dateKey(v: unknown): string | null {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, { status: 405 });

  const database = db();
  // R6: the shared access fragment (ownership.ts) — one SQL shape for
  // "projects this user can see", parameterised by the access_mode flag
  // read once for this request. A fresh fragment per embedding.
  const accessMode = await getVisibility(database);
  const cond = () => projectAccessCondition(database, accessMode, userId);

  const wantsBriefing = new URL(req.url).searchParams.get("briefing") === "1";
  const [openTasks, recentlyDone, briefingDecisions] = await Promise.all([
    database.sql`
      SELECT t.id, t.title, t.status, t.owner_name, t.owner_user_id,
             to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
             to_char(t.start_date, 'YYYY-MM-DD') AS start_date,
             t.project_id,
             p.name AS project_name, p.stage AS project_stage,
             t.effort_hours::float8 AS effort_hours
      FROM tasks t
      JOIN projects p ON p.id = t.project_id
      WHERE t.deleted_at IS NULL
        AND t.status != 'done'
        AND p.archived = false
        AND ${cond()}
        AND t.id NOT IN (SELECT DISTINCT parent_task_id FROM tasks WHERE parent_task_id IS NOT NULL AND deleted_at IS NULL)
      ORDER BY t.due_date NULLS LAST, t.created_at
      LIMIT ${OPEN_LIMIT}
    `,
    database.sql`
      SELECT t.id, t.updated_at
      FROM tasks t
      JOIN projects p ON p.id = t.project_id
      WHERE t.deleted_at IS NULL
        AND t.status = 'done'
        AND t.updated_at >= now() - interval '2 days'
        AND p.archived = false
        AND ${cond()}
      ORDER BY t.updated_at DESC
      LIMIT ${DONE_LIMIT}
    `,
    wantsBriefing ? Promise.resolve(database.sql`
      SELECT d.id, d.title, p.id AS "projectId", p.name AS "projectName",
             to_char(d.deadline, 'YYYY-MM-DD') AS deadline, d.created_at AS "createdAt"
      FROM decision_requests d
      JOIN projects p ON p.id = d.project_id
      JOIN users viewer ON viewer.id = ${userId}
      WHERE d.deleted_at IS NULL AND d.status = 'open'
        AND p.archived = false AND p.closed_at IS NULL AND ${cond()}
        AND (
          EXISTS (
            SELECT 1 FROM stakeholders s
            WHERE s.project_id = p.id AND s.deleted_at IS NULL
              AND lower(trim(s.email)) = lower(trim(viewer.email))
              AND (
                s.id = d.owner_stakeholder_id OR
                EXISTS (SELECT 1 FROM decision_request_recipients rr WHERE rr.decision_request_id = d.id AND rr.stakeholder_id = s.id)
              )
          )
          OR (p.owner_id = ${userId} AND EXISTS (
            SELECT 1 FROM decision_records r
            WHERE r.decision_request_id = d.id AND r.deleted_at IS NULL AND r.confirmed_at IS NULL
          ))
        )
      ORDER BY d.deadline NULLS LAST, d.created_at, d.id
      LIMIT 30
    `).catch(() => null) : Promise.resolve(undefined),
  ]);

  return json({
    tasks: (openTasks as any[]).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      owner_name: t.owner_name,
      // R6 (§2.8): the member reference rides along so the client can
      // resolve "mine" exactly under member_first.
      owner_user_id: t.owner_user_id ?? null,
      // TA1 (closed in v185): the date columns can arrive as JS Date
      // objects, and String(date).slice(0, 10) on one of those yields
      // "Fri Dec 04" -- not a day key -- so every dated task silently
      // bucketed as "Later or no date" and its date input rendered
      // empty, while Workload (which formats with to_char in SQL) saw
      // the real dates. The query above now formats with to_char like
      // Workload; this mapping stays defensive in the baseline.ts
      // pattern in case a driver hands back a Date anyway.
      due_date: dateKey(t.due_date),
      // R4 (plan §3.4 S1): payload parity — wherever due_date goes,
      // start_date goes too, so Today can honour the start-date contract.
      start_date: dateKey(t.start_date),
      project_id: t.project_id,
      project_name: t.project_name,
      project_stage: t.project_stage,
      // Hours of work, when someone estimated it (redesign-04). My work
      // spreads it across the week the same way Workload does.
      effort_hours: t.effort_hours === null || t.effort_hours === undefined ? null : Number(t.effort_hours),
    })),
    ...(wantsBriefing ? { briefingDecisions } : {}),
    recentlyDone: (recentlyDone as any[]).map((t) => ({ id: t.id, updated_at: t.updated_at })),
    truncated: (openTasks as any[]).length >= OPEN_LIMIT,
    // R6 (§2.8): which owner resolution the client applies to this payload.
    owner_resolution: await getOwnerResolution(database),
  });
});

export const config: Config = { path: "/api/my-today" };
