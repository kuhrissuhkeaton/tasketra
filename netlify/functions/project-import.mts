import type { Config } from "@netlify/functions";
import { canCreateProject, START_TRIAL_TO_CREATE_MESSAGE } from "../lib/billing.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { db } from "../lib/db.ts";
import { requireVerifiedEmail } from "../lib/emailVerification.ts";
import { json } from "../lib/http.ts";
import { withSentry } from "../lib/sentry.ts";
import { IMPORT_MAX_ROWS, importTaskError, type ImportTask } from "../../src/lib/projectImport.ts";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isImportTask(value: unknown): value is ImportTask {
  if (typeof value !== "object" || value === null) return false;
  const task = value as Partial<ImportTask>;
  return typeof task.title === "string" && typeof task.dueDate === "string" && typeof task.description === "string";
}

export default withSentry(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, { status: 405 });
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  const database = db();
  const unverified = await requireVerifiedEmail(database, userId);
  if (unverified) return unverified;
  if (!(await canCreateProject(database, userId))) {
    return json({ error: START_TRIAL_TO_CREATE_MESSAGE, upgradeRequired: true }, { status: 402 });
  }
  const input = await req.json().catch(() => null) as { id?: unknown; name?: unknown; tasks?: unknown } | null;
  if (typeof input?.id !== "string" || !UUID.test(input.id) || typeof input.name !== "string"
      || !input.name.trim() || input.name.trim().length > 200
      || !Array.isArray(input.tasks) || !input.tasks.length || input.tasks.length > IMPORT_MAX_ROWS) {
    return json({ error: "Enter a project name and review the tasks before importing." }, { status: 400 });
  }

  const rows: ImportTask[] = [];
  for (const [index, task] of input.tasks.entries()) {
    const error = isImportTask(task) ? importTaskError(task) : "This task is missing a field.";
    if (error) return json({ error: `Task ${index + 1}: ${error}` }, { status: 400 });
    rows.push({ title: task.title.trim(), dueDate: task.dueDate.trim(), description: task.description.trim() });
  }

  // One statement keeps the project and its tasks atomic. The preview uses a
  // single generated project ID, so retrying can never seed the tasks twice.
  const [created] = await database.sql`
    WITH imported_project AS (
      INSERT INTO projects (id, owner_id, name, workspace_id)
      VALUES (${input.id}, ${userId}, ${input.name.trim()},
        (SELECT id FROM workspaces WHERE created_by = ${userId} ORDER BY created_at ASC LIMIT 1))
      ON CONFLICT (id) DO NOTHING
      RETURNING id, name
    ), imported_tasks AS (
      INSERT INTO tasks (project_id, title, due_date, description)
      SELECT p.id, t.title, NULLIF(t."dueDate", '')::date, NULLIF(t.description, '')
      FROM imported_project p CROSS JOIN jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        AS t(title text, "dueDate" text, description text)
      RETURNING id
    )
    SELECT p.id, p.name FROM imported_project p
  `;
  if (created) return json({ project: created }, { status: 201 });

  const [existing] = await database.sql`
    SELECT id, name FROM projects WHERE id = ${input.id} AND owner_id = ${userId} AND deleted_at IS NULL AND archived = false
  `;
  return existing ? json({ project: existing }) : json({ error: "Start a fresh import and try again." }, { status: 409 });
});

export const config: Config = { path: "/api/project-import" };
