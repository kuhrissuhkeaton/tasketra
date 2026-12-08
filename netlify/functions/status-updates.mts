import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess, isProjectManager } from "../lib/ownership.ts";
import { refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { withSentry } from "../lib/sentry.ts";
import { HEALTH_LABEL } from "../../src/lib/healthLabels.ts";

// The stated-status vocabulary a check-in can carry (v143) -- the same words
// the computed project health uses (netlify/lib/portfolioHealth.ts). A post
// without one is a plain note, exactly as before.
const HEALTH_VALUES = ["on_track", "at_risk", "off_track"];

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  const database = db();

  // v219: a paused (read-only) workspace can view and export, never write.
  if (req.method !== "GET" && !(await canWrite(database, userId))) {
    return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  }
  const url = new URL(req.url);

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const text = (body?.body || "").trim();
    const health = body?.health ?? null;
    if (health !== null && !HEALTH_VALUES.includes(health)) {
      return json({ error: "health must be one of on_track, at_risk, off_track." }, { status: 400 });
    }
    // A plain note still requires text (the original rule); the body may be
    // empty only for a bare check-in that carries a stated status.
    if (!projectId || (!text && health === null)) {
      return json({ error: "projectId and body are required." }, { status: 400 });
    }
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    // Correction paths wave 1 (H2): the post records its author, so the
    // check-in can later be corrected by the person who wrote it (or the
    // project owner). Check-ins from before this column existed carry a
    // NULL author and are owner-correctable only.
    const [update] = await database.sql`
      INSERT INTO status_updates (project_id, body, health, author_user_id) VALUES (${projectId}, ${text}, ${health}, ${userId})
      RETURNING id, body, health, created_at, author_user_id
    `;
    // v151 (Part C3): a check-in is the poster's own work, so it belongs in
    // their My activity -- which reads only activity_log. The author also
    // lives on this row's actor_id. The project Feed excludes status_update
    // 'created' activity rows (its derived branch already carries the
    // check-in), so nothing doubles there.
    const summary = text ? text.slice(0, 120) : (health ? HEALTH_LABEL[health as keyof typeof HEALTH_LABEL] : null);
    await logActivity(database, {
      projectId,
      entityType: "status_update",
      entityId: update.id,
      entityTitle: null,
      action: "created",
      summary,
    });
    return json({ statusUpdate: update }, { status: 201 });
  }

  if (req.method === "PATCH" || req.method === "DELETE") {
    // Correction paths wave 1 (H2): a check-in may be corrected only by the
    // person who posted it or by the project owner. A check-in whose
    // author was never recorded (posted before the author column existed)
    // is the owner's to correct.
    const body = req.method === "PATCH" ? (await req.json().catch(() => null) as any) : null;
    const id = req.method === "PATCH" ? body?.id : url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM status_updates WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    const isAuthor = existing.author_user_id !== null && existing.author_user_id === userId;
    if (!isAuthor && !(await isProjectManager(userId, existing.project_id))) {
      return json({ error: "Only the person who posted this check-in, or the project owner, can change it." }, { status: 403 });
    }

    if (req.method === "DELETE") {
      // Soft delete: the check-in leaves the Feed, the reports and the
      // stated-status derivation at once, and lands in Trash.
      await database.sql`UPDATE status_updates SET deleted_at = now() WHERE id = ${id}`;
      await logActivity(database, {
        projectId: existing.project_id,
        entityType: "status_update",
        entityId: id,
        entityTitle: null,
        action: "deleted",
        summary: existing.body ? existing.body.slice(0, 120) : (existing.health ? HEALTH_LABEL[existing.health as keyof typeof HEALTH_LABEL] : null),
      });
      return json({ ok: true });
    }

    if (body.restore) {
      await database.sql`UPDATE status_updates SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, {
        projectId: existing.project_id,
        entityType: "status_update",
        entityId: id,
        entityTitle: null,
        action: "restored",
        summary: existing.body ? existing.body.slice(0, 120) : (existing.health ? HEALTH_LABEL[existing.health as keyof typeof HEALTH_LABEL] : null),
      });
      return json({ ok: true });
    }

    const health = body.health === undefined ? undefined : body.health;
    if (health !== undefined && health !== null && !HEALTH_VALUES.includes(health)) {
      return json({ error: "health must be one of on_track, at_risk, off_track." }, { status: 400 });
    }
    const text = body.body === undefined ? undefined : String(body.body).trim();
    // The posting rule still holds after an edit: a check-in with no
    // stated status needs some text.
    const nextHealth = health === undefined ? existing.health : health;
    const nextText = text === undefined ? existing.body : text;
    if (!nextText && nextHealth === null) {
      return json({ error: "A check-in needs a note or a stated status." }, { status: 400 });
    }

    const [update] = await database.sql`
      UPDATE status_updates SET
        body = COALESCE(${text ?? null}, body),
        health = ${health === undefined ? existing.health : health}
      WHERE id = ${id}
      RETURNING id, body, health, created_at, author_user_id
    `;
    const summaryText = diffSummary(existing, {
      body: text, health,
    }, [
      { key: "body", label: "note" },
      { key: "health", label: "stated status", format: (v: any) => (v === null || v === undefined ? "not set" : (HEALTH_LABEL[v as keyof typeof HEALTH_LABEL] ?? String(v))) },
    ]);
    await logActivity(database, {
      projectId: existing.project_id,
      entityType: "status_update",
      entityId: id,
      entityTitle: null,
      action: "updated",
      summary: summaryText,
    });
    return json({ statusUpdate: update });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/status-updates" };
