import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { gatherHealthInputs } from "../lib/healthInputs.ts";
import { withSentry } from "../lib/sentry.ts";

// Read-only. The one call the Weekly sync page needs: a cross-project rollup
// over every project the signed-in user can see (owned or an active member
// of -- the same access rule /api/portfolio and /api/my-calendar use), with
// archived and closed projects out, as in /api/my-calendar. Per project it
// returns the computed health (from the one shared input assembly,
// netlify/lib/healthInputs.ts, so the sync page can never disagree with
// the Dashboard about a project's health), the stated status from v143, the
// last-activity timestamp the projects list already derives, and two counts:
// open LEAF tasks past due (the tasks a person can actually act on -- a
// parent task's own due date is a rollup, not a deadline) and open decision
// requests. Alongside, every open decision request on those projects comes
// back as an "ask": title, context, deadline, who it is waiting on, sorted
// by deadline (soonest first, undated last) then by age.
//
// The accessible-projects WHERE clause is repeated as a subquery in every
// aggregate, the same way portfolio.mts does it: each query is its own
// `database.sql` call, and parameterized interpolation (${userId}) is what
// keeps it safe from injection. Nothing is written and no state lives here.

const ASK_LIMIT = 200;

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, { status: 405 });

  const database = db();

  const [
    projects,
    statedRows,
    openDecisionRows,
    askRows,
  ] = await Promise.all([
    database.sql`
      SELECT p.id, p.name,
        (SELECT max(al.created_at) FROM activity_log al WHERE al.project_id = p.id) AS last_activity_at
      FROM projects p
      WHERE p.archived = false
        AND p.closed_at IS NULL
        AND (p.owner_id = ${userId}
          OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ${userId} AND pm.status = 'active'))
      ORDER BY p.created_at DESC
    `,
    // The stated status (v143), exactly as portfolio.mts derives it: each
    // project's most recent status update that carries a health.
    database.sql`
      SELECT DISTINCT ON (su.project_id) su.project_id, su.health AS stated_health, su.created_at AS stated_at
      FROM status_updates su
      WHERE su.health IS NOT NULL AND su.deleted_at IS NULL
        AND su.project_id IN (
          SELECT p.id FROM projects p
          WHERE p.archived = false AND p.closed_at IS NULL
            AND (p.owner_id = ${userId} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ${userId} AND pm.status = 'active'))
        )
      ORDER BY su.project_id, su.created_at DESC
    `,
    database.sql`
      SELECT dr.project_id, count(*)::int AS open_decisions
      FROM decision_requests dr
      WHERE dr.deleted_at IS NULL
        AND dr.status = 'open'
        AND dr.project_id IN (
          SELECT p.id FROM projects p
          WHERE p.archived = false AND p.closed_at IS NULL
            AND (p.owner_id = ${userId} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ${userId} AND pm.status = 'active'))
        )
      GROUP BY dr.project_id
    `,
    // The asks queue. deadline is a DATE column, so it is formatted with
    // to_char: some drivers hand DATE columns back as Date objects, and the
    // string form of one of those is not a date key (the my-calendar
    // lesson). Recipients are stakeholder names only, alphabetical for a
    // stable display; an empty array when none were recorded.
    database.sql`
      SELECT dr.id, dr.project_id, p.name AS project_name, dr.title, dr.context,
             to_char(dr.deadline, 'YYYY-MM-DD') AS deadline, dr.created_at,
             COALESCE(
               (SELECT json_agg(s.name ORDER BY s.name)
                  FROM decision_request_recipients rr
                  JOIN stakeholders s ON s.id = rr.stakeholder_id
                  WHERE rr.decision_request_id = dr.id),
               '[]'
             ) AS recipients
      FROM decision_requests dr
      JOIN projects p ON p.id = dr.project_id
      WHERE dr.deleted_at IS NULL
        AND dr.status = 'open'
        AND p.archived = false
        AND p.closed_at IS NULL
        AND (p.owner_id = ${userId}
          OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ${userId} AND pm.status = 'active'))
      ORDER BY dr.deadline ASC NULLS LAST, dr.created_at ASC
      LIMIT ${ASK_LIMIT}
    `,
  ]);

  const statedById = new Map((statedRows as any[]).map((r) => [r.project_id, r]));
  const decisionsById = new Map((openDecisionRows as any[]).map((r) => [r.project_id, r.open_decisions]));

  // Health from the one shared input assembly (see the header). The
  // overdue count the sync lines quote is the assembly's LEAF overdue
  // count — the tasks a person can actually act on (a parent task's own
  // due date is a rollup, not a deadline), counted against the same
  // owner-zone day as the verdict itself.
  const gathered = await gatherHealthInputs(database, (projects as any[]).map((p) => p.id));

  const projectSummaries = (projects as any[]).map((p) => {
    const g = gathered.get(p.id)!;
    return {
      id: p.id,
      name: p.name,
      health: g.health,
      healthScore: g.score,
      healthReasons: g.reasons,
      statedHealth: statedById.get(p.id)?.stated_health ?? null,
      statedAt: statedById.get(p.id)?.stated_at ?? null,
      lastActivityAt: p.last_activity_at ?? null,
      overdueTasks: g.counts.leafOverdueTasks,
      openDecisions: decisionsById.get(p.id) ?? 0,
    };
  });

  const asks = (askRows as any[]).map((d) => ({
    id: d.id,
    projectId: d.project_id,
    projectName: d.project_name,
    title: d.title,
    context: d.context ?? null,
    deadline: d.deadline as string | null,
    createdAt: d.created_at,
    recipients: (d.recipients as string[] | null) ?? [],
  }));

  return json({ projects: projectSummaries, asks });
});

export const config: Config = { path: "/api/weekly-sync" };
