import type { Config } from "@netlify/functions";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { db } from "../lib/db.ts";
import { json } from "../lib/http.ts";
import { getVisibility, projectAccessCondition } from "../lib/ownership.ts";
import { refuseUnlessRole, roleAllows } from "../lib/roles.ts";
import { withSentry } from "../lib/sentry.ts";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default withSentry(async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "Method not allowed" }, { status: 405 });
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  const activityId = new URL(req.url).searchParams.get("activityId");
  if (!activityId || !UUID.test(activityId)) return json({ error: "Invalid project update." }, { status: 400 });
  const database = db();
  const visibility = await getVisibility(database);
  const access = () => projectAccessCondition(database, visibility, userId);
  const [activity] = await database.sql`
    SELECT p.id AS project_id
    FROM activity_log a JOIN projects p ON p.id = a.project_id
    WHERE a.id = ${activityId} AND p.deleted_at IS NULL AND ${access()}
  `;
  if (!activity) return json({ error: "Project update not found." }, { status: 404 });

  if (req.method === "POST") {
    if (!(await canWrite(database, userId))) return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
    const refused = await refuseUnlessRole(userId, activity.project_id, "reply_to_update");
    if (refused) return refused;
    const body = await req.json().catch(() => null) as { id?: unknown; text?: unknown } | null;
    const reply = typeof body?.text === "string" ? body.text.trim() : "";
    if (!reply || reply.length > 2000 || typeof body?.id !== "string" || !UUID.test(body.id)) {
      return json({ error: "Enter a reply of up to 2,000 characters." }, { status: 400 });
    }
    // Recheck access on the write and make a retry of the same reply idempotent.
    await database.sql`
      INSERT INTO inbox_replies (id, activity_id, author_id, body)
      SELECT ${body.id}, a.id, ${userId}, ${reply}
      FROM activity_log a JOIN projects p ON p.id = a.project_id
      WHERE a.id = ${activityId} AND p.deleted_at IS NULL AND ${access()}
      ON CONFLICT (id) DO NOTHING
    `;
    const [saved] = await database.sql`
      SELECT 1 FROM inbox_replies
      WHERE id = ${body.id} AND activity_id = ${activityId} AND author_id = ${userId} AND body = ${reply}
    `;
    if (!saved) return json({ error: "The reply could not be saved." }, { status: 409 });
  }

  const replies = await database.sql`
    SELECT r.id, r.body AS text, r.created_at AS at, COALESCE(NULLIF(TRIM(u.display_name), ''), 'A teammate') AS author
    FROM inbox_replies r
    JOIN activity_log a ON a.id = r.activity_id
    JOIN projects p ON p.id = a.project_id
    LEFT JOIN users u ON u.id = r.author_id
    WHERE r.activity_id = ${activityId} AND p.deleted_at IS NULL AND ${access()}
    ORDER BY r.created_at DESC, r.id DESC LIMIT 100
  `;
  const canReply = await canWrite(database, userId) && await roleAllows(userId, activity.project_id, "reply_to_update");
  return json({ replies: replies.reverse(), canReply });
});

export const config: Config = { path: "/api/inbox-thread" };
