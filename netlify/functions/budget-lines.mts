import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { withSentry } from "../lib/sentry.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";

// Redesign (Budget screen): the budget split into categories. Each line has
// a planned amount and a committed amount (promised but not yet spent).
// Lines are read back by GET /api/budget (its `budgetLines` list, with the
// amount spent in each); this endpoint only writes them.
//
//   POST   { projectId, category, planned?, committed? }   add a line
//   PATCH  { id, category?, planned?, committed?, sortOrder? }   change one
//   PATCH  { id, restore: true }   bring back a removed line
//   DELETE ?id=   remove a line (soft: it can be restored; its spending
//                 entries keep their link and come back with it)
//
// Same access rule as spending entries: anyone with project access.

const MAX_CATEGORY = 120;
const MAX_AMOUNT = 9_999_999_999.99; // NUMERIC(12,2)

const money = (v: any) => (v === null || v === undefined ? "not set" : `$${Number(v)}`);
const LINE_FIELDS = [
  { key: "category", label: "category" },
  { key: "planned", label: "planned", format: money },
  { key: "committed", label: "committed", format: money },
];

function amountError(name: string, v: unknown): string | null {
  if (v === undefined) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > MAX_AMOUNT) {
    return `${name} must be an amount of 0 or more.`;
  }
  return null;
}

function shape(row: any) {
  return {
    id: row.id as string,
    category: row.category as string,
    planned: Number(row.planned),
    committed: Number(row.committed),
    sortOrder: row.sort_order as number,
  };
}

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  if (!["POST", "PATCH", "DELETE"].includes(req.method)) return json({ error: "Method not allowed" }, { status: 405 });
  const database = db();
  if (!(await canWrite(database, userId))) {
    return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const category = typeof body?.category === "string" ? body.category.trim() : "";
    if (!projectId) return json({ error: "projectId required" }, { status: 400 });
    if (!category || category.length > MAX_CATEGORY) return json({ error: "Name the category." }, { status: 400 });
    const err = amountError("planned", body?.planned) ?? amountError("committed", body?.committed);
    if (err) return json({ error: err }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    // New lines go to the end of the list.
    const [line] = await database.sql`
      INSERT INTO budget_lines (project_id, category, planned, committed, sort_order)
      VALUES (${projectId}, ${category}, ${body?.planned ?? 0}, ${body?.committed ?? 0},
        (SELECT COALESCE(max(sort_order), -1) + 1 FROM budget_lines WHERE project_id = ${projectId}))
      RETURNING id, category, planned::float8 AS planned, committed::float8 AS committed, sort_order
    `;
    await logActivity(database, { projectId, entityType: "budget_line", entityId: line.id, entityTitle: category, action: "created" });
    return json({ budgetLine: shape(line) }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM budget_lines WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    if (body.restore) {
      await database.sql`UPDATE budget_lines SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, { projectId: existing.project_id, entityType: "budget_line", entityId: id, entityTitle: existing.category, action: "restored" });
      return json({ ok: true });
    }

    const category = body.category !== undefined ? String(body.category).trim() : undefined;
    if (category !== undefined && (!category || category.length > MAX_CATEGORY)) {
      return json({ error: "Name the category." }, { status: 400 });
    }
    const err = amountError("planned", body.planned) ?? amountError("committed", body.committed);
    if (err) return json({ error: err }, { status: 400 });
    if (body.sortOrder !== undefined && !Number.isInteger(body.sortOrder)) {
      return json({ error: "sortOrder must be a whole number." }, { status: 400 });
    }

    const [line] = await database.sql`
      UPDATE budget_lines SET
        category = COALESCE(${category ?? null}, category),
        planned = COALESCE(${body.planned ?? null}::numeric, planned),
        committed = COALESCE(${body.committed ?? null}::numeric, committed),
        sort_order = COALESCE(${body.sortOrder ?? null}::int, sort_order)
      WHERE id = ${id}
      RETURNING id, category, planned::float8 AS planned, committed::float8 AS committed, sort_order
    `;
    const summary = diffSummary(
      { ...existing, planned: Number(existing.planned), committed: Number(existing.committed) },
      { category, planned: body.planned, committed: body.committed },
      LINE_FIELDS,
    );
    await logActivity(database, { projectId: existing.project_id, entityType: "budget_line", entityId: id, entityTitle: line.category, action: "updated", summary });
    return json({ budgetLine: shape(line) });
  }

  // DELETE
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return json({ error: "id required" }, { status: 400 });
  const [existing] = await database.sql`SELECT project_id, category FROM budget_lines WHERE id = ${id}`;
  if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
    return json({ error: "Not found" }, { status: 404 });
  }
  { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
  await database.sql`UPDATE budget_lines SET deleted_at = now() WHERE id = ${id}`;
  await logActivity(database, { projectId: existing.project_id, entityType: "budget_line", entityId: id, entityTitle: existing.category, action: "deleted" });
  return json({ ok: true });
});

export const config: Config = { path: "/api/budget-lines" };
