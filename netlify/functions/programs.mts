import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { withSentry } from "../lib/sentry.ts";
import { getAccessMode } from "../lib/flags.ts";
import { getWorkspaceRole, projectAccessCondition } from "../lib/ownership.ts";
import { listMyWorkspaces } from "../lib/workspaces.ts";

// Redesign (Programs, mockup R28; draft, migration 20261209120000): named
// groups of projects, shared with everyone in a workspace.
//
//   GET                     every program in the teams you belong to.
//                           Each lists only the projects you can already
//                           open (the /api/projects rule), so a program
//                           never reveals a project to someone outside it.
//                           Allowed while paused: reading changes nothing.
//   POST   { workspaceId, name, description?, leadUserId? }   Admins only
//   PATCH  ?id=  { name?, description?, leadUserId?, addProjectIds?,
//                  removeProjectIds?, restore? }               Admins only
//   DELETE ?id=   soft delete (the screen's Undo sends restore: true)
//
// Adding a project needs it to be in the program's workspace and open to
// the Admin adding it. A project sits in one program at most: adding it to
// a second one moves it.

const MAX_NAME = 120;
const MAX_DESCRIPTION = 1000;
const MAX_IDS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

const ADMINS_ONLY = "Only workspace Admins can change programs. Ask an Admin to make this change.";

type ProgramRow = { id: string; workspace_id: string; name: string; description: string | null; lead_user_id: string | null; lead_name: string | null; created_at: string; updated_at: string };
type Shown = ProgramRow & { workspace_name: string; role: string };
type ProjectRow = { program_id: string; id: string; name: string; stage: string | null; closed_at: string | null };

function shape(p: Shown, projects: ProjectRow[]) {
  return {
    id: p.id,
    workspaceId: p.workspace_id,
    workspaceName: p.workspace_name,
    name: p.name,
    description: p.description,
    leadUserId: p.lead_user_id,
    leadName: p.lead_name,
    canManage: p.role === "admin",
    projects: projects.filter((r) => r.program_id === p.id).map((r) => ({ id: r.id, name: r.name, stage: r.stage, closedAt: r.closed_at })),
  };
}

function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const name = v.trim().replace(/\s+/g, " ");
  return name && name.length <= MAX_NAME ? name : null;
}

function cleanDescription(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  const d = v.trim();
  return d ? d.slice(0, MAX_DESCRIPTION) : null;
}

function idList(v: unknown): string[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > MAX_IDS || !v.every(isId)) return null;
  return [...new Set(v as string[])];
}

