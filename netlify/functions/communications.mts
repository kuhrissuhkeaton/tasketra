import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { refuseUnlessRole, roleAllows } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";

// A communications plan: who needs what information, how often, and by
// what channel -- PMI's "plan communications" task. Kept as a reference
// list rather than a workflow with a status lifecycle (unlike the rest of
// RAID), since an entry doesn't move through states -- it just describes an
// ongoing arrangement until it's edited or removed.

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const VALID_FREQUENCIES = ["daily", "weekly", "biweekly", "monthly", "milestone", "as_needed"];
const VALID_CHANNELS = ["email", "meeting", "chat", "report", "other"];
const COMM_PLAN_FIELDS = [
  { key: "audience", label: "audience" },
  { key: "topic", label: "topic" },
  { key: "frequency", label: "frequency" },
  { key: "channel", label: "channel" },
  { key: "owner_name", label: "owner" },
  { key: "notes", label: "notes" },
  { key: "next_send_date", label: "next send date" },
];

function validSendDate(value: unknown): value is string | null | undefined {
  if (value == null) return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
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

    if (url.searchParams.get("history") === "1") {
      const sentUpdates = await database.sql`
        SELECT id, sent_on::text, audience, topic, channel, owner_name, notes, recorded_at
        FROM comm_plan_sends WHERE project_id = ${projectId}
        ORDER BY sent_on DESC, recorded_at DESC, id DESC
      `;
      return json({ sentUpdates });
    }

    const commPlanItems = await database.sql`
      SELECT id, audience, topic, frequency, channel, owner_name, notes, next_send_date::text, created_at, updated_at
      FROM comm_plan_items WHERE project_id = ${projectId} AND deleted_at IS NULL
      ORDER BY audience ASC, created_at DESC
    `;
    const [canEditPlan, writable] = await Promise.all([
      roleAllows(userId, projectId, "edit_plan"),
      canWrite(database, userId),
    ]);
    return json({ commPlanItems, canEdit: canEditPlan && writable });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    if (body?.action === "record_sent") {
      const { id, planItemId, sentOn, notes } = body;
      if ([id, projectId, planItemId].some((value) => typeof value !== "string" || !UUID.test(value))) {
        return json({ error: "The project, communication and record IDs are required." }, { status: 400 });
      }
      if (typeof sentOn !== "string" || !validSendDate(sentOn)) {
        return json({ error: "Choose a valid sent date." }, { status: 400 });
      }
      if (notes != null && (typeof notes !== "string" || notes.length > 2000)) {
        return json({ error: "Use 2,000 characters or fewer for delivery notes." }, { status: 400 });
      }
      if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
      const refused = await refuseUnlessRole(userId, projectId, "edit_plan");
      if (refused) return refused;

      const [sentUpdate] = await database.sql`
        INSERT INTO comm_plan_sends (id, project_id, plan_item_id, sent_on, audience, topic, channel, owner_name, notes)
        SELECT ${id}, project_id, comm_plan_items.id, ${sentOn}::date, audience, topic, channel, owner_name, ${notes?.trim() || null}
        FROM comm_plan_items
        WHERE id = ${planItemId} AND project_id = ${projectId} AND deleted_at IS NULL
        ON CONFLICT (id) DO NOTHING
        RETURNING id, sent_on::text, audience, topic, channel, owner_name, notes, recorded_at
      `;
      if (sentUpdate) return json({ sentUpdate }, { status: 201 });

      // A retry after a lost response returns the original snapshot.
      const [recorded] = await database.sql`
        SELECT id, sent_on::text, audience, topic, channel, owner_name, notes, recorded_at
        FROM comm_plan_sends WHERE id = ${id} AND project_id = ${projectId}
          AND (plan_item_id = ${planItemId} OR plan_item_id IS NULL)
      `;
      return recorded ? json({ sentUpdate: recorded }) : json({ error: "Communication not found." }, { status: 404 });
    }
    const audience = (body?.audience || "").trim();
    const topic = (body?.topic || "").trim();
    if (!projectId || !audience || !topic) return json({ error: "projectId, audience, and topic are required." }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    const nextSendDate: unknown = body?.nextSendDate;
    if (!validSendDate(nextSendDate)) return json({ error: "Choose a valid next send date." }, { status: 400 });

    const frequency = VALID_FREQUENCIES.includes(body?.frequency) ? body.frequency : "weekly";
    const channel = VALID_CHANNELS.includes(body?.channel) ? body.channel : "email";

    const [commPlanItem] = await database.sql`
      INSERT INTO comm_plan_items (project_id, audience, topic, frequency, channel, owner_name, notes, next_send_date)
      VALUES (${projectId}, ${audience}, ${topic}, ${frequency}, ${channel}, ${body?.ownerName || null}, ${body?.notes || null}, ${nextSendDate ?? null}::date)
      RETURNING id, audience, topic, frequency, channel, owner_name, notes, next_send_date::text, created_at, updated_at
    `;
    await logActivity(database, { projectId, entityType: "comm_plan_item", entityId: commPlanItem.id, entityTitle: `${commPlanItem.audience}: ${commPlanItem.topic}`, action: "created" });
    return json({ commPlanItem }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM comm_plan_items WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    if (body.restore) {
      await database.sql`UPDATE comm_plan_items SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, { projectId: existing.project_id, entityType: "comm_plan_item", entityId: id, entityTitle: `${existing.audience}: ${existing.topic}`, action: "restored" });
      return json({ ok: true });
    }

    if (body.frequency && !VALID_FREQUENCIES.includes(body.frequency)) {
      return json({ error: "Invalid frequency." }, { status: 400 });
    }
    if (body.channel && !VALID_CHANNELS.includes(body.channel)) {
      return json({ error: "Invalid channel." }, { status: 400 });
    }

    // v198: owner_name and notes are set-or-clear by key presence (the
    // Wave 2 M5 rule the other registers already follow): an absent key
    // leaves the stored value alone, an explicit null clears it. Before
    // this they were COALESCE-only, so once set they could never be
    // cleared through the API. audience, topic, frequency and channel
    // stay COALESCE -- required / enum fields, never cleared.
    const nextSendDate: unknown = body.nextSendDate;
    if (!validSendDate(nextSendDate)) return json({ error: "Choose a valid next send date." }, { status: 400 });
    const hasSendDate = "nextSendDate" in body;
    const hasOwner = "ownerName" in body;
    const hasNotes = "notes" in body;

    const [commPlanItem] = await database.sql`
      UPDATE comm_plan_items SET
        audience = COALESCE(${body.audience ?? null}, audience),
        topic = COALESCE(${body.topic ?? null}, topic),
        frequency = COALESCE(${body.frequency ?? null}, frequency),
        channel = COALESCE(${body.channel ?? null}, channel),
        owner_name = CASE WHEN ${hasOwner} THEN ${body.ownerName ?? null} ELSE owner_name END,
        notes = CASE WHEN ${hasNotes} THEN ${body.notes ?? null} ELSE notes END,
        next_send_date = CASE WHEN ${hasSendDate} THEN ${nextSendDate ?? null}::date ELSE next_send_date END,
        updated_at = now()
      WHERE id = ${id}
      RETURNING id, audience, topic, frequency, channel, owner_name, notes, next_send_date::text, created_at, updated_at
    `;

    const summary = diffSummary(existing, {
      audience: body.audience, topic: body.topic, frequency: body.frequency,
      channel: body.channel, owner_name: body.ownerName, notes: body.notes, next_send_date: nextSendDate,
    }, COMM_PLAN_FIELDS);
    await logActivity(database, { projectId: existing.project_id, entityType: "comm_plan_item", entityId: id, entityTitle: `${commPlanItem.audience}: ${commPlanItem.topic}`, action: "updated", summary });

    return json({ commPlanItem });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, audience, topic FROM comm_plan_items WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    await database.sql`UPDATE comm_plan_items SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, { projectId: existing.project_id, entityType: "comm_plan_item", entityId: id, entityTitle: `${existing.audience}: ${existing.topic}`, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/communications" };
