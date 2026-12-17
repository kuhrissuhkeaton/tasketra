import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess, isProjectManager } from "../lib/ownership.ts";
import { refuseUnlessRole, roleAllows } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";

// A lightweight quality log -- standards to meet, reviews to run, defects
// found -- kept as its own RAID-style entity rather than folded into Issues,
// since "is this good enough" is a different question from "is something
// broken," even though the tracking shape (title, owner, status) is the same.

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const VALID_CATEGORIES = ["standard", "review", "defect"];
const VALID_STATUSES = ["open", "in_progress", "passed", "failed"];
const QUALITY_FIELDS = [
  { key: "title", label: "title" },
  { key: "description", label: "description" },
  { key: "category", label: "category" },
  { key: "status", label: "status" },
  { key: "owner_name", label: "owner" },
  { key: "required_for_close", label: "required to close" },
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

    const qualityItems = await database.sql`
      SELECT q.id, q.title, q.description, q.category, q.status, q.owner_name, q.created_at, q.updated_at, q.resolved_at,
             q.corrective_action, q.corrective_owner, q.required_for_close, to_jsonb(e) AS exception
      FROM quality_items q
      LEFT JOIN LATERAL (
        SELECT id, status, reason, requested_at, decision_note, decided_at
        FROM quality_exceptions
        WHERE quality_item_id = q.id AND check_updated_at = q.updated_at
        ORDER BY (status IN ('pending', 'approved')) DESC, requested_at DESC, id DESC
        LIMIT 1
      ) e ON true
      WHERE q.project_id = ${projectId} AND q.deleted_at IS NULL
      ORDER BY CASE q.status WHEN 'failed' THEN 0 WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 ELSE 3 END, q.created_at DESC
    `;
    if (url.searchParams.get("editor") !== "1") return json({ qualityItems });
    const [allowed, writable, retests] = await Promise.all([
      roleAllows(userId, projectId, "edit_plan"),
      canWrite(database, userId),
      database.sql`
        SELECT r.id, r.quality_item_id, r.result, r.notes, r.corrective_action, r.recorded_at
        FROM quality_retests r JOIN quality_items q ON q.id = r.quality_item_id
        WHERE q.project_id = ${projectId} AND q.deleted_at IS NULL
        ORDER BY r.recorded_at DESC, r.id DESC
      `,
    ]);
    return json({ qualityItems, canEdit: allowed && writable, retests });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const title = (body?.title || "").trim();
    if (!projectId || !title) return json({ error: "projectId and title are required." }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    if (body.requiredForClose !== undefined && typeof body.requiredForClose !== "boolean") {
      return json({ error: "Choose whether this check is required to close." }, { status: 400 });
    }
    if (body.requiredForClose && !(await isProjectManager(userId, projectId))) {
      return json({ error: "Only project managers can require quality checks for closure." }, { status: 403 });
    }

    const category = VALID_CATEGORIES.includes(body?.category) ? body.category : "review";
    if (body?.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }
    const status = VALID_STATUSES.includes(body?.status) ? body.status : "open";
    const resolvedAt = status === "passed" || status === "failed" ? new Date() : null;

    const [qualityItem] = await database.sql`
      INSERT INTO quality_items (project_id, title, description, category, owner_name, status, resolved_at, required_for_close)
      VALUES (${projectId}, ${title}, ${body?.description || null}, ${category}, ${body?.ownerName || null}, ${status}, ${resolvedAt}, ${body.requiredForClose === true})
      RETURNING id, title, description, category, status, owner_name, created_at, updated_at, resolved_at, corrective_action, corrective_owner, required_for_close
    `;
    await logActivity(database, { projectId, entityType: "quality_item", entityId: qualityItem.id, entityTitle: qualityItem.title, action: "created" });
    return json({ qualityItem }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM quality_items WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    if (body.exceptionAction === "request" || body.exceptionAction === "approve" || body.exceptionAction === "decline") {
      const { exceptionAction, exceptionId } = body;
      const note = typeof body.exceptionNote === "string" ? body.exceptionNote.trim() : "";
      if (typeof exceptionId !== "string" || !UUID.test(exceptionId) || !note || note.length > 4000) {
        return json({ error: "Enter a reason of up to 4,000 characters." }, { status: 400 });
      }

      if (exceptionAction === "request") {
        const [exception] = await database.sql`
          INSERT INTO quality_exceptions (id, quality_item_id, check_updated_at, reason, requested_by)
          SELECT ${exceptionId}, id, updated_at, ${note}, ${userId} FROM quality_items
          WHERE id = ${id} AND required_for_close AND status = 'failed' AND deleted_at IS NULL
          ON CONFLICT DO NOTHING
          RETURNING id, status, reason, requested_at, decision_note, decided_at
        `;
        if (exception) return json({ exception }, { status: 201 });
      } else {
        if (!(await isProjectManager(userId, existing.project_id))) {
          return json({ error: "Only project managers can decide quality exceptions." }, { status: 403 });
        }
        const nextStatus = exceptionAction === "approve" ? "approved" : "declined";
        const [exception] = await database.sql`
          UPDATE quality_exceptions e SET status = ${nextStatus}, decision_note = ${note}, decided_by = ${userId}, decided_at = now()
          FROM quality_items q
          WHERE e.id = ${exceptionId} AND e.quality_item_id = ${id} AND e.status = 'pending'
            AND q.id = e.quality_item_id AND q.updated_at = e.check_updated_at
            AND q.required_for_close AND q.status = 'failed' AND q.deleted_at IS NULL
          RETURNING e.id, e.status, e.reason, e.requested_at, e.decision_note, e.decided_at
        `;
        if (exception) return json({ exception });
      }

      const [retry] = await database.sql`
        SELECT e.id, e.status, e.reason, e.requested_at, e.decision_note, e.decided_at
        FROM quality_exceptions e JOIN quality_items q ON q.id = e.quality_item_id AND q.updated_at = e.check_updated_at
        WHERE e.id = ${exceptionId} AND q.id = ${id} AND q.deleted_at IS NULL
      `;
      if (retry && (exceptionAction === "request" || retry.status === (exceptionAction === "approve" ? "approved" : "declined"))) {
        return json({ exception: retry });
      }
      return json({ error: "This exception is no longer available for that action. Refresh the check and try again." }, { status: 409 });
    }

    if (body.restore) {
      await database.sql`UPDATE quality_items SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, { projectId: existing.project_id, entityType: "quality_item", entityId: id, entityTitle: existing.title, action: "restored" });
      return json({ ok: true });
    }

    const required = body.requiredForClose;
    if (required !== undefined && typeof required !== "boolean") {
      return json({ error: "Choose whether this check is required to close." }, { status: 400 });
    }
    if (required !== undefined && !(await isProjectManager(userId, existing.project_id))) {
      return json({ error: "Only project managers can change which checks are required to close." }, { status: 403 });
    }

    if ("correctiveAction" in body) {
      const action = typeof body.correctiveAction === "string" ? body.correctiveAction.trim() : "";
      const owner = typeof body.correctiveOwner === "string" ? body.correctiveOwner.trim() : "";
      if (!action || action.length > 4000 || owner.length > 200) {
        return json({ error: "Enter a corrective action of up to 4,000 characters and an owner of up to 200 characters." }, { status: 400 });
      }
      const [qualityItem] = await database.sql`
        UPDATE quality_items SET corrective_action = ${action}, corrective_owner = ${owner || null}, updated_at = now()
        WHERE id = ${id} AND deleted_at IS NULL AND status = 'failed'
        RETURNING id, title, description, category, status, owner_name, created_at, updated_at, resolved_at, corrective_action, corrective_owner, required_for_close
      `;
      if (!qualityItem) return json({ error: "Only an active failed check can be assigned a corrective action." }, { status: 409 });
      return json({ qualityItem });
    }

    if ("retestId" in body) {
      const { retestId, retestResult } = body;
      const notes = typeof body.retestNotes === "string" ? body.retestNotes.trim() : "";
      if (typeof retestId !== "string" || !UUID.test(retestId) || !["passed", "failed"].includes(retestResult) || !notes || notes.length > 4000) {
        return json({ error: "Choose a result and enter retest findings of up to 4,000 characters." }, { status: 400 });
      }

      // Lock the check before inserting the result. A passed retest closes it
      // atomically, while a failed retest leaves it available for follow-up.
      const [recorded] = await database.sql`
        WITH candidate AS (
          SELECT id, corrective_action FROM quality_items
          WHERE id = ${id} AND deleted_at IS NULL AND status = 'failed' AND corrective_action IS NOT NULL
          FOR UPDATE
        ), inserted AS (
          INSERT INTO quality_retests (id, quality_item_id, result, notes, corrective_action)
          SELECT ${retestId}, candidate.id, ${retestResult}, ${notes}, candidate.corrective_action FROM candidate
          ON CONFLICT (id) DO NOTHING
          RETURNING *
        ), updated AS (
          UPDATE quality_items q SET status = inserted.result, resolved_at = now(), updated_at = now()
          FROM inserted WHERE q.id = inserted.quality_item_id
          RETURNING q.*
        )
        SELECT to_jsonb(updated) AS "qualityItem", to_jsonb(inserted) AS retest FROM updated CROSS JOIN inserted
      `;
      if (recorded) return json(recorded, { status: 201 });

      const [retry] = await database.sql`
        SELECT to_jsonb(q) AS "qualityItem", to_jsonb(r) AS retest
        FROM quality_retests r JOIN quality_items q ON q.id = r.quality_item_id
        WHERE r.id = ${retestId} AND q.id = ${id} AND q.deleted_at IS NULL
      `;
      return retry ? json(retry) : json({ error: "Add a corrective action to an active failed check before recording a retest." }, { status: 409 });
    }

    if (body.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }
    if (body.category && !VALID_CATEGORIES.includes(body.category)) {
      return json({ error: "Invalid category." }, { status: 400 });
    }

    const [qualityItem] = await database.sql`
      UPDATE quality_items SET
        title = COALESCE(${body.title ?? null}, title),
        description = COALESCE(${body.description ?? null}, description),
        category = COALESCE(${body.category ?? null}, category),
        required_for_close = COALESCE(${required ?? null}, required_for_close),
        owner_name = COALESCE(${body.ownerName ?? null}, owner_name),
        status = COALESCE(${body.status ?? null}, status),
        resolved_at = CASE WHEN ${body.status ?? null} IN ('passed','failed') THEN now() ELSE resolved_at END,
        updated_at = now()
      WHERE id = ${id}
        AND NOT (COALESCE(${body.status ?? null}, 'failed') <> 'failed' AND status = 'failed' AND corrective_action IS NOT NULL)
      RETURNING id, title, description, category, status, owner_name, created_at, updated_at, resolved_at, corrective_action, corrective_owner, required_for_close
    `;

    if (!qualityItem) return json({ error: "Record a passing retest to close this corrective action." }, { status: 409 });

    const summary = diffSummary(existing, {
      title: body.title, description: body.description, category: body.category,
      owner_name: body.ownerName, status: body.status, required_for_close: required,
    }, QUALITY_FIELDS);
    await logActivity(database, { projectId: existing.project_id, entityType: "quality_item", entityId: id, entityTitle: qualityItem.title, action: "updated", summary });

    return json({ qualityItem });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, title FROM quality_items WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    const [removed] = await database.sql`
      UPDATE quality_items SET deleted_at = now() WHERE id = ${id} AND NOT required_for_close RETURNING id
    `;
    if (!removed) return json({ error: "Clear the closure requirement before removing this check." }, { status: 409 });
    await logActivity(database, { projectId: existing.project_id, entityType: "quality_item", entityId: id, entityTitle: existing.title, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/quality" };