export default withSentry(async (req: Request) => {
  const signedIn = await getUserIdFromRequest(req);
  if (!signedIn) return json({ error: "Not authenticated" }, { status: 401 });
  const userId: string = signedIn;
  if (!["GET", "POST", "PATCH", "DELETE"].includes(req.method)) return json({ error: "Method not allowed" }, { status: 405 });
  const database = db();
  const accessMode = await getAccessMode(database);

  // Every program in the viewer's teams, with the projects they can open.
  async function load(onlyId?: string) {
    const mine = await listMyWorkspaces(database, userId);
    if (mine.length === 0) return [];
    const byId = new Map(mine.map((w) => [w.id, w]));
    const programs = await database.sql<ProgramRow>`
      SELECT g.id, g.workspace_id, g.name, g.description, g.lead_user_id,
        COALESCE(NULLIF(btrim(lu.display_name), ''), lu.email) AS lead_name, g.created_at, g.updated_at
      FROM programs g
      LEFT JOIN users lu ON lu.id = g.lead_user_id
      WHERE g.deleted_at IS NULL AND g.workspace_id = ANY(${mine.map((w) => w.id)}::uuid[])
        ${onlyId ? database.sql`AND g.id = ${onlyId}` : database.sql``}
      ORDER BY lower(g.name), g.created_at
    `;
    if (programs.length === 0) return [];
    const projects = await database.sql<ProjectRow>`
      SELECT pp.program_id, p.id, p.name, p.stage, p.closed_at
      FROM program_projects pp
      JOIN projects p ON p.id = pp.project_id
      WHERE pp.program_id = ANY(${programs.map((p) => p.id)}::uuid[])
        AND p.archived = false
        AND ${projectAccessCondition(database, accessMode, userId)}
      ORDER BY lower(p.name)
    `;
    return programs.map((p) => {
      const ws = byId.get(p.workspace_id)!;
      return shape({ ...p, workspace_name: ws.name, role: ws.role }, projects);
    });
  }

  if (req.method === "GET") {
    const mine = await listMyWorkspaces(database, userId);
    return json({
      programs: await load(),
      teams: mine.map((w) => ({ id: w.id, name: w.name, canManage: w.role === "admin" })),
    });
  }

  if (!(await canWrite(database, userId))) {
    return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  }

  // The lead has to be someone active in the program's workspace.
  async function leadOk(workspaceId: string, leadUserId: unknown): Promise<boolean> {
    if (leadUserId === null || leadUserId === undefined) return true;
    if (!isId(leadUserId)) return false;
    return (await getWorkspaceRole(database, leadUserId, workspaceId)) !== null;
  }

  if (req.method === "POST") {
    const body = (await req.json().catch(() => null)) as any;
    if (!body || !isId(body.workspaceId)) return json({ error: "Say which workspace the program is for." }, { status: 400 });
    if ((await getWorkspaceRole(database, userId, body.workspaceId)) !== "admin") return json({ error: ADMINS_ONLY }, { status: 403 });
    const name = cleanName(body.name);
    if (!name) return json({ error: `Give the program a name (up to ${MAX_NAME} characters).` }, { status: 400 });
    const description = cleanDescription(body.description) ?? null;
    if (!(await leadOk(body.workspaceId, body.leadUserId))) return json({ error: "The program lead has to be someone in this workspace." }, { status: 400 });
    const [row] = await database.sql<{ id: string }>`
      INSERT INTO programs (workspace_id, name, description, lead_user_id, created_by)
      VALUES (${body.workspaceId}, ${name}, ${description}, ${body.leadUserId ?? null}, ${userId})
      RETURNING id
    `;
    const [program] = await load(row.id);
    return json({ program }, { status: 201 });
  }

  const id = new URL(req.url).searchParams.get("id");
  if (!isId(id)) return json({ error: "Say which program." }, { status: 400 });
  // Deleted programs are found too, so Undo can bring one back.
  const [found] = await database.sql<{ workspace_id: string; deleted_at: string | null }>`
    SELECT workspace_id, deleted_at FROM programs WHERE id = ${id}
  `;
  const role = found ? await getWorkspaceRole(database, userId, found.workspace_id) : null;
  if (!found || !role) return json({ error: "That program was not found. It may have been deleted." }, { status: 404 });
  if (role !== "admin") return json({ error: ADMINS_ONLY }, { status: 403 });

  if (req.method === "DELETE") {
    if (found.deleted_at) return json({ ok: true });
    await database.sql`UPDATE programs SET deleted_at = now(), updated_at = now() WHERE id = ${id}`;
    return json({ ok: true });
  }

  // PATCH
  const body = (await req.json().catch(() => null)) as any;
  if (!body || typeof body !== "object") return json({ error: "Send the changes." }, { status: 400 });
  if (found.deleted_at && body.restore !== true) return json({ error: "That program was not found. It may have been deleted." }, { status: 404 });

  const name = body.name === undefined ? undefined : cleanName(body.name);
  if (name === null) return json({ error: `Give the program a name (up to ${MAX_NAME} characters).` }, { status: 400 });
  const description = cleanDescription(body.description);
  if (body.leadUserId !== undefined && !(await leadOk(found.workspace_id, body.leadUserId))) {
    return json({ error: "The program lead has to be someone in this workspace." }, { status: 400 });
  }
  const add = idList(body.addProjectIds);
  const remove = idList(body.removeProjectIds);
  if (!add || !remove) return json({ error: "Send the projects as a list." }, { status: 400 });

  if (add.length > 0) {
    // Only projects in this workspace that the Admin can open.
    const ok = await database.sql<{ id: string }>`
      SELECT p.id FROM projects p
      WHERE p.id = ANY(${add}::uuid[]) AND p.workspace_id = ${found.workspace_id} AND p.archived = false
        AND ${projectAccessCondition(database, accessMode, userId)}
    `;
    if (ok.length !== add.length) {
      return json({ error: "Some of those projects are not in this workspace, or you cannot open them. Nothing was changed." }, { status: 400 });
    }
  }

  await database.sql`
    UPDATE programs SET
      name = COALESCE(${name ?? null}, name),
      description = ${description === undefined ? database.sql`description` : description},
      lead_user_id = ${body.leadUserId === undefined ? database.sql`lead_user_id` : body.leadUserId},
      deleted_at = ${body.restore === true ? null : database.sql`deleted_at`},
      updated_at = now()
    WHERE id = ${id}
  `;
  if (remove.length > 0) {
    await database.sql`DELETE FROM program_projects WHERE program_id = ${id} AND project_id = ANY(${remove}::uuid[])`;
  }
  for (const projectId of add) {
    await database.sql`
      INSERT INTO program_projects (project_id, program_id, added_by) VALUES (${projectId}, ${id}, ${userId})
      ON CONFLICT (project_id) DO UPDATE SET program_id = EXCLUDED.program_id, added_by = EXCLUDED.added_by, added_at = now()
    `;
  }
  const [program] = await load(id);
  return json({ program });
});

export const config: Config = { path: "/api/programs" };
