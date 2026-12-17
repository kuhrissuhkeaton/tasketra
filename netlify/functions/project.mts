import type { Config } from "@netlify/functions";
import crypto from "node:crypto";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { getVisibility, isProjectManager, projectAccessCondition } from "../lib/ownership.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";
import { isStage, STAGE_LABEL } from "../lib/stageChecklist.ts";
import { isProjectSize, isProjectApproach } from "../lib/projectSetup.ts";
import { sanitizeCharter } from "../lib/charter.ts";
import { sanitizeTolerances } from "../lib/tolerances.ts";

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });

  const database = db();

  // v219: a paused (read-only) workspace can view and export, never write.
  if (req.method !== "GET" && !(await canWrite(database, userId))) {
    return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  }
  // R6: the shared access fragment (ownership.ts) — one SQL shape for
  // "projects this user can see", parameterised by the access_mode flag
  // read once for this request. A fresh fragment per embedding.
  const accessMode = await getVisibility(database);
  const cond = () => projectAccessCondition(database, accessMode, userId);

  if (req.method === "GET") {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id query param required" }, { status: 400 });

    const [project] = await database.sql`
      SELECT p.id, p.name, p.description, p.created_at, p.owner_id, p.webhook_enabled,
        p.ccb_enabled, p.archived, p.deleted_at, p.roadmap_share_enabled, p.roadmap_share_token,
        p.closure_checklist, p.closure_notes, p.closed_at, p.stage, p.size, p.approach, p.show_all_tabs, p.extra_tabs, p.charter, p.tolerances, p.stage_gates,
        p.charter_original_document_id,
        (SELECT u.display_name FROM users u WHERE u.id = p.owner_id) AS owner_name,
        (p.owner_id = ${userId}) AS is_owner,
        (SELECT max(al.created_at) FROM activity_log al WHERE al.project_id = p.id) AS last_activity_at,
        ((SELECT count(*)::int FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL)
          + (SELECT count(*)::int FROM stakeholders s WHERE s.project_id = p.id AND s.deleted_at IS NULL)
          + (SELECT count(*)::int FROM risks r WHERE r.project_id = p.id AND r.deleted_at IS NULL)
          + (SELECT count(*)::int FROM issues i WHERE i.project_id = p.id AND i.deleted_at IS NULL)
          + (SELECT count(*)::int FROM decision_requests dr WHERE dr.project_id = p.id AND dr.deleted_at IS NULL)
          + (SELECT count(*)::int FROM documents d WHERE d.project_id = p.id AND d.deleted_at IS NULL)) AS content_count
      FROM projects p
      WHERE p.id = ${id}
        AND ${cond()}
    `;
    if (!project) return json({ error: "Not found" }, { status: 404 });
    // Whether this person may change the project's settings and charter:
    // the same rule PATCH enforces below, so a page can show Edit only to
    // the people the server will accept it from.
    project.can_manage = await isProjectManager(userId, id);
    return json({ project });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id is required" }, { status: 400 });
    if (!(await isProjectManager(userId, id))) return json({ error: "Not found" }, { status: 404 });

    if (body.restore) {
      await database.sql`UPDATE projects SET archived = false, deleted_at = NULL WHERE id = ${id}`;
      const [project] = await database.sql`
        SELECT id, name, description, created_at, owner_id, webhook_enabled, ccb_enabled, archived, deleted_at,
          closure_checklist, closure_notes, closed_at
        FROM projects WHERE id = ${id}
      `;
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "restored" });
      return json({ project });
    }

    // v228.1: deleting the charter is its own explicit action, not a field
    // update -- an ordinary PATCH with charter: null stays a 400. The
    // charter is a JSONB object on the project with no row of its own, so
    // the project holds it in trashed_charter (an envelope: the charter
    // itself, its original file's id, and its sponsor decision's id when
    // that decision was already answered) until it is restored or the
    // Trash is emptied. The original file is a normal document: it is
    // soft-deleted alongside the charter and restored with it.
    if (body.deleteCharter) {
      const [project] = await database.sql`
        SELECT name, charter, charter_original_document_id, charter_decision_id, charter_deleted_at
        FROM projects WHERE id = ${id}
      `;
      if (!project) return json({ error: "Not found" }, { status: 404 });
      const current = sanitizeCharter(project.charter) ?? {};
      // A charter exists once it has any field written — or an original
      // file attached (the upload door's PDF-only charter has no fields).
      if (Object.keys(current).length === 0 && !project.charter_original_document_id && !project.charter_decision_id) {
        return json({ error: "There's no charter to delete." }, { status: 400 });
      }
      if (project.charter_deleted_at) {
        return json({ error: "A deleted charter is already waiting in the Trash. Restore it, or empty the Trash, before deleting this one." }, { status: 400 });
      }

      // Approval: a request still waiting on the sponsor is withdrawn --
      // its decision is soft-deleted, so the public link stops working at
      // once, and the link is NOT carried into the envelope: restoring
      // the charter never resurrects a request, the PM asks again. A
      // decision the sponsor already answered is history, not a request:
      // the row stays in Decisions untouched and its id rides in the
      // envelope, so a restored charter shows its recorded answer again.
      let carriedDecisionId: string | null = null;
      if (project.charter_decision_id) {
        const [decision] = await database.sql`
          SELECT id, status FROM decision_requests WHERE id = ${project.charter_decision_id} AND deleted_at IS NULL
        `;
        if (decision) {
          if (decision.status === "resolved") {
            carriedDecisionId = decision.id as string;
          } else {
            await database.sql`UPDATE decision_requests SET deleted_at = now() WHERE id = ${decision.id}`;
            await logActivity(database, { projectId: id, entityType: "decision", entityId: decision.id as string, entityTitle: null, action: "deleted", summary: "charter approval request withdrawn" });
          }
        }
      }

      const envelope = {
        charter: current,
        original_document_id: (project.charter_original_document_id as string | null) ?? null,
        decision_id: carriedDecisionId,
      };
      await database.sql`
        UPDATE projects SET
          trashed_charter = ${JSON.stringify(envelope)}::jsonb,
          charter_deleted_at = now(),
          charter = '{}'::jsonb,
          charter_original_document_id = NULL,
          charter_decision_id = NULL
        WHERE id = ${id}
      `;
      if (envelope.original_document_id) {
        await database.sql`UPDATE documents SET deleted_at = now() WHERE id = ${envelope.original_document_id} AND deleted_at IS NULL`;
      }
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "deleted", summary: "charter deleted" });
      return json({ ok: true });
    }

    // v228.1: restoring the charter from the Trash. The envelope comes
    // back whole -- every field, the original file (restored and
    // re-linked), and an answered sponsor decision re-links so its answer
    // shows again. A charter written in the meantime is never overwritten:
    // restoring over a live charter is refused, in plain words.
    if (body.restoreCharter) {
      const [project] = await database.sql`
        SELECT name, charter, charter_original_document_id, trashed_charter, charter_deleted_at FROM projects WHERE id = ${id}
      `;
      if (!project) return json({ error: "Not found" }, { status: 404 });
      const held = (project.trashed_charter ?? null) as {
        charter?: unknown; original_document_id?: string | null; decision_id?: string | null;
      } | null;
      const heldCharter = held ? sanitizeCharter(held.charter) : null;
      if (!project.charter_deleted_at || !held || !heldCharter) {
        return json({ error: "There's no deleted charter to restore." }, { status: 400 });
      }
      const current = sanitizeCharter(project.charter);
      if ((current && Object.keys(current).length > 0) || project.charter_original_document_id) {
        return json({ error: "This project has a charter again, so the deleted one can't be restored over it. Empty the Trash to let the deleted one go for good." }, { status: 400 });
      }

      // The original file comes back with the charter — unless it was
      // permanently deleted from the Trash in the meantime, in which case
      // the charter restores without it rather than failing.
      let originalId: string | null = null;
      if (held.original_document_id) {
        const [doc] = await database.sql`
          SELECT id, deleted_at FROM documents WHERE id = ${held.original_document_id} AND project_id = ${id}
        `;
        if (doc) {
          originalId = doc.id as string;
          if (doc.deleted_at) {
            await database.sql`UPDATE documents SET deleted_at = NULL WHERE id = ${doc.id}`;
          }
        }
      }
      let decisionId: string | null = null;
      if (held.decision_id) {
        const [decision] = await database.sql`
          SELECT id FROM decision_requests WHERE id = ${held.decision_id} AND deleted_at IS NULL
        `;
        if (decision) decisionId = decision.id as string;
      }

      const [restored] = await database.sql`
        UPDATE projects SET
          charter = ${JSON.stringify(heldCharter)}::jsonb,
          charter_original_document_id = ${originalId},
          charter_decision_id = ${decisionId},
          trashed_charter = NULL,
          charter_deleted_at = NULL
        WHERE id = ${id}
        RETURNING id, name, description, created_at, owner_id, webhook_enabled, ccb_enabled, archived, deleted_at,
          roadmap_share_enabled, roadmap_share_token, closure_checklist, closure_notes, closed_at, stage,
          size, approach, show_all_tabs, extra_tabs, charter, tolerances, stage_gates, charter_original_document_id
      `;
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "restored", summary: "charter restored" });
      return json({ project: restored });
    }

    // Closure is its own pair of explicit actions rather than an ordinary
    // field update, same reasoning as restore above -- "close" and "reopen"
    // are discrete events worth their own audit-log entries, not something
    // that should also happen as a side effect of an unrelated field patch.
    if (body.closeProject || body.reopenProject) {
      const [project] = await database.sql`
        UPDATE projects SET closed_at = ${body.closeProject ? new Date() : null}
        WHERE id = ${id}
          AND (NOT ${Boolean(body.closeProject)} OR closed_at IS NOT NULL OR NOT EXISTS (
            SELECT 1 FROM quality_items q
            WHERE q.project_id = ${id} AND q.required_for_close AND q.deleted_at IS NULL AND q.status <> 'passed'
              AND NOT EXISTS (
                SELECT 1 FROM quality_exceptions e
                WHERE e.quality_item_id = q.id AND e.check_updated_at = q.updated_at AND e.status = 'approved'
              )
          ))
        RETURNING id, name, description, created_at, owner_id, webhook_enabled, ccb_enabled, archived, deleted_at,
          closure_checklist, closure_notes, closed_at
      `;
      if (!project) return json({ error: "Required quality checks need a pass or an approved exception before closure." }, { status: 409 });
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "updated", summary: body.closeProject ? "project marked closed" : "project reopened" });
      return json({ project });
    }

    // Regenerating rotates the token (invalidating any previously shared
    // link) without touching roadmap_share_enabled -- the owner can rotate
    // a link and re-share it, or rotate one that's currently off, in one step.
    if (body.regenerateRoadmapToken) {
      const token = crypto.randomBytes(24).toString("base64url");
      const [project] = await database.sql`
        UPDATE projects SET roadmap_share_token = ${token} WHERE id = ${id}
        RETURNING id, roadmap_share_token, roadmap_share_enabled
      `;
      return json({ project });
    }

    const hasName = typeof body?.name === "string";
    const hasDescription = typeof body?.description === "string";
    const hasWebhook = typeof body?.webhook_enabled === "boolean";
    const hasCcb = typeof body?.ccb_enabled === "boolean";
    const hasRoadmapShare = typeof body?.roadmap_share_enabled === "boolean";
    // The frontend always sends the whole checklist object (a small fixed
    // set of keys) rather than one key at a time, so this replaces it
    // wholesale -- simpler than merging partial JSONB in SQL, and there's
    // no concurrent-editor scenario here worth guarding against (closure is
    // a one-person, one-sitting task in practice).
    const hasClosureChecklist = body?.closureChecklist !== undefined && body?.closureChecklist !== null && typeof body.closureChecklist === "object";
    const hasClosureNotes = typeof body?.closureNotes === "string";
    const hasSize = body?.size !== undefined;
    const hasApproach = body?.approach !== undefined;
    const hasShowAllTabs = typeof body?.show_all_tabs === "boolean";
    // v171 grow-in-place: extra_tabs is a JSON array of tab ids stored as
    // text. Validate it here the way size/approach are validated: a string
    // that parses to an array of known tab ids, nothing else.
    const KNOWN_TAB_IDS = new Set(["home", "roadmap", "tasks", "charter", "okrs", "issues", "risks", "assumptions", "dependencies", "quality", "compliance", "budget", "meetings", "documents", "stakeholders", "decisions", "team", "raci", "procurement", "comms", "closure", "report", "templates", "export", "connections", "trash"]);
    const hasExtraTabs = typeof body?.extra_tabs === "string";
    if (hasExtraTabs) {
      let parsed: unknown = null;
      try { parsed = JSON.parse(body.extra_tabs); } catch { parsed = null; }
      if (!Array.isArray(parsed) || parsed.length > 26 || !parsed.every((x) => typeof x === "string" && KNOWN_TAB_IDS.has(x))) {
        return json({ error: "extra_tabs must be a JSON array of tab ids." }, { status: 400 });
      }
    }
    const hasStageGates = typeof body?.stage_gates === "boolean";
    if (hasSize && !isProjectSize(body.size)) {
      return json({ error: "size must be one of light, standard, full." }, { status: 400 });
    }
    if (hasApproach && !isProjectApproach(body.approach)) {
      return json({ error: "approach must be one of predictive, hybrid, agile." }, { status: 400 });
    }
    const charter = body?.charter !== undefined ? sanitizeCharter(body.charter) : null;
    const hasCharter = body?.charter !== undefined;
    if (hasCharter && !charter) {
      return json({ error: "charter must be an object." }, { status: 400 });
    }
    // v228: the charter's copy-of-record pointer. A string attaches a
    // document that already lives in this project's Documents; null
    // detaches it. The document row itself is never touched here, so the
    // file follows the project (and its Trash) exactly as any document does.
    const hasCharterOriginal = body?.charterOriginalDocumentId !== undefined;
    const charterOriginalId: string | null = hasCharterOriginal ? (body.charterOriginalDocumentId ?? null) : null;
    if (hasCharterOriginal && charterOriginalId !== null) {
      if (typeof charterOriginalId !== "string") {
        return json({ error: "charterOriginalDocumentId must be a document id or null." }, { status: 400 });
      }
      const [doc] = await database.sql`
        SELECT id FROM documents WHERE id = ${charterOriginalId} AND project_id = ${id} AND deleted_at IS NULL
      `;
      if (!doc) {
        return json({ error: "That file isn't in this project's documents." }, { status: 400 });
      }
    }
    const hasTolerances = body?.tolerances !== undefined;
    const tolerances = hasTolerances ? sanitizeTolerances(body.tolerances) : null;
    if (hasTolerances && !tolerances) {
      return json({ error: "tolerances must be an object." }, { status: 400 });
    }
    const hasStage = body?.stage !== undefined;
    if (hasStage && !isStage(body.stage)) {
      return json({ error: "stage must be one of initiate, plan, execute, close." }, { status: 400 });
    }

    if (hasName && !body.name.trim()) {
      return json({ error: "Project name can't be empty." }, { status: 400 });
    }
    if (!hasName && !hasDescription && !hasWebhook && !hasCcb && !hasRoadmapShare && !hasClosureChecklist && !hasClosureNotes && !hasStage && !hasSize && !hasApproach && !hasShowAllTabs && !hasExtraTabs && !hasCharter && !hasTolerances && !hasStageGates && !hasCharterOriginal) {
      return json({ error: "Nothing to update." }, { status: 400 });
    }

    // Turning sharing on for the first time needs a token to share -- generate
    // one right here if this project has never had one, rather than making
    // the frontend call regenerateRoadmapToken first.
    let newShareToken: string | null = null;
    if (hasRoadmapShare && body.roadmap_share_enabled) {
      const [existing] = await database.sql`SELECT roadmap_share_token FROM projects WHERE id = ${id}`;
      if (!existing?.roadmap_share_token) newShareToken = crypto.randomBytes(24).toString("base64url");
    }

    // Capture the stage before the update so the activity log can say where
    // the project came FROM, and call out any stage that was skipped over.
    let prevStage: string | null = null;
    if (hasStage) {
      const [prev] = await database.sql`SELECT stage FROM projects WHERE id = ${id}`;
      prevStage = (prev?.stage as string | undefined) ?? null;
    }

    const [project] = await database.sql`
      UPDATE projects SET
        name = COALESCE(${hasName ? body.name.trim() : null}, name),
        description = CASE WHEN ${hasDescription} THEN ${hasDescription ? body.description : null} ELSE description END,
        webhook_enabled = COALESCE(${hasWebhook ? body.webhook_enabled : null}, webhook_enabled),
        ccb_enabled = COALESCE(${hasCcb ? body.ccb_enabled : null}, ccb_enabled),
        roadmap_share_enabled = COALESCE(${hasRoadmapShare ? body.roadmap_share_enabled : null}, roadmap_share_enabled),
        roadmap_share_token = COALESCE(${newShareToken}, roadmap_share_token),
        closure_checklist = CASE WHEN ${hasClosureChecklist} THEN ${hasClosureChecklist ? JSON.stringify(body.closureChecklist) : null}::jsonb ELSE closure_checklist END,
        closure_notes = COALESCE(${hasClosureNotes ? body.closureNotes : null}, closure_notes),
        stage = COALESCE(${hasStage ? body.stage : null}, stage),
        size = COALESCE(${hasSize ? body.size : null}, size),
        approach = COALESCE(${hasApproach ? body.approach : null}, approach),
        show_all_tabs = COALESCE(${hasShowAllTabs ? body.show_all_tabs : null}, show_all_tabs),
        extra_tabs = COALESCE(${hasExtraTabs ? body.extra_tabs : null}, extra_tabs),
        stage_gates = COALESCE(${hasStageGates ? body.stage_gates : null}, stage_gates),
        charter = CASE WHEN ${hasCharter} THEN ${hasCharter ? JSON.stringify(charter) : null}::jsonb ELSE charter END,
        charter_original_document_id = CASE WHEN ${hasCharterOriginal} THEN ${charterOriginalId} ELSE charter_original_document_id END,
        tolerances = CASE WHEN ${hasTolerances} THEN ${hasTolerances ? JSON.stringify(tolerances) : null}::jsonb ELSE tolerances END
      WHERE id = ${id}
      RETURNING id, name, description, created_at, owner_id, webhook_enabled, ccb_enabled, archived, deleted_at,
        roadmap_share_enabled, roadmap_share_token, closure_checklist, closure_notes, closed_at, stage,
        size, approach, show_all_tabs, extra_tabs, charter, tolerances, stage_gates, charter_original_document_id
    `;

    if (hasStage) {
      const order = ["initiate", "plan", "execute", "close"];
      const from = prevStage ?? "initiate";
      const to = body.stage as string;
      const skipped = order.slice(order.indexOf(from) + 1, order.indexOf(to));
      const skipNote = skipped.length > 0
        ? ` (skipped ${skipped.map((s) => STAGE_LABEL[s as keyof typeof STAGE_LABEL]).join(", ")})`
        : "";
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "updated", summary: `stage changed from ${STAGE_LABEL[from as keyof typeof STAGE_LABEL]} to ${STAGE_LABEL[to as keyof typeof STAGE_LABEL]}${skipNote}` });
    }

    if (hasSize || hasApproach || hasShowAllTabs || hasStageGates) {
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "updated", summary: "project setup changed" });
    }

    if (hasTolerances) {
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "updated", summary: "escalation thresholds updated" });
    }

    if (hasCharter) {
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "updated", summary: "charter updated" });
    }

    if (hasCharterOriginal) {
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "updated", summary: charterOriginalId ? "charter original file attached" : "charter original file removed" });
    }

    if (hasName || hasDescription) {
      await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: project.name, action: "updated", summary: "project details updated" });
    }

    return json({ project });
  }

  if (req.method === "DELETE") {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    if (!(await isProjectManager(userId, id))) return json({ error: "Not found" }, { status: 404 });

    const [existing] = await database.sql`SELECT name FROM projects WHERE id = ${id}`;
    await database.sql`UPDATE projects SET archived = true, deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: id, entityType: "project", entityId: id, entityTitle: existing?.name || null, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/project" };
