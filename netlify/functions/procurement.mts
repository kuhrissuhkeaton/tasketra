import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";

// Procurement/vendor tracking -- who you're buying from or contracting with,
// what it costs, and where it stands, kept as its own RAID-style entity
// rather than folded into Tasks or Budget, since "do we have an agreement
// with this vendor" is a different question from "is this task done" or
// "what did we spend," even though the tracking shape (title, owner, status)
// is the same as the rest of RAID.

const VALID_CATEGORIES = ["vendor", "contract", "purchase_order"];
const VALID_STATUSES = ["requested", "in_progress", "active", "completed", "cancelled"];
const CLOSED_STATUSES = ["completed", "cancelled"];
const PROCUREMENT_FIELDS = [
  { key: "vendor_name", label: "vendor" },
  { key: "description", label: "description" },
  { key: "category", label: "category" },
  { key: "status", label: "status" },
  { key: "owner_name", label: "owner" },
  { key: "vendor_category", label: "vendor category" },
  { key: "vendor_subcategory", label: "vendor sub-category" },
  { key: "role", label: "role" },
  { key: "cost", label: "cost" },
  { key: "start_date", label: "start date" },
  { key: "end_date", label: "end date" },
];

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

    const procurementItems = await database.sql`
      SELECT id, vendor_name, description, category, status, owner_name, vendor_category, vendor_subcategory, role,
        cost, start_date, end_date, created_at, updated_at, closed_at
      FROM procurement_items WHERE project_id = ${projectId} AND deleted_at IS NULL
      ORDER BY
        CASE status WHEN 'in_progress' THEN 0 WHEN 'requested' THEN 1 WHEN 'active' THEN 2 ELSE 3 END,
        created_at DESC
    `;
    return json({ procurementItems });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const vendorName = (body?.vendorName || "").trim();
    if (!projectId || !vendorName) return json({ error: "projectId and vendorName are required." }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    const category = VALID_CATEGORIES.includes(body?.category) ? body.category : "vendor";
    if (body?.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }
    const status = VALID_STATUSES.includes(body?.status) ? body.status : "requested";
    const closedAt = CLOSED_STATUSES.includes(status) ? new Date() : null;
    const cost = body?.cost === "" || body?.cost === undefined || body?.cost === null ? null : Number(body.cost);
    if (cost !== null && !Number.isFinite(cost)) return json({ error: "Cost must be a number." }, { status: 400 });

    const [procurementItem] = await database.sql`
      INSERT INTO procurement_items (project_id, vendor_name, description, category, owner_name, vendor_category, vendor_subcategory, role, status, cost, start_date, end_date, closed_at)
      VALUES (${projectId}, ${vendorName}, ${body?.description || null}, ${category}, ${body?.ownerName || null}, ${body?.vendorCategory || null}, ${body?.vendorSubcategory || null}, ${body?.role || null}, ${status}, ${cost}, ${body?.startDate || null}, ${body?.endDate || null}, ${closedAt})
      RETURNING id, vendor_name, description, category, status, owner_name, vendor_category, vendor_subcategory, role, cost, start_date, end_date, created_at, updated_at, closed_at
    `;
    await logActivity(database, { projectId, entityType: "procurement_item", entityId: procurementItem.id, entityTitle: procurementItem.vendor_name, action: "created" });
    return json({ procurementItem }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM procurement_items WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    if (body.restore) {
      await database.sql`UPDATE procurement_items SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, { projectId: existing.project_id, entityType: "procurement_item", entityId: id, entityTitle: existing.vendor_name, action: "restored" });
      return json({ ok: true });
    }

    if (body.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }
    if (body.category && !VALID_CATEGORIES.includes(body.category)) {
      return json({ error: "Invalid category." }, { status: 400 });
    }
    // v197: the nullable fields are set-or-clear by key presence (the
    // Wave 2 M5 rule the other registers already follow): an absent key
    // leaves the stored value alone, an explicit null clears it. Before
    // this, description, owner, vendor category/subcategory, role, cost
    // and the dates were COALESCE-only, so once set they could never be
    // cleared through the API. vendor_name, category and status stay
    // COALESCE -- they are required / enum fields, never cleared.
    const hasDescription = "description" in body;
    const hasOwner = "ownerName" in body;
    const hasVendorCategory = "vendorCategory" in body;
    const hasVendorSubcategory = "vendorSubcategory" in body;
    const hasRole = "role" in body;
    const hasCost = "cost" in body;
    const hasStartDate = "startDate" in body;
    const hasEndDate = "endDate" in body;
    let cost: number | null = null;
    if (hasCost && body.cost !== null && body.cost !== "") {
      cost = Number(body.cost);
      if (!Number.isFinite(cost)) return json({ error: "Cost must be a number." }, { status: 400 });
    }

    const [procurementItem] = await database.sql`
      UPDATE procurement_items SET
        vendor_name = COALESCE(${body.vendorName ?? null}, vendor_name),
        description = CASE WHEN ${hasDescription} THEN ${body.description ?? null} ELSE description END,
        category = COALESCE(${body.category ?? null}, category),
        owner_name = CASE WHEN ${hasOwner} THEN ${body.ownerName ?? null} ELSE owner_name END,
        vendor_category = CASE WHEN ${hasVendorCategory} THEN ${body.vendorCategory ?? null} ELSE vendor_category END,
        vendor_subcategory = CASE WHEN ${hasVendorSubcategory} THEN ${body.vendorSubcategory ?? null} ELSE vendor_subcategory END,
        role = CASE WHEN ${hasRole} THEN ${body.role ?? null} ELSE role END,
        status = COALESCE(${body.status ?? null}, status),
        cost = CASE WHEN ${hasCost} THEN ${cost} ELSE cost END,
        start_date = CASE WHEN ${hasStartDate} THEN ${body.startDate ?? null} ELSE start_date END,
        end_date = CASE WHEN ${hasEndDate} THEN ${body.endDate ?? null} ELSE end_date END,
        closed_at = CASE WHEN ${body.status ?? null} IN ('completed','cancelled') THEN now() ELSE closed_at END,
        updated_at = now()
      WHERE id = ${id}
      RETURNING id, vendor_name, description, category, status, owner_name, vendor_category, vendor_subcategory, role, cost, start_date, end_date, created_at, updated_at, closed_at
    `;

    const summary = diffSummary(existing, {
      vendor_name: body.vendorName, description: body.description, category: body.category,
      owner_name: body.ownerName, vendor_category: body.vendorCategory, vendor_subcategory: body.vendorSubcategory,
      role: body.role, status: body.status, cost: body.cost,
      start_date: body.startDate, end_date: body.endDate,
    }, PROCUREMENT_FIELDS);
    await logActivity(database, { projectId: existing.project_id, entityType: "procurement_item", entityId: id, entityTitle: procurementItem.vendor_name, action: "updated", summary });

    return json({ procurementItem });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, vendor_name FROM procurement_items WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    await database.sql`UPDATE procurement_items SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "procurement_item", entityId: id, entityTitle: existing.vendor_name, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/procurement" };
