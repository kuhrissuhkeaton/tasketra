import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { canCreateProject, canWrite, READ_ONLY_PAUSED_MESSAGE, START_TRIAL_TO_CREATE_MESSAGE } from "../lib/billing.ts";
import { seedExampleData } from "../lib/exampleData.ts";
import { withSentry } from "../lib/sentry.ts";
import { isProjectSize, isProjectApproach } from "../lib/projectSetup.ts";
import { applyProjectTemplate } from "../lib/applyTemplate.ts";
import { sanitizeCharter } from "../lib/charter.ts";
import { resolveTemplate } from "../lib/templateResolve.ts";
import { requireVerifiedEmail } from "../lib/emailVerification.ts";
import { getVisibility, projectAccessCondition } from "../lib/ownership.ts";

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
    if (url.searchParams.get("deleted") === "true") {
      // Recently-deleted projects, owner-only -- this is a recovery list, not
      // a shared view, since only the owner can delete or restore a project.
      const deleted = await database.sql`
        SELECT id, name, description, deleted_at
        FROM projects
        WHERE owner_id = ${userId} AND archived = true AND deleted_at IS NOT NULL
        ORDER BY deleted_at DESC
      `;
      return json({ projects: deleted });
    }

    const projects = await database.sql`
      SELECT p.id, p.name, p.description, p.created_at, p.stage, p.closed_at, (p.owner_id = ${userId}) AS is_owner,
        (SELECT count(*)::int FROM decision_requests dr WHERE dr.project_id = p.id AND dr.status = 'open' AND dr.deleted_at IS NULL) AS open_decisions,
        (SELECT count(*)::int FROM tasks t WHERE t.project_id = p.id AND t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date < now()::date AND t.deleted_at IS NULL) AS overdue_tasks,
        (SELECT max(al.created_at) FROM activity_log al WHERE al.project_id = p.id) AS last_activity_at,
        ((SELECT count(*)::int FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL)
          + (SELECT count(*)::int FROM stakeholders s WHERE s.project_id = p.id AND s.deleted_at IS NULL)
          + (SELECT count(*)::int FROM risks r WHERE r.project_id = p.id AND r.deleted_at IS NULL)
          + (SELECT count(*)::int FROM issues i WHERE i.project_id = p.id AND i.deleted_at IS NULL)
          + (SELECT count(*)::int FROM decision_requests dr WHERE dr.project_id = p.id AND dr.deleted_at IS NULL)
          + (SELECT count(*)::int FROM documents d WHERE d.project_id = p.id AND d.deleted_at IS NULL)) AS content_count
      FROM projects p
      WHERE p.archived = false
        AND ${cond()}
      ORDER BY p.created_at DESC
    `;
    return json({ projects });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const name = (body?.name || "").trim();
    if (!name) return json({ error: "Project name is required." }, { status: 400 });
    const unverified = await requireVerifiedEmail(database, userId);
    if (unverified) return unverified;
    if (!(await canCreateProject(database, userId))) {
      return json(
        { error: START_TRIAL_TO_CREATE_MESSAGE, upgradeRequired: true },
        { status: 402 }
      );
    }
    if (body?.size !== undefined && !isProjectSize(body.size)) {
      return json({ error: "size must be one of light, standard, full." }, { status: 400 });
    }
    if (body?.approach !== undefined && !isProjectApproach(body.approach)) {
      return json({ error: "approach must be one of predictive, hybrid, agile." }, { status: 400 });
    }
    const wantsTemplate = typeof body?.template === "string" && body.template !== "";
    if (body?.template !== undefined && body?.template !== null && !wantsTemplate) {
      return json({ error: "template is not a known project template." }, { status: 400 });
    }
    // A built-in id, or one of this person's own saved templates ("custom:<id>").
    if (wantsTemplate && !(await resolveTemplate(database, userId, body.template))) {
      return json({ error: "template is not a known project template." }, { status: 400 });
    }
    // R6 (§2.6/Example E): a new project is born inside its creator's
    // workspace — the provisioning invariant (one workspace per account)
    // extends to project creation, so a first invite and a first project
    // both have somewhere to live. Accounts created before R5's backfill
    // always have one; the subquery simply yields NULL if none exists.
    const charter = sanitizeCharter({
      purpose: body?.charterDraft?.purpose,
      success: body?.charterDraft?.success,
    });
    const [project] = await database.sql`
      INSERT INTO projects (owner_id, name, description, size, approach, charter, workspace_id)
      VALUES (${userId}, ${name}, ${body?.description || null}, COALESCE(${body?.size ?? null}, 'standard'), COALESCE(${body?.approach ?? null}, 'hybrid'),
        ${JSON.stringify(charter)}::jsonb,
        (SELECT id FROM workspaces WHERE created_by = ${userId} ORDER BY created_at ASC LIMIT 1))
      RETURNING id, name, description, created_at, size, approach
    `;

    let templateApplied: boolean | undefined;
    if (wantsTemplate) {
      // Best-effort, like the example data below: the project exists and is
      // usable either way, so a seeding failure is reported, not fatal. A
      // template wins over example data -- the two would double up.
      try {
        templateApplied = await applyProjectTemplate(database, project.id, userId, body.template);
      } catch {
        templateApplied = false;
      }
    } else if (body?.seedExample === true) {
      // Best-effort: a brand-new project is still fully usable even if
      // seeding partially fails, so don't fail project creation over it.
      try {
        await seedExampleData(database, project.id, userId);
      } catch {
        // swallow -- the project itself was already created successfully
      }
    }

    return json({ project, ...(templateApplied === undefined ? {} : { templateApplied }) }, { status: 201 });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/projects" };
