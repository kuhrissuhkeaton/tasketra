import { db } from "./db.ts";
import type { DatabaseConnection } from "@netlify/database";
import type { ExistenceRow } from "./rows.ts";
import { getAccessMode, getRolesMode, type AccessMode, type RolesMode } from "./flags.ts";

/**
 * The legacy access rule (Step 1's V1): the project's owner, or an active
 * invited member of the project. This is the check every entity endpoint
 * used before R6, kept verbatim as the `legacy` branch of the dispatcher
 * below — under the legacy flag the R6 build must be indistinguishable
 * from v182 (the characterisation matrix is the proof).
 */
export async function hasProjectAccessLegacy(userId: string, projectId: string): Promise<boolean> {
  const database = db();
  const rows = await database.sql<ExistenceRow>`
    SELECT 1 FROM projects WHERE id = ${projectId} AND owner_id = ${userId}
    UNION
    SELECT 1 FROM project_members WHERE project_id = ${projectId} AND user_id = ${userId} AND status = 'active'
  `;
  return rows.length > 0;
}

/**
 * R6's V2 access rule (plan §1.3/§5.3 Class A): an active workspace member
 * of the project's workspace, OR the legacy grant. A superset of the
 * legacy rule by construction — access can only widen where the approved
 * widening report says it does, never shrink. Membership is read from the
 * database on every call; nothing about access is cached in the session
 * cookie or the client (SR-3.4).
 */
export async function hasProjectAccessV2(userId: string, projectId: string): Promise<boolean> {
  const database = db();
  const rows = await database.sql<ExistenceRow>`
    SELECT 1 FROM projects WHERE id = ${projectId} AND owner_id = ${userId}
    UNION
    SELECT 1 FROM project_members WHERE project_id = ${projectId} AND user_id = ${userId} AND status = 'active'
    UNION
    SELECT 1 FROM projects p
      JOIN workspace_members wm ON wm.workspace_id = p.workspace_id
      WHERE p.id = ${projectId} AND wm.user_id = ${userId} AND wm.status = 'active' AND wm.deleted_at IS NULL
  `;
  return rows.length > 0;
}

/**
 * The access entry point every handler calls. Reads `access_mode` per
 * request and routes to the legacy or V2 rule (R6-PACKAGE §2.2). Under
 * `legacy` this is exactly the pre-R6 behaviour.
 */
export async function hasProjectAccess(userId: string, projectId: string): Promise<boolean> {
  // Five roles (Dec 2026): with roles_mode 'on', the role rules decide, and
  // they can only narrow today's answer (netlify/lib/roles.ts, rule 1).
  // Loaded on demand so the 'off' path is exactly today's code.
  if ((await getRolesMode(db())) === "on") {
    const { projectRole } = await import("./roles.ts");
    return (await projectRole(db(), userId, projectId)) !== null;
  }
  return hasProjectAccessToday(userId, projectId);
}

/** Today's access rule (the access_mode dispatcher), with no roles applied.
 *  The roles layer starts from this so it can never widen it. */
export async function hasProjectAccessToday(userId: string, projectId: string): Promise<boolean> {
  const mode = await getAccessMode(db());
  return mode === "v2" ? hasProjectAccessV2(userId, projectId) : hasProjectAccessLegacy(userId, projectId);
}

/**
 * Returns true only if the given user is the project's original owner —
 * the creator fact. It still exists because some rules are about the
 * creator specifically (the legacy per-project invite gate keeps it, per
 * R6-PACKAGE §2.3.6); project settings/lifecycle gates use
 * isProjectManager instead.
 */
export async function isProjectOwner(userId: string, projectId: string): Promise<boolean> {
  const database = db();
  const rows = await database.sql<ExistenceRow>`SELECT 1 FROM projects WHERE id = ${projectId} AND owner_id = ${userId}`;
  return rows.length > 0;
}

export type WorkspaceRole = "admin" | "member";

/** The caller's role in a workspace, from their active, non-removed
 *  membership row — null when they are not a member. Read per request. */
export async function getWorkspaceRole(database: DatabaseConnection, userId: string, workspaceId: string): Promise<WorkspaceRole | null> {
  const [row] = await database.sql<{ role: string }>`
    SELECT role FROM workspace_members
    WHERE workspace_id = ${workspaceId} AND user_id = ${userId} AND status = 'active' AND deleted_at IS NULL
  `;
  return row?.role === "admin" || row?.role === "member" ? row.role : null;
}

