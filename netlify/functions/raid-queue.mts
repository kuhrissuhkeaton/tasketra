import type { Config } from "@netlify/functions";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { db } from "../lib/db.ts";
import { json } from "../lib/http.ts";
import { getVisibility, projectAccessCondition } from "../lib/ownership.ts";
import { withSentry } from "../lib/sentry.ts";

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, { status: 405 });

  const database = db();
  const visibility = await getVisibility(database);
  const rows = await database.sql`
    SELECT p.id AS project_id, p.name AS project_name,
      item.id, item.kind, item.title, item.owner, item.due_date, item.next_step, item.priority
    FROM projects p
    LEFT JOIN LATERAL (
      SELECT r.id, 'risk' AS kind, r.title, r.owner_name AS owner, r.next_review_date AS due_date,
        r.mitigation AS next_step,
        ((r.probability = 'high' AND r.impact = 'high') OR
         (r.probability_score IS NOT NULL AND r.impact_score IS NOT NULL AND
          (r.probability_score * r.impact_score >= 12 OR r.impact_score = 5))) AS priority
      FROM risks r WHERE r.project_id = p.id AND r.deleted_at IS NULL AND r.status <> 'resolved'
      UNION ALL
      SELECT i.id, 'issue', i.title, i.owner_name, NULL::date, NULL::text, i.severity IN ('high', 'critical')
      FROM issues i WHERE i.project_id = p.id AND i.deleted_at IS NULL AND i.status <> 'resolved'
      UNION ALL
      SELECT a.id, 'assumption', a.statement, a.owner_name, a.check_by, NULL::text, a.status = 'invalidated'
      FROM assumptions a WHERE a.project_id = p.id AND a.deleted_at IS NULL AND a.status <> 'confirmed'
      UNION ALL
      SELECT d.id, 'dependency', d.title, d.owner_name, d.needed_by, NULL::text, d.status = 'blocked'
      FROM dependencies d WHERE d.project_id = p.id AND d.deleted_at IS NULL AND d.status <> 'resolved'
      UNION ALL
      SELECT dr.id, 'decision', dr.title, s.name, dr.deadline, NULL::text, false
      FROM decision_requests dr
      LEFT JOIN stakeholders s ON s.id = dr.owner_stakeholder_id AND s.project_id = p.id AND s.deleted_at IS NULL
      WHERE dr.project_id = p.id AND dr.deleted_at IS NULL AND dr.status = 'open'
    ) item ON true
    WHERE p.archived = false AND p.closed_at IS NULL AND p.deleted_at IS NULL
      AND ${projectAccessCondition(database, visibility, userId)}
    ORDER BY p.name, p.id, item.due_date NULLS LAST, item.title, item.id
  `;

  const projects = new Map<string, { id: string; name: string }>();
  const items = [];
  for (const { project_id, project_name, ...item } of rows) {
    const id = String(project_id);
    projects.set(id, { id, name: String(project_name) });
    if (item.id) items.push({ ...item, project_id: id });
  }
  return json({ projects: [...projects.values()], items });
});

export const config: Config = { path: "/api/raid-queue" };
