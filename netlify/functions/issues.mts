import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_SEVERITIES = ["low", "medium", "high", "critical"];
const VALID_STATUSES = ["open", "in_progress", "resolved"];
const ISSUE_FIELDS = [
  { key: "title", label: "title" },
  { key: "description", label: "description" },
  { key: "severity", label: "severity" },
  { key: "status", label: "status" },
  { key: "owner_name", label: "owner" },
  { key: "resolution", label: "resolution" },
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

    const issues = await database.sql`
      SELECT id, title, description, severity, status, owner_name, resolution, created_at, updated_at, resolved_at, source_risk_id, source_risk_snapshot
      FROM issues WHERE project_id = ${projectId} AND deleted_at IS NULL
      ORDER BY
        CASE status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
        CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
        created_at DESC
    `;
    return json({ issues });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!projectId || !title) return json({ error: "projectId and title are required." }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "raise_risk"); if (refused) return refused; }

    const severity = VALID_SEVERITIES.includes(body?.severity) ? body.severity : "medium";
    if (body?.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }
    if (body?.sourceRiskId !== undefined) {
      const { sourceRiskId, requestId } = body;
      if (typeof sourceRiskId !== "string" || !UUID.test(sourceRiskId) ||
          typeof requestId !== "string" || !UUID.test(requestId) || title.length > 250 ||
          (body.description != null && (typeof body.description !== "string" || body.description.length > 5000)) ||
          (body.ownerName != null && (typeof body.ownerName !== "string" || body.ownerName.length > 200))) {
        return json({ error: "Check the issue title, source risk, and issue details." }, { status: 400 });
      }

      // Read the source and capture its assessment in the same statement as
      // the insert. A repeated request can only return its own linked issue.
      const [linked] = await database.sql`
        INSERT INTO issues (id, project_id, title, description, severity, owner_name, status, source_risk_id, source_risk_snapshot)
        SELECT ${requestId}, project_id, ${title}, ${body.description?.trim() || null}, ${severity},
          ${body.ownerName?.trim() || null}, 'open', id,
          jsonb_build_object('title', title, 'probability', probability, 'impact', impact,
            'probability_score', probability_score, 'impact_score', impact_score)
        FROM risks WHERE id = ${sourceRiskId} AND project_id = ${projectId} AND deleted_at IS NULL
        ON CONFLICT (id) DO NOTHING
        RETURNING id, title, description, severity, status, owner_name, resolution, created_at, updated_at, resolved_at,
          source_risk_id, source_risk_snapshot
      `;
      if (linked) {
        await logActivity(database, { projectId, entityType: "issue", entityId: linked.id, entityTitle: linked.title, action: "created" });
        return json({ issue: linked }, { status: 201 });
      }
      const [existing] = await database.sql`
        SELECT id, title, description, severity, status, owner_name, resolution, created_at, updated_at, resolved_at,
          source_risk_id, source_risk_snapshot
        FROM issues WHERE id = ${requestId} AND project_id = ${projectId} AND source_risk_id = ${sourceRiskId}
          AND deleted_at IS NULL
      `;
      if (existing) return json({ issue: existing });
      return json({ error: "The source risk is unavailable or the issue could not be linked." }, { status: 404 });
    }

    const status = VALID_STATUSES.includes(body?.status) ? body.status : "open";
    const resolvedAt = status === "resolved" ? new Date() : null;

    const [issue] = await database.sql`
      INSERT INTO issues (project_id, title, description, severity, owner_name, status, resolved_at)
      VALUES (${projectId}, ${title}, ${body?.description || null}, ${severity}, ${body?.ownerName || null}, ${status}, ${resolvedAt})
      RETURNING id, title, description, severity, status, owner_name, resolution, created_at, updated_at, resolved_at, source_risk_id, source_risk_snapshot
    `;
    await logActivity(database, { projectId, entityType: "issue", entityId: issue.id, entityTitle: issue.title, action: "created" });
    return json({ issue }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM issues WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    if (body.restore) {
      await database.sql`UPDATE issues SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, { projectId: existing.project_id, entityType: "issue", entityId: id, entityTitle: existing.title, action: "restored" });
      return json({ ok: true });
    }

    if (body.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }
    if (body.severity && !VALID_SEVERITIES.includes(body.severity)) {
      return json({ error: "Invalid severity." }, { status: 400 });
    }

    // Wave 2 (M5 rider): resolution is set-or-clear -- an explicit null
    // clears it, a value sets it, an absent key leaves it alone. The
    // COALESCE it used before made null mean "keep", so a resolution,
    // once typed, could never be removed.
    const hasResolution = "resolution" in body;
    const nextResolution: string | null = hasResolution ? (body.resolution ?? null) : null;

    // v190 (Phase 5): description and owner_name get the same
    // set-or-clear treatment -- the panel's correction path clears them
    // with an explicit null, and the COALESCE below made that a no-op,
    // so a description or owner, once typed, could never be removed.
    const hasDescription = "description" in body;
    const nextDescription: string | null = hasDescription ? (body.description ?? null) : null;
    const hasOwner = "ownerName" in body;
    const nextOwner: string | null = hasOwner ? (body.ownerName ?? null) : null;

    const [issue] = await database.sql`
      UPDATE issues SET
        title = COALESCE(${body.title ?? null}, title),
        description = CASE WHEN ${hasDescription} THEN ${nextDescription} ELSE description END,
        severity = COALESCE(${body.severity ?? null}, severity),
        status = COALESCE(${body.status ?? null}, status),
        owner_name = CASE WHEN ${hasOwner} THEN ${nextOwner} ELSE owner_name END,
        resolution = CASE WHEN ${hasResolution} THEN ${nextResolution} ELSE resolution END,
        resolved_at = CASE WHEN ${body.status ?? null} = 'resolved' THEN now() ELSE resolved_at END,
        updated_at = now()
      WHERE id = ${id}
      RETURNING id, title, description, severity, status, owner_name, resolution, created_at, updated_at, resolved_at, source_risk_id, source_risk_snapshot
    `;

    const summary = diffSummary(existing, {
      title: body.title, description: hasDescription ? nextDescription : undefined, severity: body.severity,
      status: body.status, owner_name: hasOwner ? nextOwner : undefined, resolution: hasResolution ? nextResolution : undefined,
    }, ISSUE_FIELDS);
    await logActivity(database, { projectId: existing.project_id, entityType: "issue", entityId: id, entityTitle: issue.title, action: "updated", summary });

    return json({ issue });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, title FROM issues WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    await database.sql`UPDATE issues SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "issue", entityId: id, entityTitle: existing.title, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/issues" };
