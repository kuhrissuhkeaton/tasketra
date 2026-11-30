// The ONE assembly of status-engine inputs (Step 1 plan §2.3 C2).
//
// Before R3, three endpoints (portfolio, weekly-sync, workload) each
// hand-built the identical input object for projectHealth() — three
// copies kept in sync by comments ("Health inputs identical to
// portfolio.mts, so the verdict matches"), which is a drift risk
// comments cannot hold. Every consumer now calls this helper with the
// project ids it has already access-checked, and reads back the verdict,
// the score, the reason codes, and the raw counts its payload needs.
//
// The day "overdue" is counted against (plan §2.7 / WS3 dependency): the
// PROJECT OWNER's stored-zone day key — a task due yesterday where the
// owner lives is overdue even when the database server's UTC day has
// not rolled over yet, and vice versa. Owners with no stored zone (the
// column is usually NULL until R4's timezone lifecycle fills it) fall
// back to the UTC day — exactly the pre-R3 behaviour, so nothing
// regresses for them; the fallback is named here, never silent. A
// stored zone Postgres does not recognize also falls back to UTC
// (guarded via pg_timezone_names) rather than failing the query.
// R4: the leaf-due count in the same query now uses the same owner-zone
// day (it was the query's last bare current-date — the database's UTC
// day — so EVM "due" and the engine's "overdue" could disagree by a day
// for a zoned owner), and R4's timezone lifecycle fills the column the
// fallback waits on.
import type { DatabaseConnection } from "@netlify/database";
import { computeEvmMetrics } from "./evm.ts";
import { projectHealth, type ProjectHealthInput, type ProjectHealthResult } from "./portfolioHealth.ts";

export type GatheredHealth = ProjectHealthResult & {
  /** The exact closed-list inputs the verdict was computed from. */
  input: ProjectHealthInput;
  /** The raw counts payloads display alongside the verdict. */
  counts: {
    overdueTasks: number;
    /** Open LEAF tasks past due (the weekly-sync lines quote this one). */
    leafOverdueTasks: number;
    openRisks: number;
    highRisks: number;
    openIssues: number;
    highIssues: number;
    cpi: number | null;
    spi: number | null;
    bac: number | null;
    ac: number;
    totalTasks: number;
    doneTasks: number;
    leafTotalTasks: number;
    leafDoneTasks: number;
  };
};

const EMPTY: GatheredHealth = {
  health: "on_track",
  score: 0,
  reasons: [],
  input: { overdueTasks: 0, highRisks: 0, highIssues: 0, cpi: null, spi: null, offTrackObjectives: 0, atRiskObjectives: 0 },
  counts: {
    overdueTasks: 0, leafOverdueTasks: 0, openRisks: 0, highRisks: 0,
    openIssues: 0, highIssues: 0, cpi: null, spi: null, bac: null, ac: 0,
    totalTasks: 0, doneTasks: 0, leafTotalTasks: 0, leafDoneTasks: 0,
  },
};

/**
 * Verdicts for the given projects. Ids the caller has not access-checked
 * must never be passed — this helper deliberately knows nothing about
 * access rules; each endpoint keeps its own accessible-projects clause
 * for its project list and passes exactly those ids.
 */
