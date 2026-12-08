import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";

const VALID_STATUSES = ["unconfirmed", "confirmed", "invalidated"];
const ASSUMPTION_FIELDS = [
  { key: "statement", label: "statement" },
  { key: "notes", label: "notes" },
  { key: "status", label: "status" },
  { key: "owner_name", label: "owner" },
  { key: "check_by", label: "check by" },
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

    const assumptions = await database.sql`
      SELECT id, statement, notes, status, owner_name, check_by, created_at, updated_at, validated_at
      FROM assumptions WHERE project_id = ${projectId} AND deleted_at IS NULL
      ORDER BY
        CASE status WHEN 'unconfirmed' THEN 0 WHEN 'invalidated' THEN 1 ELSE 2 END,
        created_at DESC
    `;
    return json({ assumptions });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const statement = (body?.statement || "").trim();
    if (!projectId || !statement) return json({ error: "projectId and statement are required." }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    if (body?.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }
    const status = VALID_STATUSES.includes(body?.status) ? body.status : "unconfirmed";
    const validatedAt = status === "confirmed" || status === "invalidated" ? new Date() : null;

    const [assumption] = await database.sql`
      INSERT INTO assumptions (project_id, statement, notes, owner_name, check_by, status, validated_at)
      VALUES (${projectId}, ${statement}, ${body?.notes || null}, ${body?.ownerName || null}, ${body?.checkBy || null}, ${status}, ${validatedAt})
      RETURNING id, statement, notes, status, owner_name, check_by, created_at, updated_at, validated_at
    `;
    await logActivity(database, { projectId, entityType: "assumption", entityId: assumption.id, entityTitle: assumption.statement, action: "created" });
    return json({ assumption }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM assumptions WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    if (body.restore) {
      await database.sql`UPDATE assumptions SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, { projectId: existing.project_id, entityType: "assumption", entityId: id, entityTitle: existing.statement, action: "restored" });
      return json({ ok: true });
    }

    if (body.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }

    // v191 (Phase 5): notes, owner_name, and check_by are set-or-clear --
    // an explicit null clears, a value sets, an absent key leaves the
    // stored value alone. They rode COALESCE before (the M5 rider
    // pattern), so once typed they could never be removed.
    const hasNotes = "notes" in body;
    const nextNotes: string | null = hasNotes ? (body.notes ?? null) : null;
    const hasOwner = "ownerName" in body;
    const nextOwner: string | null = hasOwner ? (body.ownerName ?? null) : null;
    const hasCheckBy = "checkBy" in body;
    const nextCheckBy: string | null = hasCheckBy ? (body.checkBy ?? null) : null;

    const [assumption] = await database.sql`
      UPDATE assumptions SET
        statement = COALESCE(${body.statement ?? null}, statement),
        notes = CASE WHEN ${hasNotes} THEN ${nextNotes} ELSE notes END,
        status = COALESCE(${body.status ?? null}, status),
        owner_name = CASE WHEN ${hasOwner} THEN ${nextOwner} ELSE owner_name END,
        check_by = CASE WHEN ${hasCheckBy} THEN ${nextCheckBy} ELSE check_by END,
        validated_at = CASE WHEN ${body.status ?? null} IN ('confirmed','invalidated') THEN now() ELSE validated_at END,
        updated_at = now()
      WHERE id = ${id}
      RETURNING id, statement, notes, status, owner_name, check_by, created_at, updated_at, validated_at
    `;

    const summary = diffSummary(existing, {
      statement: body.statement, notes: hasNotes ? nextNotes : undefined, status: body.status, owner_name: hasOwner ? nextOwner : undefined, check_by: hasCheckBy ? nextCheckBy : undefined,
    }, ASSUMPTION_FIELDS);
    await logActivity(database, { projectId: existing.project_id, entityType: "assumption", entityId: id, entityTitle: assumption.statement, action: "updated", summary });

    return json({ assumption });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, statement FROM assumptions WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    await database.sql`UPDATE assumptions SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "assumption", entityId: id, entityTitle: existing.statement, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/assumptions" };
