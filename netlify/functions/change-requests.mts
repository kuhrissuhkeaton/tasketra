import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { changeRequestAction, refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";

const DOCUMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_STATUSES = ["proposed", "approved", "rejected", "implemented"];
const CR_FIELDS = [
  { key: "title", label: "title" },
  { key: "description", label: "description" },
  { key: "reason", label: "reason" },
  { key: "schedule_impact_days", label: "schedule impact" },
  { key: "budget_impact", label: "budget impact" },
  { key: "status", label: "status" },
  { key: "requested_by", label: "requested by" },
  { key: "decided_by", label: "decided by" },
];

async function projectDocumentIds(database: ReturnType<typeof db>, projectId: string, value: unknown) {
  if (!Array.isArray(value) || !value.every((id) => typeof id === "string" && DOCUMENT_ID.test(id))) return null;
  const ids = [...new Set(value.map((id: string) => id.toLowerCase()))];
  if (ids.length === 0) return ids;
  const documents = await database.sql`
    SELECT id FROM documents WHERE project_id = ${projectId} AND deleted_at IS NULL
      AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))
  `;
  return documents.length === ids.length ? ids : null;
}

async function reviewSettings(database: ReturnType<typeof db>, projectId: string, userId: string) {
  const [project] = await database.sql`
    SELECT p.ccb_enabled, p.closed_at, p.owner_id = ${userId} AS is_owner, u.email,
      EXISTS (SELECT 1 FROM project_members m
        WHERE m.project_id = p.id AND m.user_id = ${userId} AND m.is_ccb_reviewer = true) AS is_reviewer
    FROM projects p JOIN users u ON u.id = ${userId}
    WHERE p.id = ${projectId}
  `;
  const canDecide = Boolean(project && !project.closed_at && !(await refuseUnlessRole(userId, projectId, "approve")));
  const ccbEnabled = project?.ccb_enabled === true;
  const reviewers = ccbEnabled && canDecide ? await database.sql`
    SELECT DISTINCT invited_email AS email FROM project_members
    WHERE project_id = ${projectId} AND is_ccb_reviewer = true ORDER BY email
  ` : [];
  return {
    ccbEnabled, canDecide, canSignOff: Boolean(canDecide && ccbEnabled && (project.is_owner || project.is_reviewer)),
    reviewerEmails: reviewers.map(({ email }) => String(email)),
    viewerEmail: canDecide ? String(project.email) : null,
  };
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

    const changeRequests = await database.sql`
      SELECT id, title, description, reason, schedule_impact_days, budget_impact, status,
        requested_by, decided_by, created_at, updated_at, decided_at, ccb_approvals, supporting_document_ids
      FROM change_requests WHERE project_id = ${projectId} AND deleted_at IS NULL
      ORDER BY
        CASE status WHEN 'proposed' THEN 0 WHEN 'approved' THEN 1 WHEN 'implemented' THEN 2 ELSE 3 END,
        created_at DESC
    `;
    if (url.searchParams.get("review") === "1") {
      return json({ changeRequests, review: await reviewSettings(database, projectId, userId) });
    }
    return json({ changeRequests });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const title = (body?.title || "").trim();
    if (!projectId || !title) return json({ error: "projectId and title are required." }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    const documentIds = body.supportingDocumentIds === undefined ? [] : await projectDocumentIds(database, projectId, body.supportingDocumentIds);
    if (!documentIds) return json({ error: "Choose available supporting files from this project." }, { status: 400 });

    const [changeRequest] = await database.sql`
      INSERT INTO change_requests (project_id, title, description, reason, schedule_impact_days, budget_impact, requested_by, supporting_document_ids)
      VALUES (
        ${projectId}, ${title}, ${body?.description || null}, ${body?.reason || null},
        ${body?.scheduleImpactDays ?? null}, ${body?.budgetImpact ?? null}, ${body?.requestedBy || null}, ${JSON.stringify(documentIds)}::jsonb
      )
      RETURNING id, title, description, reason, schedule_impact_days, budget_impact, status,
        requested_by, decided_by, created_at, updated_at, decided_at, ccb_approvals, supporting_document_ids
    `;
    await logActivity(database, { projectId, entityType: "change_request", entityId: changeRequest.id, entityTitle: changeRequest.title, action: "created" });
    return json({ changeRequest }, { status: 201 });
  }

  if (req.method === "PATCH") {
    let body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM change_requests WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    const reviewing = body.reviewOutcome !== undefined || (body.ccbSignOff === true && body.expectedUpdatedAt !== undefined);
    const expected = reviewing && typeof body.expectedUpdatedAt === "string" ? new Date(body.expectedUpdatedAt) : null;
    if (reviewing && (!expected || !Number.isFinite(expected.getTime()) ||
        (!body.ccbSignOff && !["approved", "rejected"].includes(body.reviewOutcome)))) {
      return json({ error: "Choose a review action and reopen the request if it has changed." }, { status: 400 });
    }

    // Five roles: a CCB sign-off or deciding approved/rejected is an approval.
    { const refused = await refuseUnlessRole(userId, existing.project_id, reviewing ? "approve" : body.restore ? "edit_plan" : changeRequestAction(body)); if (refused) return refused; }

    if (reviewing) {
      const [project] = await database.sql`SELECT closed_at FROM projects WHERE id = ${existing.project_id}`;
      if (project?.closed_at || existing.deleted_at || existing.status !== "proposed") {
        return json({ error: "This change request is no longer open for review." }, { status: 409 });
      }
      if (new Date(existing.updated_at).getTime() !== expected!.getTime()) {
        return json({ error: "This request changed. Refresh the register and review the latest version." }, { status: 409 });
      }
      if (body.ccbSignOff) {
        body = { id, ccbSignOff: true };
      } else {
        const [reviewer] = await database.sql`
          SELECT COALESCE(NULLIF(TRIM(display_name), ''), email) AS name FROM users WHERE id = ${userId}
        `;
        body = { id, status: body.reviewOutcome, decidedBy: reviewer.name, onlyIfProposed: true };
      }
    }

    if (body.restore) {
      await database.sql`UPDATE change_requests SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, { projectId: existing.project_id, entityType: "change_request", entityId: id, entityTitle: existing.title, action: "restored" });
      return json({ ok: true });
    }

    if (body.ccbSignOff) {
      const [{ email }] = await database.sql`SELECT email FROM users WHERE id = ${userId}`;
      const [reviewerRow] = await database.sql`
        SELECT 1 FROM project_members WHERE project_id = ${existing.project_id} AND user_id = ${userId} AND is_ccb_reviewer = true
      `;
      const isOwner = await database.sql`SELECT 1 FROM projects WHERE id = ${existing.project_id} AND owner_id = ${userId}`;
      if (!reviewerRow && isOwner.length === 0) {
        return json({ error: "Only a designated CCB reviewer can sign off." }, { status: 403 });
      }
      const [changeRequest] = await database.sql`
        UPDATE change_requests SET
          ccb_approvals = (CASE WHEN jsonb_typeof(ccb_approvals) = 'array' THEN ccb_approvals ELSE '[]'::jsonb END) || jsonb_build_array(jsonb_build_object('email', ${email}::text, 'approved_at', now())),
          updated_at = now()
        WHERE id = ${id}
          AND (NOT ${reviewing} OR (status = 'proposed' AND deleted_at IS NULL AND
            date_trunc('milliseconds', updated_at) = ${expected}::timestamptz))
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ccb_approvals) = 'array' THEN ccb_approvals ELSE '[]'::jsonb END) AS approval WHERE approval->>'email' = ${email})
        RETURNING id, title, description, reason, schedule_impact_days, budget_impact, status,
          requested_by, decided_by, created_at, updated_at, decided_at, ccb_approvals, supporting_document_ids
      `;
      if (changeRequest) {
        await logActivity(database, { projectId: existing.project_id, entityType: "change_request", entityId: id, entityTitle: existing.title, action: "updated", summary: `${email} signed off (CCB)` });
        return json({ changeRequest });
      }
      const [current] = await database.sql`
        SELECT id, title, description, reason, schedule_impact_days, budget_impact, status,
          requested_by, decided_by, created_at, updated_at, decided_at, ccb_approvals, supporting_document_ids
        FROM change_requests WHERE id = ${id} AND deleted_at IS NULL
      `;
      if ((!reviewing || (current?.status === "proposed" && new Date(current.updated_at).getTime() === expected!.getTime())) &&
          current?.ccb_approvals?.some((approval: { email: string }) => approval.email === email)) {
        return json({ changeRequest: current });
      }
      return json({ error: "This request changed. Refresh the register and review the latest version." }, { status: 409 });
    }

    if (body.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }

    if (body.status === "approved") {
      const [project] = await database.sql`SELECT ccb_enabled FROM projects WHERE id = ${existing.project_id}`;
      if (project?.ccb_enabled) {
        const reviewers = await database.sql`
          SELECT invited_email AS email FROM project_members WHERE project_id = ${existing.project_id} AND is_ccb_reviewer = true
        `;
        const approvals: { email: string }[] = Array.isArray(existing.ccb_approvals) ? existing.ccb_approvals : [];
        const approvedEmails = new Set(approvals.map((a) => a.email));
        const missing = reviewers.filter((r: any) => !approvedEmails.has(r.email));
        if (reviewers.length === 0) {
          return json({ error: "This project has CCB enabled but no reviewers assigned yet -- add at least one CCB reviewer in the Team section before approving." }, { status: 400 });
        }
        if (missing.length > 0) {
          return json({ error: `Waiting on CCB sign-off from: ${missing.map((r: any) => r.email).join(", ")}.` }, { status: 400 });
        }
      }
    }

    // v193 (Phase 5): description, reason, requested_by, decided_by,
    // schedule_impact_days, and budget_impact are set-or-clear -- an
    // explicit null clears, a value sets, an absent key leaves the
    // stored value alone. They rode COALESCE before (the M5 rider
    // pattern), so once typed they could never be removed.
    const hasDescription = "description" in body;
    const nextDescription: string | null = hasDescription ? (body.description ?? null) : null;
    const hasReason = "reason" in body;
    const nextReason: string | null = hasReason ? (body.reason ?? null) : null;
    const hasSchedule = "scheduleImpactDays" in body;
    const nextSchedule: number | null = hasSchedule ? (body.scheduleImpactDays ?? null) : null;
    const hasBudget = "budgetImpact" in body;
    const nextBudget: number | null = hasBudget ? (body.budgetImpact ?? null) : null;
    const hasRequestedBy = "requestedBy" in body;
    const nextRequestedBy: string | null = hasRequestedBy ? (body.requestedBy ?? null) : null;
    const hasDecidedBy = "decidedBy" in body;
    const nextDecidedBy: string | null = hasDecidedBy ? (body.decidedBy ?? null) : null;

    const hasDocuments = "supportingDocumentIds" in body;
    const documentIds = hasDocuments ? await projectDocumentIds(database, existing.project_id, body.supportingDocumentIds) : null;
    if (hasDocuments && !documentIds) return json({ error: "Choose available supporting files from this project." }, { status: 400 });

    const [changeRequest] = await database.sql`
      UPDATE change_requests SET
        title = COALESCE(${body.title ?? null}, title),
        description = CASE WHEN ${hasDescription} THEN ${nextDescription} ELSE description END,
        reason = CASE WHEN ${hasReason} THEN ${nextReason} ELSE reason END,
        schedule_impact_days = CASE WHEN ${hasSchedule} THEN ${nextSchedule} ELSE schedule_impact_days END,
        budget_impact = CASE WHEN ${hasBudget} THEN ${nextBudget} ELSE budget_impact END,
        status = COALESCE(${body.status ?? null}, status),
        requested_by = CASE WHEN ${hasRequestedBy} THEN ${nextRequestedBy} ELSE requested_by END,
        decided_by = CASE WHEN ${hasDecidedBy} THEN ${nextDecidedBy} ELSE decided_by END,
        supporting_document_ids = CASE WHEN ${hasDocuments} THEN ${JSON.stringify(documentIds)}::jsonb ELSE supporting_document_ids END,
        ccb_approvals = CASE WHEN ${(body.onlyIfProposed === true && !reviewing) || hasDocuments} THEN '[]'::jsonb ELSE ccb_approvals END,
        decided_at = CASE WHEN ${body.status ?? null} IN ('approved','rejected') THEN now() ELSE decided_at END,
        updated_at = now()
      WHERE id = ${id}
        AND (NOT ${body.onlyIfProposed === true || hasDocuments} OR (status = 'proposed' AND deleted_at IS NULL))
        AND (NOT ${reviewing} OR date_trunc('milliseconds', updated_at) = ${expected}::timestamptz)
      RETURNING id, title, description, reason, schedule_impact_days, budget_impact, status,
        requested_by, decided_by, created_at, updated_at, decided_at, ccb_approvals, supporting_document_ids
    `;

    if (!changeRequest) {
      return json({ error: "This request changed. Refresh the register and review the latest version." }, { status: 409 });
    }
    const summary = hasDocuments ? "Updated supporting files and proposal details." : diffSummary(existing, {
      title: body.title, description: hasDescription ? nextDescription : undefined, reason: hasReason ? nextReason : undefined,
      schedule_impact_days: hasSchedule ? nextSchedule : undefined, budget_impact: hasBudget ? nextBudget : undefined,
      status: body.status, requested_by: hasRequestedBy ? nextRequestedBy : undefined, decided_by: hasDecidedBy ? nextDecidedBy : undefined,
    }, CR_FIELDS);
    await logActivity(database, { projectId: existing.project_id, entityType: "change_request", entityId: id, entityTitle: changeRequest.title, action: "updated", summary });

    return json({ changeRequest });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, title FROM change_requests WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    await database.sql`UPDATE change_requests SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "change_request", entityId: id, entityTitle: existing.title, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/change-requests" };
