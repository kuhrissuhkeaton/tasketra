import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { round2, computeEvmMetrics } from "../lib/evm.ts";
import { withSentry } from "../lib/sentry.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { projectOwnerTodayKey, fmtDay } from "../lib/format.ts";

// Lightweight Earned Value Management: a project's budget baseline (BAC) plus
// logged actual costs, compared against schedule/scope progress already
// tracked by tasks. PV% and EV% share the same denominator (total tasks) so
// PV and EV are directly comparable dollar figures against BAC.
//
//   PV% = tasks due on/before today ÷ total tasks
//   EV% = tasks marked done ÷ total tasks
//
// Only leaf tasks (no sub-tasks of their own) count toward these totals --
// standard WBS practice loads budget onto work packages, not summary/parent
// tasks, so a parent task finishing doesn't inflate progress on its own.
//   AC  = sum of logged cost entries
//   CV = EV - AC        SV = EV - PV
//   CPI = EV / AC       SPI = EV / PV
//   EAC = BAC / CPI      VAC = BAC - EAC
//   TCPI = (BAC - EV) / (BAC - AC)
//
// The actual metric math lives in lib/evm.ts (computeEvmMetrics), unit
// tested in lib/__tests__/evm.test.ts -- kept here as pure arithmetic so it
// can be tested without a database.