export async function gatherHealthInputs(
  database: DatabaseConnection,
  projectIds: string[],
): Promise<Map<string, GatheredHealth>> {
  const out = new Map<string, GatheredHealth>();
  if (projectIds.length === 0) return out;
  for (const id of projectIds) out.set(id, EMPTY);

  const [taskRows, budgetRows, riskRows, issueRows, objectiveRows] = await Promise.all([
    // The overdue day is the project owner's stored-zone day (see the
    // header): `(now() AT TIME ZONE zone)::date` is that zone's today.
    database.sql`
      SELECT t.project_id,
        count(*)::int AS total_tasks,
        count(*) FILTER (WHERE t.status = 'done')::int AS done_tasks,
        count(*) FILTER (
          WHERE t.status != 'done' AND t.due_date IS NOT NULL
            AND t.due_date < (now() AT TIME ZONE (
              CASE WHEN u.timezone IN (SELECT name FROM pg_timezone_names) THEN u.timezone ELSE 'UTC' END
            ))::date
        )::int AS overdue_tasks,
        count(*) FILTER (
          WHERE t.status != 'done' AND t.due_date IS NOT NULL
            AND t.due_date < (now() AT TIME ZONE (
              CASE WHEN u.timezone IN (SELECT name FROM pg_timezone_names) THEN u.timezone ELSE 'UTC' END
            ))::date
            AND t.id NOT IN (SELECT DISTINCT parent_task_id FROM tasks WHERE parent_task_id IS NOT NULL AND deleted_at IS NULL)
        )::int AS leaf_overdue_tasks,
        count(*) FILTER (
          WHERE t.due_date IS NOT NULL AND t.due_date <= (now() AT TIME ZONE (
              CASE WHEN u.timezone IN (SELECT name FROM pg_timezone_names) THEN u.timezone ELSE 'UTC' END
            ))::date
            AND t.id NOT IN (SELECT DISTINCT parent_task_id FROM tasks WHERE parent_task_id IS NOT NULL AND deleted_at IS NULL)
        )::int AS leaf_due_tasks,
        count(*) FILTER (
          WHERE t.id NOT IN (SELECT DISTINCT parent_task_id FROM tasks WHERE parent_task_id IS NOT NULL AND deleted_at IS NULL)
        )::int AS leaf_total_tasks,
        count(*) FILTER (
          WHERE t.status = 'done'
            AND t.id NOT IN (SELECT DISTINCT parent_task_id FROM tasks WHERE parent_task_id IS NOT NULL AND deleted_at IS NULL)
        )::int AS leaf_done_tasks
      FROM tasks t
      JOIN projects p ON p.id = t.project_id
      JOIN users u ON u.id = p.owner_id
      WHERE t.deleted_at IS NULL
        AND t.project_id = ANY(${projectIds}::uuid[])
      GROUP BY t.project_id
    `,
    database.sql`
      SELECT p.id AS project_id, p.budget_at_completion,
        COALESCE((SELECT sum(ce.amount) FROM cost_entries ce WHERE ce.project_id = p.id AND ce.deleted_at IS NULL), 0) AS ac
      FROM projects p
      WHERE p.id = ANY(${projectIds}::uuid[])
    `,
    database.sql`
      SELECT r.project_id,
        count(*) FILTER (WHERE r.status = 'open')::int AS open_count,
        count(*) FILTER (WHERE r.status != 'resolved' AND (CASE WHEN r.probability_score IS NOT NULL AND r.impact_score IS NOT NULL THEN r.probability_score * r.impact_score >= 12 OR r.impact_score = 5 ELSE r.probability = 'high' AND r.impact = 'high' END))::int AS high_count
      FROM risks r
      WHERE r.deleted_at IS NULL
        AND r.project_id = ANY(${projectIds}::uuid[])
      GROUP BY r.project_id
    `,
    database.sql`
      SELECT i.project_id,
        count(*) FILTER (WHERE i.status != 'resolved')::int AS open_count,
        count(*) FILTER (WHERE i.status != 'resolved' AND i.severity IN ('high', 'critical'))::int AS high_count
      FROM issues i
      WHERE i.deleted_at IS NULL
        AND i.project_id = ANY(${projectIds}::uuid[])
      GROUP BY i.project_id
    `,
    database.sql`
      SELECT o.project_id,
        count(*) FILTER (WHERE o.status = 'off_track')::int AS off_track_count,
        count(*) FILTER (WHERE o.status = 'at_risk')::int AS at_risk_count
      FROM objectives o
      WHERE o.deleted_at IS NULL
        AND o.project_id = ANY(${projectIds}::uuid[])
      GROUP BY o.project_id
    `,
  ]);

  const taskById = new Map((taskRows as any[]).map((r) => [r.project_id, r]));
  const budgetById = new Map((budgetRows as any[]).map((r) => [r.project_id, r]));
  const riskById = new Map((riskRows as any[]).map((r) => [r.project_id, r]));
  const issueById = new Map((issueRows as any[]).map((r) => [r.project_id, r]));
  const objectiveById = new Map((objectiveRows as any[]).map((r) => [r.project_id, r]));

  for (const id of projectIds) {
    const taskRow = taskById.get(id);
    const budgetRow = budgetById.get(id);
    const riskRow = riskById.get(id) || { open_count: 0, high_count: 0 };
    const issueRow = issueById.get(id) || { open_count: 0, high_count: 0 };
    const objectiveRow = objectiveById.get(id) || { off_track_count: 0, at_risk_count: 0 };

    const bac = budgetRow?.budget_at_completion !== null && budgetRow?.budget_at_completion !== undefined
      ? Number(budgetRow.budget_at_completion)
      : null;
    const ac = budgetRow ? Number(budgetRow.ac) : 0;
    const evm = computeEvmMetrics({
      bac, ac,
      totalTasks: Number(taskRow?.leaf_total_tasks) || 0,
      doneTasks: Number(taskRow?.leaf_done_tasks) || 0,
      dueTasks: Number(taskRow?.leaf_due_tasks) || 0,
    });

    const input: ProjectHealthInput = {
      overdueTasks: Number(taskRow?.overdue_tasks) || 0,
      highRisks: riskRow.high_count,
      highIssues: issueRow.high_count,
      cpi: evm.cpi,
      spi: evm.spi,
      offTrackObjectives: objectiveRow.off_track_count,
      atRiskObjectives: objectiveRow.at_risk_count,
    };

    out.set(id, {
      ...projectHealth(input),
      input,
      counts: {
        overdueTasks: input.overdueTasks,
        leafOverdueTasks: Number(taskRow?.leaf_overdue_tasks) || 0,
        openRisks: riskRow.open_count,
        highRisks: riskRow.high_count,
        openIssues: issueRow.open_count,
        highIssues: issueRow.high_count,
        cpi: evm.cpi,
        spi: evm.spi,
        bac,
        ac,
        totalTasks: Number(taskRow?.total_tasks) || 0,
        doneTasks: Number(taskRow?.done_tasks) || 0,
        leafTotalTasks: Number(taskRow?.leaf_total_tasks) || 0,
        leafDoneTasks: Number(taskRow?.leaf_done_tasks) || 0,
      },
    });
  }

  return out;
}
