import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";

const VALID_DIRECTIONS = ["internal", "external"];
const VALID_STATUSES = ["blocked", "in_progress", "resolved"];
const DEPENDENCY_FIELDS = [
  { key: "title", label: "title" },
  { key: "description", label: "description" },
  { key: "direction", label: "direction" },
  { key: "status", label: "status" },
  { key: "owner_name", label: "owner" },
  { key: "needed_by", label: "needed by" },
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

    const dependencies = await database.sql`
      SELECT id, title, description, direction, status, owner_name, needed_by, created_at, updated_at, resolved_at
      FROM dependencies WHERE project_id = ${projectId} AND deleted_at IS NULL
      ORDER BY
        CASE status WHEN 'blocked' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
        needed_by ASC NULLS LAST, created_at DESC
    `;
    return json({ dependencies });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const title = (body?.title || "").trim();
    if (!projectId || !title) return json({ error: "projectId and title are required." }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    const direction = VALID_DIRECTIONS.includes(body?.direction) ? body.direction : "internal";
    if (body?.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }
    const status = VALID_STATUSES.includes(body?.status) ? body.status : "blocked";
    const resolvedAt = status === "resolved" ? new Date() : null;

    const [dependency] = await database.sql`
      INSERT INTO dependencies (project_id, title, description, direction, owner_name, needed_by, status, resolved_at)
      VALUES (${projectId}, ${title}, ${body?.description || null}, ${direction}, ${body?.ownerName || null}, ${body?.neededBy || null}, ${status}, ${resolvedAt})
      RETURNING id, title, description, direction, status, owner_name, needed_by, created_at, updated_at, resolved_at
    `;
    await logActivity(database, { projectId, entityType: "dependency", entityId: dependency.id, entityTitle: dependency.title, action: "created" });
    return json({ dependency }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM dependencies WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    if (body.restore) {
      await database.sql`UPDATE dependencies SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, { projectId: existing.project_id, entityType: "dependency", entityId: id, entityTitle: existing.title, action: "restored" });
      return json({ ok: true });
    }

    if (body.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }
    if (body.direction && !VALID_DIRECTIONS.includes(body.direction)) {
      return json({ error: "Invalid direction." }, { status: 400 });
    }

    // v192 (Phase 5): description, owner_name, and needed_by are
    // set-or-clear -- an explicit null clears, a value sets, an absent
    // key leaves the stored value alone. They rode COALESCE before
    // (the M5 rider pattern), so once typed they could never be
    // removed.
    const hasDescription = "description" in body;
    const nextDescription: string | null = hasDescription ? (body.description ?? null) : null;
    const hasOwner = "ownerName" in body;
    const nextOwner: string | null = hasOwner ? (body.ownerName ?? null) : null;
    const hasNeededBy = "neededBy" in body;
    const nextNeededBy: string | null = hasNeededBy ? (body.neededBy ?? null) : null;

    const [dependency] = await database.sql`
      UPDATE dependencies SET
        title = COALESCE(${body.title ?? null}, title),
        description = CASE WHEN ${hasDescription} THEN ${nextDescription} ELSE description END,
        direction = COALESCE(${body.direction ?? null}, direction),
        status = COALESCE(${body.status ?? null}, status),
        owner_name = CASE WHEN ${hasOwner} THEN ${nextOwner} ELSE owner_name END,
        needed_by = CASE WHEN ${hasNeededBy} THEN ${nextNeededBy} ELSE needed_by END,
        resolved_at = CASE WHEN ${body.status ?? null} = 'resolved' THEN now() ELSE resolved_at END,
        updated_at = now()
      WHERE id = ${id}
      RETURNING id, title, description, direction, status, owner_name, needed_by, created_at, updated_at, resolved_at
    `;

    const summary = diffSummary(existing, {
      title: body.title, description: hasDescription ? nextDescription : undefined, direction: body.direction,
      status: body.status, owner_name: hasOwner ? nextOwner : undefined, needed_by: hasNeededBy ? nextNeededBy : undefined,
    }, DEPENDENCY_FIELDS);
    await logActivity(database, { projectId: existing.project_id, entityType: "dependency", entityId: id, entityTitle: dependency.title, action: "updated", summary });

    return json({ dependency });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, title FROM dependencies WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    await database.sql`UPDATE dependencies SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "dependency", entityId: id, entityTitle: existing.title, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/dependencies" };
