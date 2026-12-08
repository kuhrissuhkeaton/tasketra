import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { gatherHealthInputs } from "../lib/healthInputs.ts";
import { computeEvmMetrics } from "../lib/evm.ts";
import { withSentry } from "../lib/sentry.ts";
import { getOwnerResolution } from "../lib/flags.ts";
import { getVisibility, projectAccessCondition } from "../lib/ownership.ts";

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
// v215 (audience reports): each project also carries the sponsor figures
// (budget/spent/CPI/SPI/forecast from the same EVM inputs the weekly
// report uses, high-risk titles, pending scope changes), and the payload
// gains the portfolio's milestones ahead and the overdue leaf tasks with
// resolved owners. Still read-only; every addition is a plain select
// over the same accessible-projects rule.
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
  // R6: the shared access fragment (ownership.ts) — one SQL shape for
  // "projects this user can see", parameterised by the access_mode flag
  // read once for this request. A fresh fragment per embedding.
  const accessMode = await getVisibility(database);
  const cond = () => projectAccessCondition(database, accessMode, userId);
  // v215: the audience reports need the task owner's resolved name for the
  // overdue list — the same flag and order /api/workload uses (R6 §2.8).
  const resolution = await getOwnerResolution(database);
  const ownerExpr = resolution === "member_first"
    ? database.sql`COALESCE(NULLIF(btrim(u.display_name), ''), u.email, s.name, NULLIF(btrim(t.owner_name), ''), 'Unassigned')`
    : database.sql`COALESCE(NULLIF(btrim(t.owner_name), ''), s.name, 'Unassigned')`;
  // The owner's-zone today, the same expression healthInputs counts
  // overdue against, so every date claim below shares the verdict's day.
  const zoneToday = database.sql`(now() AT TIME ZONE (CASE WHEN (SELECT timezone FROM users WHERE id = ${userId}) IN (SELECT name FROM pg_timezone_names) THEN (SELECT timezone FROM users WHERE id = ${userId}) ELSE 'UTC' END))::date`;

  const [
    projects,
    statedRows,
    openDecisionRows,
    askRows,
    leafStatRows,
    highRiskRows,
    pendingChangeRows,
    milestoneRows,
    overdueRows,
  ] = await Promise.all([
    database.sql`
      SELECT p.id, p.name,
        (SELECT max(al.created_at) FROM activity_log al WHERE al.project_id = p.id) AS last_activity_at
      FROM projects p
      WHERE p.archived = false
        AND p.closed_at IS NULL
        AND ${cond()}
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
            AND ${cond()}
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
            AND ${cond()}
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
        AND ${cond()}
      ORDER BY dr.deadline ASC NULLS LAST, dr.created_at ASC
      LIMIT ${ASK_LIMIT}
    `,
    // v215: LEAF task stats per project, the same shape /api/weekly-report
    // feeds its EVM (leaf tasks only, due counted against the owner's
    // today), so the sponsor report's budget maths can never disagree
    // with the project's own status report.
    database.sql`
      SELECT t.project_id,
        count(*)::int AS total_tasks,
        count(*) FILTER (WHERE t.status = 'done')::int AS done_tasks,
        count(*) FILTER (WHERE t.due_date IS NOT NULL AND t.due_date <= ${zoneToday})::int AS due_tasks
      FROM tasks t
      WHERE t.deleted_at IS NULL
        AND t.id NOT IN (SELECT DISTINCT parent_task_id FROM tasks WHERE parent_task_id IS NOT NULL AND deleted_at IS NULL)
        AND t.project_id IN (
          SELECT p.id FROM projects p
          WHERE p.archived = false AND p.closed_at IS NULL
            AND ${cond()}
        )
      GROUP BY t.project_id
    `,
    // v215: the high-risk titles per project — the same "high" CASE the
    // health assembly counts with (healthInputs), titles only, so the
    // sponsor card can name the risks its count refers to.
    database.sql`
      SELECT r.project_id, r.title
      FROM risks r
      WHERE r.deleted_at IS NULL
        AND r.status != 'resolved'
        AND (CASE WHEN r.probability_score IS NOT NULL AND r.impact_score IS NOT NULL THEN r.probability_score * r.impact_score >= 12 OR r.impact_score = 5 ELSE r.probability = 'high' AND r.impact = 'high' END)
        AND r.project_id IN (
          SELECT p.id FROM projects p
          WHERE p.archived = false AND p.closed_at IS NULL
            AND ${cond()}
        )
      ORDER BY r.created_at ASC
    `,
    // v215: scope changes still awaiting a decision (status 'proposed').
    database.sql`
      SELECT cr.project_id, cr.title
      FROM change_requests cr
      WHERE cr.deleted_at IS NULL
        AND cr.status = 'proposed'
        AND cr.project_id IN (
          SELECT p.id FROM projects p
          WHERE p.archived = false AND p.closed_at IS NULL
            AND ${cond()}
        )
      ORDER BY cr.created_at ASC
    `,
    // v215: milestones ahead across the portfolio (the workload window
    // rule: type milestone, not done, dated today or later), soonest
    // first. start_date is a DATE column — to_char, as with deadlines.
    database.sql`
      SELECT ri.project_id, p.name AS project_name, ri.title,
             to_char(ri.start_date, 'YYYY-MM-DD') AS date
      FROM roadmap_items ri
      JOIN projects p ON p.id = ri.project_id
      WHERE ri.deleted_at IS NULL
        AND ri.type = 'milestone'
        AND ri.status != 'done'
        AND ri.start_date >= ${zoneToday}
        AND p.archived = false
        AND p.closed_at IS NULL
        AND ${cond()}
      ORDER BY ri.start_date ASC
      LIMIT 5
    `,
    // v215: the overdue LEAF tasks themselves (the team report's depth):
    // title, resolved owner, due date, project — most overdue first.
    database.sql`
      SELECT t.project_id, p.name AS project_name, t.title,
             to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
             ${ownerExpr} AS owner
      FROM tasks t
      JOIN projects p ON p.id = t.project_id
      LEFT JOIN users u ON u.id = t.owner_user_id
      LEFT JOIN stakeholders s ON s.id = t.stakeholder_id
      WHERE t.deleted_at IS NULL
        AND t.status != 'done'
        AND t.due_date IS NOT NULL
        AND t.due_date < ${zoneToday}
        AND t.id NOT IN (SELECT DISTINCT parent_task_id FROM tasks WHERE parent_task_id IS NOT NULL AND deleted_at IS NULL)
        AND p.archived = false
        AND p.closed_at IS NULL
        AND ${cond()}
      ORDER BY t.due_date ASC
      LIMIT 50
    `,
  ]);

  const statedById = new Map((statedRows as any[]).map((r) => [r.project_id, r]));
  const decisionsById = new Map((openDecisionRows as any[]).map((r) => [r.project_id, r.open_decisions]));
  const leafStatsById = new Map((leafStatRows as any[]).map((r) => [r.project_id, r]));
  const topRisksById = new Map<string, string[]>();
  for (const r of highRiskRows as any[]) {
    const list = topRisksById.get(r.project_id) ?? [];
    if (list.length < 3) list.push(r.title);
    topRisksById.set(r.project_id, list);
  }
  const pendingChangesById = new Map<string, string[]>();
  for (const r of pendingChangeRows as any[]) {
    const list = pendingChangesById.get(r.project_id) ?? [];
    list.push(r.title);
    pendingChangesById.set(r.project_id, list);
  }

  // Health from the one shared input assembly (see the header). The
  // overdue count the sync lines quote is the assembly's LEAF overdue
  // count — the tasks a person can actually act on (a parent task's own
  // due date is a rollup, not a deadline), counted against the same
  // owner-zone day as the verdict itself.
  const gathered = await gatherHealthInputs(database, (projects as any[]).map((p) => p.id));

  const projectSummaries = (projects as any[]).map((p) => {
    const g = gathered.get(p.id)!;
    // v215: the sponsor report's budget block, from the same inputs the
    // health assembly already gathered (bac from projects, ac from cost
    // entries) plus the leaf stats above — the one EVM the weekly report
    // uses, so the two reports agree figure for figure.
    const leaf = leafStatsById.get(p.id);
    const evm = g.counts.bac !== null
      ? computeEvmMetrics({
          bac: g.counts.bac,
          ac: g.counts.ac,
          totalTasks: leaf?.total_tasks ?? 0,
          doneTasks: leaf?.done_tasks ?? 0,
          dueTasks: leaf?.due_tasks ?? 0,
        })
      : null;
    const pending = pendingChangesById.get(p.id) ?? [];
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
      bac: g.counts.bac,
      spent: g.counts.ac,
      cpi: evm?.cpi ?? null,
      spi: evm?.spi ?? null,
      forecast: evm?.eac ?? null,
      percentComplete: evm?.evPercent ?? null,
      tasksDone: leaf?.done_tasks ?? 0,
      tasksTotal: leaf?.total_tasks ?? 0,
      highRisks: g.counts.highRisks,
      openRisks: g.counts.openRisks,
      topRisks: topRisksById.get(p.id) ?? [],
      pendingChanges: pending.length,
      pendingChangeTitles: pending.slice(0, 3),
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

  const milestones = (milestoneRows as any[]).map((r) => ({
    projectId: r.project_id,
    projectName: r.project_name,
    title: r.title,
    date: r.date as string,
  }));

  const overdueTasks = (overdueRows as any[]).map((r) => ({
    projectId: r.project_id,
    projectName: r.project_name,
    title: r.title,
    owner: r.owner as string,
    dueDate: r.due_date as string,
  }));

  return json({ projects: projectSummaries, asks, milestones, overdueTasks });
});

export const config: Config = { path: "/api/weekly-sync" };
