import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { getVisibility, hasProjectAccess, projectAccessCondition } from "../lib/ownership.ts";
import { refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";

const VALID_TYPES = ["kickoff", "status", "steering", "retro", "ccb_review", "other"];
const MEETING_FIELDS = [
  { key: "title", label: "title" },
  { key: "meeting_type", label: "type" },
  { key: "meeting_date", label: "date" },
  { key: "attendees", label: "attendees" },
  { key: "notes", label: "notes" },
];

function cleanAgenda(value: unknown) {
  if (!Array.isArray(value) || value.length > 30) return null;
  const ids = new Set<string>();
  const items = [];
  for (const item of value) {
    if (!item || typeof item.id !== "string" || item.id.length > 80 || !item.id.trim() || ids.has(item.id) ||
        typeof item.text !== "string" || !item.text.trim() || item.text.trim().length > 250 ||
        (item.minutes !== null && (!Number.isInteger(item.minutes) || item.minutes < 1 || item.minutes > 480))) {
      return null;
    }
    ids.add(item.id);
    items.push({ id: item.id, text: item.text.trim(), minutes: item.minutes });
  }
  return items;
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
    if (url.searchParams.get("agenda") === "1") {
      const from = url.searchParams.get("from") ?? "";
      const day = new Date(from);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || from.startsWith("0000") ||
          !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== from) {
        return json({ error: "A valid agenda start date is required." }, { status: 400 });
      }
      const visibility = await getVisibility(database);
      const rows = await database.sql`
        SELECT p.id AS project_id, p.name AS project_name, m.id, m.title, m.meeting_type, m.meeting_date,
          m.action_items
        FROM projects p
        LEFT JOIN meetings m ON m.project_id = p.id AND m.deleted_at IS NULL
          AND (m.meeting_date >= ${from}::date OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.action_items) = 'array' THEN m.action_items ELSE '[]'::jsonb END) AS action
            WHERE action->>'done' IS DISTINCT FROM 'true' AND NULLIF(btrim(action->>'text'), '') IS NOT NULL
          ))
        WHERE p.archived = false AND p.deleted_at IS NULL AND p.closed_at IS NULL
          AND ${projectAccessCondition(database, visibility, userId)}
        ORDER BY p.name, p.id, m.meeting_date NULLS LAST, m.title, m.id
      `;
      const projects = new Map<string, { id: string; name: string }>();
      const meetings = [];
      for (const { project_id, project_name, ...meeting } of rows) {
        const id = String(project_id);
        projects.set(id, { id, name: String(project_name) });
        if (meeting.id) meetings.push({ ...meeting, project_id: id });
      }
      return json({ projects: [...projects.values()], meetings });
    }
    const projectId = url.searchParams.get("projectId");
    if (!projectId) return json({ error: "projectId required" }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });

    const meetings = await database.sql`
      SELECT id, title, meeting_type, meeting_date, attendees, notes, action_items, agenda_items, created_by, created_at, updated_at
      FROM meetings WHERE project_id = ${projectId} AND deleted_at IS NULL
      ORDER BY meeting_date DESC NULLS LAST, created_at DESC
    `;
    return json({ meetings });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const title = (body?.title || "").trim();
    if (!projectId || !title) return json({ error: "projectId and title are required." }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    const meetingType = VALID_TYPES.includes(body?.meetingType) ? body.meetingType : "other";

    const [meeting] = await database.sql`
      INSERT INTO meetings (project_id, title, meeting_type, meeting_date, attendees, notes, action_items, created_by)
      VALUES (
        ${projectId}, ${title}, ${meetingType}, ${body?.meetingDate || null},
        ${body?.attendees || null}, ${body?.notes || null},
        ${JSON.stringify(Array.isArray(body?.actionItems) ? body.actionItems : [])},
        ${body?.createdBy || null}
      )
      RETURNING id, title, meeting_type, meeting_date, attendees, notes, action_items, agenda_items, created_by, created_at, updated_at
    `;
    await logActivity(database, { projectId, entityType: "meeting", entityId: meeting.id, entityTitle: meeting.title, action: "created" });
    return json({ meeting }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM meetings WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    if (body.restore) {
      await database.sql`UPDATE meetings SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, { projectId: existing.project_id, entityType: "meeting", entityId: id, entityTitle: existing.title, action: "restored" });
      return json({ ok: true });
    }

    if (body.meetingType && !VALID_TYPES.includes(body.meetingType)) {
      return json({ error: "Invalid meeting type." }, { status: 400 });
    }

    // v199: meeting_date, attendees and notes are set-or-clear by key
    // presence (the Wave 2 M5 rule the other registers already follow):
    // an absent key leaves the stored value alone, an explicit null
    // clears it. Before this they were COALESCE-only, so once set they
    // could never be cleared through the API. title, meeting_type and
    // action_items stay COALESCE -- required / enum / wholesale-array
    // fields, never cleared this way.
    const hasDate = "meetingDate" in body;
    const hasAttendees = "attendees" in body;
    const hasNotes = "notes" in body;
    const hasAgenda = "agendaItems" in body;
    const agenda = hasAgenda ? cleanAgenda(body.agendaItems) : null;
    const expectedAgenda = hasAgenda ? cleanAgenda(body.expectedAgendaItems) : null;
    if (hasAgenda && (!agenda || !expectedAgenda)) {
      return json({ error: "Check the agenda items and their durations before saving." }, { status: 400 });
    }

    const [meeting] = await database.sql`
      UPDATE meetings SET
        title = COALESCE(${body.title ?? null}, title),
        meeting_type = COALESCE(${body.meetingType ?? null}, meeting_type),
        meeting_date = CASE WHEN ${hasDate} THEN ${body.meetingDate ?? null} ELSE meeting_date END,
        attendees = CASE WHEN ${hasAttendees} THEN ${body.attendees ?? null} ELSE attendees END,
        notes = CASE WHEN ${hasNotes} THEN ${body.notes ?? null} ELSE notes END,
        action_items = COALESCE(${body.actionItems !== undefined ? JSON.stringify(body.actionItems) : null}, action_items),
        agenda_items = CASE WHEN ${hasAgenda} THEN ${JSON.stringify(agenda)}::jsonb ELSE agenda_items END,
        updated_at = now()
      WHERE id = ${id}
        AND (NOT ${hasAgenda} OR agenda_items = ${JSON.stringify(expectedAgenda)}::jsonb)
      RETURNING id, title, meeting_type, meeting_date, attendees, notes, action_items, agenda_items, created_by, created_at, updated_at
    `;

    if (!meeting) return json({ error: "The agenda changed while you were editing. Reopen the meeting for the latest version." }, { status: 409 });
    const summary = hasAgenda ? "Updated the meeting agenda." : diffSummary(existing, {
      title: body.title, meeting_type: body.meetingType, meeting_date: body.meetingDate,
      attendees: body.attendees, notes: body.notes,
    }, MEETING_FIELDS);
    await logActivity(database, { projectId: existing.project_id, entityType: "meeting", entityId: id, entityTitle: meeting.title, action: "updated", summary });

    return json({ meeting });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, title FROM meetings WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    await database.sql`UPDATE meetings SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "meeting", entityId: id, entityTitle: existing.title, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/meetings" };