// A spending entry's budget line must be a live line on the same project.
async function validateBudgetLine(database: ReturnType<typeof db>, lineId: string, projectId: string): Promise<string | null> {
  const [line] = await database.sql`SELECT project_id FROM budget_lines WHERE id = ${lineId} AND deleted_at IS NULL`;
  if (!line || line.project_id !== projectId) return "That budget line isn't part of this project.";
  return null;
}

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  const database = db();

  // v219: a paused (read-only) workspace can view and export, never write.
  if (req.method !== "GET" && !(await canWrite(database, userId))) {
    return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  }
  const url = new URL(req.url);

  if (req.method === "GET") {
    const projectId = url.searchParams.get("projectId");
    if (!projectId) return json({ error: "projectId required" }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });

    // R4: the EVM "due" count is measured against the project OWNER's day
    // (their stored timezone), not the database's own UTC day.
    const ownerToday = await projectOwnerTodayKey(database, projectId);

    const [[project], costEntries, [taskStats], lineRows] = await Promise.all([
      database.sql`SELECT budget_at_completion, contingency_reserve, fiscal_year_start_month FROM projects WHERE id = ${projectId}`,
      database.sql`
        SELECT id, description, amount, incurred_date, created_at, budget_line_id FROM cost_entries
        WHERE project_id = ${projectId} AND deleted_at IS NULL ORDER BY incurred_date DESC, created_at DESC
      `,
      database.sql`
        SELECT
          count(*)::int AS total_tasks,
          count(*) FILTER (WHERE status = 'done')::int AS done_tasks,
          count(*) FILTER (WHERE due_date IS NOT NULL AND due_date <= ${ownerToday})::int AS due_tasks
        FROM tasks
        WHERE project_id = ${projectId} AND deleted_at IS NULL
          AND id NOT IN (SELECT DISTINCT parent_task_id FROM tasks WHERE parent_task_id IS NOT NULL AND deleted_at IS NULL)
      `,
      // Redesign (additive): the budget split into categories. `spent` is
      // the live spending entries sorted into each line.
      database.sql`
        SELECT bl.id, bl.category, bl.planned::float8 AS planned, bl.committed::float8 AS committed, bl.sort_order,
          COALESCE((SELECT sum(ce.amount) FROM cost_entries ce WHERE ce.budget_line_id = bl.id AND ce.deleted_at IS NULL), 0)::float8 AS spent
        FROM budget_lines bl
        WHERE bl.project_id = ${projectId} AND bl.deleted_at IS NULL
        ORDER BY bl.sort_order, bl.created_at
      `,
    ]);

    const bac = project?.budget_at_completion !== null && project?.budget_at_completion !== undefined
      ? Number(project.budget_at_completion) : null;
    const contingencyReserve = project?.contingency_reserve !== null && project?.contingency_reserve !== undefined
      ? Number(project.contingency_reserve) : null;
    const ac = round2(costEntries.reduce((sum: number, c: any) => sum + Number(c.amount), 0));
    const totalTasks = taskStats?.total_tasks || 0;
    const doneTasks = taskStats?.done_tasks || 0;
    const dueTasks = taskStats?.due_tasks || 0;

    const metrics = computeEvmMetrics({ bac, ac, totalTasks, doneTasks, dueTasks });

    const budgetLines = (lineRows as any[]).map((l) => ({
      id: l.id as string,
      category: l.category as string,
      planned: Number(l.planned),
      committed: Number(l.committed),
      spent: round2(Number(l.spent)),
      sortOrder: l.sort_order as number,
    }));

    return json({
      budgetAtCompletion: bac,
      contingencyReserve,
      fiscalYearStartMonth: project?.fiscal_year_start_month ?? null,
      budgetLines,
      costEntries,
      taskStats: { totalTasks, doneTasks, dueTasks },
      metrics,
    });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;

    // Correction paths wave 1 (H1): a PATCH carrying a cost entry id edits
    // (or restores) that one entry; a PATCH without one is the budget
    // baseline update below, unchanged. Gated exactly like POST: anyone
    // with project access may correct a logged cost.
    if (body?.id) {
      const id = body.id;
      const [existing] = await database.sql`SELECT * FROM cost_entries WHERE id = ${id}`;
      if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
        return json({ error: "Not found" }, { status: 404 });
      }
      { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

      if (body.restore) {
        await database.sql`UPDATE cost_entries SET deleted_at = NULL WHERE id = ${id}`;
        await logActivity(database, { projectId: existing.project_id, entityType: "cost_entry", entityId: id, entityTitle: existing.description, action: "restored" });
        return json({ ok: true });
      }

      const description = body.description !== undefined ? String(body.description).trim() : undefined;
      if (description !== undefined && !description) {
        return json({ error: "description must not be empty." }, { status: 400 });
      }
      if (body.amount !== undefined && (typeof body.amount !== "number" || body.amount <= 0)) {
        return json({ error: "amount must be a positive number." }, { status: 400 });
      }
      const incurredDate = body.incurredDate !== undefined ? String(body.incurredDate).slice(0, 10) : undefined;
      if (incurredDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(incurredDate)) {
        return json({ error: "incurredDate must be a date (YYYY-MM-DD)." }, { status: 400 });
      }

      // Redesign: budgetLineId is set-or-clear -- a line id sorts the entry
      // into that line (it must be a live line on the same project), null
      // takes it out of any line, and leaving the key out changes nothing.
      const hasLine = "budgetLineId" in body;
      const nextLineId: string | null = hasLine ? (body.budgetLineId || null) : null;
      if (nextLineId) {
        const lineError = await validateBudgetLine(database, nextLineId, existing.project_id);
        if (lineError) return json({ error: lineError }, { status: 400 });
      }

      const [costEntry] = await database.sql`
        UPDATE cost_entries SET
          description = COALESCE(${description ?? null}, description),
          amount = COALESCE(${body.amount ?? null}, amount),
          incurred_date = COALESCE(${incurredDate ?? null}, incurred_date),
          budget_line_id = CASE WHEN ${hasLine} THEN ${nextLineId}::uuid ELSE budget_line_id END
        WHERE id = ${id}
        RETURNING id, description, amount, incurred_date, created_at, budget_line_id
      `;
      const summaryText = diffSummary(existing, {
        description, amount: body.amount, incurred_date: incurredDate,
      }, [
        { key: "description", label: "description" },
        { key: "amount", label: "amount", format: (v: any) => (v === null || v === undefined ? "not set" : `$${Number(v)}`) },
        { key: "incurred_date", label: "incurred", format: (v: any) => (v === null || v === undefined ? "not set" : fmtDay(v)) },
      ]);
      await logActivity(database, { projectId: existing.project_id, entityType: "cost_entry", entityId: id, entityTitle: costEntry.description, action: "updated", summary: summaryText });
      return json({ costEntry });
    }

    const projectId = body?.projectId;
    if (!projectId) return json({ error: "projectId required" }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }
    const bac = body?.budgetAtCompletion;
    if (bac !== null && bac !== undefined && (typeof bac !== "number" || bac < 0)) {
      return json({ error: "budgetAtCompletion must be a non-negative number or null." }, { status: 400 });
    }
    const reserve = body?.contingencyReserve;
    if (reserve !== null && reserve !== undefined && (typeof reserve !== "number" || reserve < 0)) {
      return json({ error: "contingencyReserve must be a non-negative number or null." }, { status: 400 });
    }
    // Redesign: fiscalYearStartMonth (1-12, or null for calendar years) is
    // set-or-clear and only written when the key is sent, so the existing
    // Budget tab, which never sends it, leaves it alone.
    const hasFiscal = "fiscalYearStartMonth" in body;
    const fiscal = hasFiscal ? (body.fiscalYearStartMonth ?? null) : null;
    if (hasFiscal && fiscal !== null && (!Number.isInteger(fiscal) || fiscal < 1 || fiscal > 12)) {
      return json({ error: "fiscalYearStartMonth must be a month number from 1 to 12, or null." }, { status: 400 });
    }
    // Both fields are always sent together by the client (the Budget tab's
    // one baseline form edits BAC and the reserve side by side), so this
    // stays a plain overwrite -- same shape as the original BAC-only PATCH,
    // just widened to two columns instead of partial-update semantics.
    const [before] = await database.sql`SELECT name, budget_at_completion, contingency_reserve FROM projects WHERE id = ${projectId}`;
    await database.sql`
      UPDATE projects SET budget_at_completion = ${bac ?? null}, contingency_reserve = ${reserve ?? null},
        fiscal_year_start_month = CASE WHEN ${hasFiscal} THEN ${fiscal}::smallint ELSE fiscal_year_start_month END
      WHERE id = ${projectId}
    `;
    // Editing the budget after the baseline is locked is allowed, but leaves a
    // trail so the change is visible in the Feed.
    const changed = (before?.budget_at_completion === null || before?.budget_at_completion === undefined ? null : Number(before.budget_at_completion)) !== (bac ?? null)
      || (before?.contingency_reserve === null || before?.contingency_reserve === undefined ? null : Number(before.contingency_reserve)) !== (reserve ?? null);
    if (changed) {
      const [{ n }] = await database.sql`SELECT count(*)::int AS n FROM project_baselines WHERE project_id = ${projectId}`;
      if (n > 0) {
        await logActivity(database, { projectId, entityType: "project", entityId: projectId, entityTitle: before?.name ?? null, action: "updated", summary: "budget changed after the baseline was locked" });
      }
    }
    return json({ ok: true });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const description = (body?.description || "").trim();
    const amount = body?.amount;
    if (!projectId || !description || typeof amount !== "number" || amount <= 0) {
      return json({ error: "projectId, description, and a positive amount are required." }, { status: 400 });
    }
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }
    const budgetLineId: string | null = body?.budgetLineId || null;
    if (budgetLineId) {
      const lineError = await validateBudgetLine(database, budgetLineId, projectId);
      if (lineError) return json({ error: lineError }, { status: 400 });
    }

    const [costEntry] = await database.sql`
      INSERT INTO cost_entries (project_id, description, amount, incurred_date, budget_line_id)
      VALUES (${projectId}, ${description}, ${amount}, ${body?.incurredDate || new Date().toISOString().slice(0, 10)}, ${budgetLineId})
      RETURNING id, description, amount, incurred_date, created_at, budget_line_id
    `;
    return json({ costEntry }, { status: 201 });
  }

  if (req.method === "DELETE") {
    // Soft delete (H1): the entry leaves every total and list at once and
    // lands in Trash, restorable from there -- never a hard delete.
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, description FROM cost_entries WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    await database.sql`UPDATE cost_entries SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "cost_entry", entityId: id, entityTitle: existing.description, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/budget" };