export async function hasWorkspaceAccess(database: DatabaseConnection, userId: string, workspaceId: string): Promise<boolean> {
  return (await getWorkspaceRole(database, userId, workspaceId)) !== null;
}

export async function isWorkspaceAdmin(database: DatabaseConnection, userId: string, workspaceId: string): Promise<boolean> {
  return (await getWorkspaceRole(database, userId, workspaceId)) === "admin";
}

/**
 * Class B (plan §5.3): who may change a project's settings and lifecycle —
 * under V2, a workspace Admin of the project's workspace OR the project's
 * creator; under the legacy flag, exactly the pre-R6 owner-only rule.
 * Flag-dispatched like hasProjectAccess so the re-gated call sites are
 * zero-diff while the flag is at legacy.
 */
export async function isProjectManager(userId: string, projectId: string): Promise<boolean> {
  // Five roles: with roles_mode 'on', project settings belong to a workspace
  // Admin, the creator, or a Project manager on this one project (rule 5).
  if ((await getRolesMode(db())) === "on") {
    const { canManageProject } = await import("./roles.ts");
    return canManageProject(db(), userId, projectId);
  }
  return isProjectManagerToday(userId, projectId);
}

/** Today's project-settings rule, with no roles applied. */
export async function isProjectManagerToday(userId: string, projectId: string): Promise<boolean> {
  if (await isProjectOwner(userId, projectId)) return true;
  const database = db();
  if ((await getAccessMode(database)) !== "v2") return false;
  const [project] = await database.sql`SELECT workspace_id FROM projects WHERE id = ${projectId}`;
  if (!project?.workspace_id) return false;
  return isWorkspaceAdmin(database, userId, project.workspace_id);
}

/**
 * The shared aggregation fragment for the idiom-2 sites (the list /
 * portfolio / today / calendar / search / sync / workload / notifications
 * / activity queries, and MCP's data layer): "the projects this user can
 * see", as one SQL shape parameterised by the flag — the hand-copied
 * owner-OR-member idiom dies in R6 (R6-PACKAGE §2.2). The projects table
 * must be aliased `p` in the enclosing query, as at every site today.
 * Callers build a FRESH fragment per embedding (fragments are single-use
 * query chunks): read the mode once per request, then call this per query.
 */
/** Both switches, read once per request, for projectAccessCondition. */
export type Visibility = { access: AccessMode; roles: RolesMode };

export async function getVisibility(database: DatabaseConnection): Promise<Visibility> {
  return { access: await getAccessMode(database), roles: await getRolesMode(database) };
}

export function projectAccessCondition(database: DatabaseConnection, visibility: AccessMode | Visibility, userId: string) {
  const { access: mode, roles } = typeof visibility === "string" ? { access: visibility, roles: "off" as RolesMode } : visibility;
  if (roles === "on") {
    // Five roles: the same answer as roles.ts projectRole() !== null, in SQL.
    // A guest past their end date drops out; in the workspace, only Admins
    // and Project managers see every project (empty role: Admin stays Admin,
    // Member is a Project manager).
    const memberRow = database.sql`
      EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ${userId} AND pm.status = 'active'
                AND (pm.access_expires_at IS NULL OR pm.access_expires_at > now()))
    `;
    if (mode === "v2") {
      return database.sql`
        (p.owner_id = ${userId}
          OR ${memberRow}
          OR EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = p.workspace_id AND wm.user_id = ${userId} AND wm.status = 'active' AND wm.deleted_at IS NULL
                       AND COALESCE(wm.access_role, CASE WHEN wm.role = 'admin' THEN 'admin' ELSE 'project_manager' END) IN ('admin', 'project_manager')))
      `;
    }
    return database.sql`(p.owner_id = ${userId} OR ${memberRow})`;
  }
  if (mode === "v2") {
    return database.sql`
      (p.owner_id = ${userId}
        OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ${userId} AND pm.status = 'active')
        OR EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = p.workspace_id AND wm.user_id = ${userId} AND wm.status = 'active' AND wm.deleted_at IS NULL))
    `;
  }
  return database.sql`
    (p.owner_id = ${userId}
      OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ${userId} AND pm.status = 'active'))
  `;
}
