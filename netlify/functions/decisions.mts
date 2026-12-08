import type { Config } from "@netlify/functions";
import crypto from "node:crypto";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { decisionChangeAction, refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";

// Decisions were write-once until wave 2 of the correction-paths work
// (M1/M2): a typo meant delete-and-recreate, a new public link, and any
// responses discarded. Now an OPEN request can be edited in place (PATCH
// action "edit" -- the public token never changes), a stray or duplicate
// response can be removed while the request is open (DELETE with a
// recordId -- soft delete, see the migration), and a resolved request can
// be reopened (PATCH action "reopen"), which clears the confirmation and
// makes it editable and answerable again. The one hard rule the edit
// carries: an option whose text already has a live response cannot be
// removed or renamed, because responses store the chosen option as text --
// every collected response must keep pointing at a real ballot choice.
//
// v151 (Part D, Option 1): public responses COLLECT as responses -- they no
// longer resolve the request. The owner confirms one response as the
// outcome (PATCH action "confirm"), or records an outcome directly; only
// that flips status to 'resolved'. A request's OUTCOME record is the one
// with confirmed_at set -- or, for decisions resolved before v151 (exactly
// one record, never confirmed), that single record. The OUTCOME predicate
// below is repeated wherever a reader needs the outcome
// (decision-public, charter-approval, stage-gate, weekly-report).

// Redesign (Meetings, R30): one sentence, like a task title.
const MAX_MEETING_DECISION = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A live (not deleted) meeting of this project. */
async function meetingInProject(database: any, meetingId: unknown, projectId: string): Promise<boolean> {
  if (typeof meetingId !== "string" || !UUID.test(meetingId)) return false;
  const [m] = await database.sql`SELECT 1 FROM meetings WHERE id = ${meetingId} AND project_id = ${projectId} AND deleted_at IS NULL`;
  return Boolean(m);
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

    const decisions = await database.sql`
      SELECT dr.id, dr.title, dr.context, dr.notes, dr.options, dr.deadline, dr.public_token, dr.status, dr.created_at,
        dr.owner_stakeholder_id,
        -- Redesign (Meetings, R30): the meeting where it was decided, if any.
        -- A meeting in the Trash resolves to NULL, like a deleted owner.
        (SELECT json_build_object('id', m.id, 'title', m.title, 'date', to_char(m.meeting_date, 'YYYY-MM-DD'))
           FROM meetings m
           WHERE m.id = dr.meeting_id AND m.deleted_at IS NULL) AS meeting,
        -- v162 (F-11): the accountable owner -- a stakeholder or role --
        -- resolved like the recipients below. A soft-deleted stakeholder
        -- resolves to NULL: the owner is gone, so the request reads as
        -- unowned rather than naming someone in the Trash.
        (SELECT json_build_object('id', s.id, 'name', s.name, 'role', s.role)
           FROM stakeholders s
           WHERE s.id = dr.owner_stakeholder_id AND s.deleted_at IS NULL) AS owner,
        outcome.chosen_option, outcome.responder_name, outcome.responded_at, outcome.confirmed_at AS outcome_confirmed_at,
        COALESCE(
          (SELECT json_agg(json_build_object(
              'id', rec.id, 'chosen_option', rec.chosen_option, 'responder_name', rec.responder_name,
              'responded_at', rec.responded_at, 'confirmed_at', rec.confirmed_at
            ) ORDER BY rec.responded_at ASC)
             FROM decision_records rec
             WHERE rec.decision_request_id = dr.id AND rec.deleted_at IS NULL),
          '[]'
        ) AS records,
        COALESCE(
          (SELECT json_agg(json_build_object('id', s.id, 'name', s.name))
             FROM decision_request_recipients rr
             JOIN stakeholders s ON s.id = rr.stakeholder_id
             WHERE rr.decision_request_id = dr.id),
          '[]'
        ) AS recipients
      FROM decision_requests dr
      LEFT JOIN LATERAL (
        SELECT rec.chosen_option, rec.responder_name, rec.responded_at, rec.confirmed_at
        FROM decision_records rec
        WHERE rec.decision_request_id = dr.id
          AND rec.deleted_at IS NULL
          AND (rec.confirmed_at IS NOT NULL
               OR (dr.status = 'resolved' AND NOT EXISTS (
                     SELECT 1 FROM decision_records c
                     WHERE c.decision_request_id = dr.id AND c.confirmed_at IS NOT NULL AND c.deleted_at IS NULL)))
        ORDER BY rec.confirmed_at DESC NULLS LAST, rec.responded_at DESC
        LIMIT 1
      ) outcome ON true
      WHERE dr.project_id = ${projectId} AND dr.deleted_at IS NULL
      ORDER BY dr.created_at DESC
    `;
    return json({ decisions });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;

    // Redesign (Meetings, R30): a decision made in a meeting, written as one
    // sentence ("Steering committee will meet on Thursdays"). It is saved
    // already decided, with that sentence as its outcome, recorded under the
    // name of the person who wrote it down, and linked to the meeting.
    if (body?.meetingId !== undefined && body?.decided !== undefined) {
      const decided = typeof body.decided === "string" ? body.decided.trim().replace(/\s+/g, " ") : "";
      if (!decided) return json({ error: "Write what was decided, in one sentence." }, { status: 400 });
      if (decided.length > MAX_MEETING_DECISION) {
        return json({ error: `Keep it to ${MAX_MEETING_DECISION} characters. Put the detail in the meeting notes.` }, { status: 400 });
      }
      if (!projectId || !(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
      { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }
      if (!(await meetingInProject(database, body.meetingId, projectId))) {
        return json({ error: "That meeting was not found. It may have been deleted." }, { status: 404 });
      }
      const [me] = await database.sql`
        SELECT COALESCE(NULLIF(TRIM(display_name), ''), email) AS name FROM users WHERE id = ${userId}
      `;
      const [decision] = await database.sql`
        INSERT INTO decision_requests (project_id, title, options, public_token, status, meeting_id)
        VALUES (${projectId}, ${decided}, ${JSON.stringify([decided])}, ${crypto.randomBytes(24).toString("base64url")}, 'resolved', ${body.meetingId})
        RETURNING id, title, status, created_at, meeting_id
      `;
      await database.sql`
        INSERT INTO decision_records (decision_request_id, chosen_option, responder_name, confirmed_at)
        VALUES (${decision.id}, ${decided}, ${me?.name ?? "Project owner"}, now())
      `;
      await logActivity(database, {
        projectId, entityType: "decision", entityId: decision.id, entityTitle: decided,
        action: "created", summary: "Decision recorded in a meeting",
      });
      return json({ decision }, { status: 201 });
    }

    const title = (body?.title || "").trim();
    const options: string[] = Array.isArray(body?.options) ? body.options.filter(Boolean) : [];
    const recipientIds: string[] = Array.isArray(body?.stakeholderIds) ? body.stakeholderIds : [];

    if (!projectId || !title || options.length < 2) {
      return json({ error: "projectId, title, and at least two options are required." }, { status: 400 });
    }
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    // v162 (F-11): the optional accountable owner -- one stakeholder or
    // role -- must be a live stakeholder of this project, the same rule
    // tasks apply to their stakeholder owner. Recipients keep their
    // existing unchecked insert below; the owner is a single named
    // reference, so it is validated like one.
    const ownerStakeholderId = body?.ownerStakeholderId || null;
    if (ownerStakeholderId) {
      const [owner] = await database.sql`
        SELECT project_id FROM stakeholders WHERE id = ${ownerStakeholderId} AND deleted_at IS NULL
      `;
      if (!owner || owner.project_id !== projectId) {
        return json({ error: "Stakeholder not found in this project." }, { status: 400 });
      }
    }

    const publicToken = crypto.randomBytes(24).toString("base64url");

    const [decision] = await database.sql`
      INSERT INTO decision_requests (project_id, title, context, options, deadline, public_token, owner_stakeholder_id)
      VALUES (${projectId}, ${title}, ${body?.context || null}, ${JSON.stringify(options)}, ${body?.deadline || null}, ${publicToken}, ${ownerStakeholderId})
      RETURNING id, title, context, options, deadline, public_token, status, created_at, owner_stakeholder_id
    `;

    for (const stakeholderId of recipientIds) {
      await database.sql`
        INSERT INTO decision_request_recipients (decision_request_id, stakeholder_id)
        VALUES (${decision.id}, ${stakeholderId})
      `;
    }

    await logActivity(database, { projectId, entityType: "decision", entityId: decision.id, entityTitle: decision.title, action: "created" });
    return json({ decision, shareUrl: `/d/${publicToken}` }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, title, context, options, deadline, status, owner_stakeholder_id, deleted_at FROM decision_requests WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, decisionChangeAction(body?.action)); if (refused) return refused; }

    // v151 (Part D, Option 1): the owner confirms the outcome. Either an
    // existing response is confirmed (recordId), or the owner records an
    // outcome directly (chosenOption, one of the request's options, stored
    // as a response under the owner's own name). Only this resolves the
    // request.
    if (body?.action === "confirm") {
      if (existing.deleted_at) return json({ error: "Not found" }, { status: 404 });
      if (existing.status === "resolved") {
        return json({ error: "This decision has already been decided." }, { status: 409 });
      }
      // Redesign (Meetings, R30): settled at a meeting -- the same confirm,
      // plus the link. Checked before anything is written.
      const meetingId = body?.meetingId ?? null;
      if (meetingId !== null && !(await meetingInProject(database, meetingId, existing.project_id))) {
        return json({ error: "That meeting was not found. It may have been deleted." }, { status: 404 });
      }
      let outcomeOption: string | null = null;
      if (body?.recordId) {
        const [record] = await database.sql`
          SELECT id, chosen_option FROM decision_records
          WHERE id = ${body.recordId} AND decision_request_id = ${id} AND deleted_at IS NULL
        `;
        if (!record) return json({ error: "That response was not found." }, { status: 404 });
        await database.sql`UPDATE decision_records SET confirmed_at = now() WHERE id = ${record.id}`;
        outcomeOption = record.chosen_option;
      } else if (typeof body?.chosenOption === "string" && body.chosenOption.trim()) {
        const chosen = body.chosenOption.trim();
        const validOptions: string[] = existing.options ?? [];
        if (!validOptions.includes(chosen)) {
          return json({ error: "That is not one of this decision's options." }, { status: 400 });
        }
        const [me] = await database.sql`
          SELECT COALESCE(NULLIF(TRIM(display_name), ''), email) AS name FROM users WHERE id = ${userId}
        `;
        await database.sql`
          INSERT INTO decision_records (decision_request_id, chosen_option, responder_name, confirmed_at)
          VALUES (${id}, ${chosen}, ${me?.name ?? "Project owner"}, now())
        `;
        outcomeOption = chosen;
      } else {
        return json({ error: "recordId or chosenOption is required to confirm a decision." }, { status: 400 });
      }
      await database.sql`UPDATE decision_requests SET status = 'resolved', meeting_id = ${meetingId} WHERE id = ${id}`;
      await logActivity(database, {
        projectId: existing.project_id, entityType: "decision", entityId: id, entityTitle: existing.title,
        action: "updated", summary: `Decision confirmed${meetingId ? " in a meeting" : ""}: ${outcomeOption}`,
      });
      return json({ ok: true });
    }

    // v206: private notes -- team-only working notes on a decision. This
    // updates ONLY the notes column, on an open OR a resolved decision
    // (notes are added after a decision too), and touches nothing else:
    // title, context, options, deadline, owner, recipients and status are
    // all left alone, so a resolved decision stays resolved. The note text
    // itself is never logged -- no activity entry is written here.
    if (body?.action === "notes") {
      if (existing.deleted_at) return json({ error: "Not found" }, { status: 404 });
      if (!("notes" in body)) return json({ error: "notes is required." }, { status: 400 });
      const nextNotes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null;
      await database.sql`UPDATE decision_requests SET notes = ${nextNotes} WHERE id = ${id}`;
      return json({ ok: true });
    }

    // Wave 2 (M1): edit an OPEN request in place -- title, context,
    // options, deadline, recipients, owner. The public token never
    // changes, so the link already sent out keeps working and shows the
    // edit live. A resolved request must be reopened first (below).
    if (body?.action === "edit") {
      if (existing.deleted_at) return json({ error: "Not found" }, { status: 404 });
      if (existing.status === "resolved") {
        return json({ error: "Reopen this decision before editing it." }, { status: 409 });
      }

      let nextTitle = existing.title as string;
      if ("title" in body) {
        nextTitle = (typeof body.title === "string" ? body.title : "").trim();
        if (!nextTitle) return json({ error: "A title is required." }, { status: 400 });
      }

      let nextOptions: string[] = existing.options ?? [];
      if ("options" in body) {
        nextOptions = Array.isArray(body.options)
          ? body.options.map((o: unknown) => (typeof o === "string" ? o.trim() : "")).filter(Boolean)
          : [];
        if (nextOptions.length < 2) {
          return json({ error: "At least two options are required." }, { status: 400 });
        }
        // Option freeze: responses store the chosen option as text, so an
        // option that already has a live response cannot be removed or
        // renamed -- the response would point at a choice that no longer
        // exists. Options nobody picked can change freely.
        const removed = (existing.options ?? []).filter((o: string) => !nextOptions.includes(o));
        if (removed.length) {
          const responded = await database.sql`
            SELECT DISTINCT chosen_option FROM decision_records
            WHERE decision_request_id = ${id} AND deleted_at IS NULL
          `;
          const respondedOptions = new Set(responded.map((r: any) => r.chosen_option));
          const frozen = removed.find((o: string) => respondedOptions.has(o));
          if (frozen) {
            return json({ error: `"${frozen}" already has a response, so it can't be removed or renamed. Remove that response first, or keep the option.` }, { status: 400 });
          }
        }
      }

      const nextContext = "context" in body ? (body.context || null) : existing.context;
      const nextDeadline = "deadline" in body ? (body.deadline || null) : existing.deadline;

      let nextOwnerId = existing.owner_stakeholder_id as string | null;
      if ("ownerStakeholderId" in body) {
        nextOwnerId = body.ownerStakeholderId || null;
        if (nextOwnerId) {
          const [owner] = await database.sql`
            SELECT project_id FROM stakeholders WHERE id = ${nextOwnerId} AND deleted_at IS NULL
          `;
          if (!owner || owner.project_id !== existing.project_id) {
            return json({ error: "Stakeholder not found in this project." }, { status: 400 });
          }
        }
      }

      await database.sql`
        UPDATE decision_requests SET
          title = ${nextTitle}, context = ${nextContext}, options = ${JSON.stringify(nextOptions)},
          deadline = ${nextDeadline}, owner_stakeholder_id = ${nextOwnerId}
        WHERE id = ${id}
      `;

      // Recipients are replaced wholesale, like the create form's Send-to
      // list. Responses already collected from someone no longer listed
      // are records and stay (removing a response is the DELETE below).
      let recipientsChanged = false;
      if (Array.isArray(body?.stakeholderIds)) {
        const current = await database.sql`
          SELECT stakeholder_id FROM decision_request_recipients WHERE decision_request_id = ${id}
        `;
        const currentIds = current.map((r: any) => r.stakeholder_id).sort();
        const nextIds = [...body.stakeholderIds].sort();
        recipientsChanged = JSON.stringify(currentIds) !== JSON.stringify(nextIds);
        if (recipientsChanged) {
          await database.sql`DELETE FROM decision_request_recipients WHERE decision_request_id = ${id}`;
          for (const stakeholderId of body.stakeholderIds) {
            await database.sql`
              INSERT INTO decision_request_recipients (decision_request_id, stakeholder_id)
              VALUES (${id}, ${stakeholderId})
            `;
          }
        }
      }

      const watched = diffSummary(
        { title: existing.title, context: existing.context, deadline: existing.deadline },
        {
          title: "title" in body ? nextTitle : undefined,
          context: "context" in body ? nextContext : undefined,
          deadline: "deadline" in body ? nextDeadline : undefined,
        },
        [
          { key: "title", label: "title" },
          { key: "context", label: "context" },
          { key: "deadline", label: "deadline" },
        ]
      );
      const extras: string[] = [];
      if (JSON.stringify(existing.options ?? []) !== JSON.stringify(nextOptions)) extras.push("options updated");
      if (recipientsChanged) extras.push("recipients updated");
      if (nextOwnerId !== existing.owner_stakeholder_id) extras.push("owner updated");
      const parts = [watched !== "details updated" ? watched : null, ...extras].filter(Boolean);
      await logActivity(database, {
        projectId: existing.project_id, entityType: "decision", entityId: id, entityTitle: nextTitle,
        action: "updated", summary: parts.length ? parts.join("; ") : "details updated",
      });
      return json({ ok: true });
    }

    // Wave 2 (M2): reopen a resolved request. The confirmation is cleared
    // (the confirmed record returns to being an ordinary response -- it is
    // NOT removed; the responder really made it) and the request goes back
    // to open under the same public link, answerable and editable again.
    if (body?.action === "reopen") {
      if (existing.deleted_at) return json({ error: "Not found" }, { status: 404 });
      if (existing.status !== "resolved") {
        return json({ error: "This decision is still open." }, { status: 409 });
      }
      await database.sql`
        UPDATE decision_records SET confirmed_at = NULL
        WHERE decision_request_id = ${id} AND confirmed_at IS NOT NULL
      `;
      // Redesign (Meetings, R30): no longer decided at that meeting either.
      await database.sql`UPDATE decision_requests SET status = 'open', meeting_id = NULL WHERE id = ${id}`;
      await logActivity(database, {
        projectId: existing.project_id, entityType: "decision", entityId: id, entityTitle: existing.title,
        action: "updated", summary: "Decision reopened: the confirmed outcome was cleared",
      });
      return json({ ok: true });
    }

    // v175: "Stop sharing." The owner rotates the public token: the old
    // link dies immediately and the decision gets a fresh one, the same
    // one-action revoke-and-regenerate the share_links system uses. A
    // value update on the existing column -- no schema change.
    if (body?.action === "rotate-share") {
      if (existing.deleted_at) return json({ error: "Not found" }, { status: 404 });
      const publicToken = crypto.randomBytes(24).toString("base64url");
      await database.sql`UPDATE decision_requests SET public_token = ${publicToken} WHERE id = ${id}`;
      await logActivity(database, {
        projectId: existing.project_id, entityType: "decision", entityId: id, entityTitle: existing.title,
        action: "updated", summary: "Decision share link replaced: the old link stopped working",
      });
      return json({ ok: true, public_token: publicToken, shareUrl: `/d/${publicToken}` });
    }

    if (!body?.restore) return json({ error: "id and restore are required." }, { status: 400 });
    await database.sql`UPDATE decision_requests SET deleted_at = NULL WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "decision", entityId: id, entityTitle: existing.title, action: "restored" });
    return json({ ok: true });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, title, status, deleted_at FROM decision_requests WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    // Wave 2 (M2): with a recordId, this deletes ONE response, not the
    // decision -- the fix for a stray click or a duplicate response. Only
    // while the request is open: a confirmed record exists only on a
    // resolved request, so a confirmation can never be deleted out from
    // under the outcome (reopen first, then remove). Soft delete: the row
    // survives for the record, every reader excludes it, it does not go
    // to Trash, and the removal is activity-logged with who answered what.
    const recordId = url.searchParams.get("recordId");
    if (recordId) {
      if (existing.deleted_at) return json({ error: "Not found" }, { status: 404 });
      if (existing.status !== "open") {
        return json({ error: "Responses can only be removed while the decision is open. Reopen it first." }, { status: 409 });
      }
      const [record] = await database.sql`
        SELECT id, chosen_option, responder_name FROM decision_records
        WHERE id = ${recordId} AND decision_request_id = ${id} AND deleted_at IS NULL
      `;
      if (!record) return json({ error: "That response was not found." }, { status: 404 });
      await database.sql`UPDATE decision_records SET deleted_at = now() WHERE id = ${recordId}`;
      await logActivity(database, {
        projectId: existing.project_id, entityType: "decision", entityId: id, entityTitle: existing.title,
        action: "updated", summary: `Response removed: ${record.responder_name} answered "${record.chosen_option}"`,
      });
      return json({ ok: true });
    }

    await database.sql`UPDATE decision_requests SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "decision", entityId: id, entityTitle: existing.title, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/decisions" };
