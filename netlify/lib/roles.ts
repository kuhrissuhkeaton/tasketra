// Five roles (plan approved by Karissa, Dec 8, 2026): Admin, Project
// manager, Team member, Stakeholder, Guest. This file is the one place that
// answers "what can this person do in this project?". Step 2 adds it; no
// endpoint asks it yet. Each endpoint will ask through checkProject(), which
// uses today's rule untouched while roles_mode is 'off'.
//
// Safety rules, each one covered by a test:
//   1. Roles never let anyone see a project that today's rule hides. If
//      they cannot open it today, the answer is no, whatever the role says.
//   2. A role the server does not recognise is read-only, never more.
//   3. A guest's access ends at access_expires_at.
//   4. Empty roles mean today's behaviour: workspace Admin stays Admin,
//      Member is a Project manager, and someone invited to one project
//      keeps full edit rights there.
//   5. Project settings (close, delete, baseline, share links) stay as
//      tight as today: a workspace Admin, the project's creator, or someone
//      made Project manager on that one project. Being a Project manager in
//      the workspace is not enough to delete someone else's project.
import type { DatabaseConnection } from "@netlify/database";
import { getAccessMode, getRolesMode } from "./flags.ts";
import { hasProjectAccessToday } from "./ownership.ts";
import { db } from "./db.ts";
import { json } from "./http.ts";

export const ROLES = ["admin", "project_manager", "team_member", "stakeholder", "guest"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  project_manager: "Project manager",
  team_member: "Team member",
  stakeholder: "Stakeholder",
  guest: "Guest",
};

/** Plain-words summaries, shown on the People screen (mockup A2). */
export const ROLE_SUMMARIES: Record<Role, string> = {
  admin: "Manages people and workspace settings, and can do everything in every project.",
  project_manager: "Creates and runs projects. Cannot change workspace settings.",
  team_member: "Updates their own tasks, raises risks and issues, and sees projects they belong to.",
  stakeholder: "Views reports and approves gates, changes and the charter.",
  guest: "Sees only what is shared with them. Access ends after 30 days unless extended.",
};

export type ProjectAction =
  | "view"             // open the project, its reports and exports
  | "edit_plan"        // tasks, dates, budget, risks, decisions, meetings
  | "update_own_task"  // status, notes and hours on tasks they own
  | "reply_to_update"  // reply in a project update thread
  | "raise_risk"       // add a new risk or issue (not edit or delete others)
  | "approve"          // stage gates, change requests, the charter
  | "manage_project"   // project settings: close, delete, baseline
  | "invite";          // invite people to this project

export type WorkspaceAction = "create_project" | "invite" | "manage_workspace";

const PROJECT_CAN: Record<Role, ReadonlySet<ProjectAction>> = {
  admin: new Set(["view", "edit_plan", "update_own_task", "reply_to_update", "raise_risk", "approve", "manage_project", "invite"]),
  project_manager: new Set(["view", "edit_plan", "update_own_task", "reply_to_update", "raise_risk", "approve", "manage_project", "invite"]),
  team_member: new Set(["view", "update_own_task", "reply_to_update", "raise_risk"]),
  stakeholder: new Set(["view", "approve"]),
  guest: new Set(["view"]),
};

const WORKSPACE_CAN: Record<Role, ReadonlySet<WorkspaceAction>> = {
  admin: new Set(["create_project", "invite", "manage_workspace"]),
  project_manager: new Set(["create_project", "invite"]),
  team_member: new Set(),
  stakeholder: new Set(),
  guest: new Set(),
};

/** Higher number, more rights. Used to pick the strongest of several grants. */
const RANK: Record<Role, number> = { guest: 1, stakeholder: 2, team_member: 3, project_manager: 4, admin: 5 };

export const GUEST_DEFAULT_DAYS = 30;

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Anything unrecognised becomes Guest: read-only, never more. */
export function asRole(value: unknown): Role {
  return isRole(value) ? value : "guest";
}

export function roleCan(role: Role | null, action: ProjectAction): boolean {
  return role !== null && PROJECT_CAN[role].has(action);
}

export function workspaceRoleCan(role: Role | null, action: WorkspaceAction): boolean {
  return role !== null && WORKSPACE_CAN[role].has(action);
}

/** Admins can give any role; Project managers can bring in Team members,
 *  Stakeholders and Guests (Karissa's decision 3); nobody else invites. */
export function canInviteAs(inviter: Role | null, target: Role): boolean {
  if (inviter === "admin") return true;
  if (inviter === "project_manager") return target === "team_member" || target === "stakeholder" || target === "guest";
  return false;
}

export function strongest(roles: (Role | null)[]): Role | null {
  let best: Role | null = null;
  for (const r of roles) if (r && (!best || RANK[r] > RANK[best])) best = r;
  return best;
}

/** A workspace member's role: the new column if set, otherwise from the old
 *  admin/member column (Admin stays Admin, Member becomes Project manager). */
export function workspaceRoleOf(row: { role: string | null; access_role: string | null }): Role {
  if (row.access_role !== null) return asRole(row.access_role);
  return row.role === "admin" ? "admin" : "project_manager";
}

/** Admins and Project managers see every project in their workspace. The
 *  other roles only see projects they have been added to. */
export function seesWholeWorkspace(role: Role): boolean {
  return role === "admin" || role === "project_manager";
}

/** Default end date for a new guest: 30 days from now (decision 4). */
export function guestExpiry(from: Date = new Date()): Date {
  return new Date(from.getTime() + GUEST_DEFAULT_DAYS * 24 * 60 * 60 * 1000);
}

type OwnerRow = { owner_id: string; workspace_id: string | null };
type WorkspaceRoleRow = { role: string | null; access_role: string | null };
type ProjectMemberRow = { access_role: string | null; expired: boolean };

type Grants = { role: Role | null; creator: boolean; pmHere: boolean };

/**
 * The person's role in one project, by the five-role rules, or null when
 * they have no access. Rule 1 comes first: no access today means null.
 */
export async function projectRole(database: DatabaseConnection, userId: string, projectId: string): Promise<Role | null> {
  return (await projectGrants(database, userId, projectId)).role;
}

async function projectGrants(database: DatabaseConnection, userId: string, projectId: string): Promise<Grants> {
  const none: Grants = { role: null, creator: false, pmHere: false };
  if (!(await hasProjectAccessToday(userId, projectId))) return none;

  const [project] = await database.sql<OwnerRow>`SELECT owner_id, workspace_id FROM projects WHERE id = ${projectId}`;
  if (!project) return none;

  // The workspace grant counts only where workspace sharing is on today
  // (access_mode v2), so roles can never widen access on their own.
  let wsRole: Role | null = null;
  if (project.workspace_id && (await getAccessMode(database)) === "v2") {
    const [ws] = await database.sql<WorkspaceRoleRow>`
      SELECT role, access_role FROM workspace_members
      WHERE workspace_id = ${project.workspace_id} AND user_id = ${userId}
        AND status = 'active' AND deleted_at IS NULL
    `;
    if (ws) wsRole = workspaceRoleOf(ws);
  }

  const [pm] = await database.sql<ProjectMemberRow>`
    SELECT access_role, (access_expires_at IS NOT NULL AND access_expires_at <= now()) AS expired
    FROM project_members
    WHERE project_id = ${projectId} AND user_id = ${userId} AND status = 'active'
  `;
  let memberRole: Role | null = null;
  if (pm && !pm.expired) {
    if (pm.access_role !== null) memberRole = asRole(pm.access_role); // chosen for this project
    else memberRole = wsRole ?? "project_manager";                  // today's full rights, or their workspace role
  }

  const creator = project.owner_id === userId;
  return {
    role: strongest([creator ? "project_manager" : null, wsRole && seesWholeWorkspace(wsRole) ? wsRole : null, memberRole]),
    creator,
    pmHere: !!pm && !pm.expired && pm.access_role === "project_manager",
  };
}

/**
 * The one check endpoints will call (step 3). With roles_mode 'off' it
 * returns exactly what the endpoint's current check returns, so nothing
 * changes. With 'on' it follows the approved table, inside rule 1 (never
 * a project today's rule hides) and rule 5 (project settings stay tight).
 */
export async function checkProject(
  database: DatabaseConnection,
  userId: string,
  projectId: string,
  action: ProjectAction,
  todaysCheck: () => Promise<boolean>,
): Promise<boolean> {
  if ((await getRolesMode(database)) !== "on") return todaysCheck();
  if (action === "manage_project") return canManageProject(database, userId, projectId);
  return roleCan(await projectRole(database, userId, projectId), action);
}

/** Rule 5: project settings are for a workspace Admin, the project's
 *  creator, or someone made Project manager on this one project. */
export async function canManageProject(database: DatabaseConnection, userId: string, projectId: string): Promise<boolean> {
  const g = await projectGrants(database, userId, projectId);
  return g.role !== null && (g.role === "admin" || g.creator || g.pmHere);
}

// ---------- Step 3, batch 2: refusing changes a role does not allow ----------

/** Plain, kind words for each refusal. No codes. */
export const ROLE_REFUSALS: Record<ProjectAction, string> = {
  view: "This project was not found.",
  edit_plan: "Your role on this project does not include this change. Ask a project manager if something needs updating.",
  update_own_task: "You can update the status, notes and hours of your own tasks. Ask a project manager to change anything else.",
  reply_to_update: "Your role lets you read this conversation. A project team member can reply.",
  raise_risk: "Your role on this project lets you see it, not add to it. Ask a project manager if something needs adding.",
  approve: "Only stakeholders, project managers and admins can approve this.",
  manage_project: "Only an admin, the project's creator, or its project manager can change this.",
  invite: "Only admins and project managers can invite people.",
};

/** True when the role allows it, and always true while roles_mode is 'off'
 *  (the endpoint's own access check still runs first, as today). */
export async function roleAllows(userId: string, projectId: string, action: ProjectAction): Promise<boolean> {
  const database = db();
  if ((await getRolesMode(database)) !== "on") return true;
  return roleCan(await projectRole(database, userId, projectId), action);
}

/**
 * Called right after an endpoint's "can they open this project?" check.
 * Returns null to carry on, or the response to send. With roles_mode
 * 'off' it always returns null, so the endpoint behaves exactly as today.
 */
export async function refuseUnlessRole(userId: string, projectId: string, action: ProjectAction): Promise<Response | null> {
  const database = db();
  if ((await getRolesMode(database)) !== "on") return null;
  const role = await projectRole(database, userId, projectId);
  if (role === null) return json({ error: "Not found" }, { status: 404 });
  if (roleCan(role, action)) return null;
  return json({ error: ROLE_REFUSALS[action] }, { status: 403 });
}

/** The task fields a Team member may change on a task assigned to them. */
export const OWN_TASK_FIELDS: ReadonlySet<string> = new Set(["id", "status", "description", "effortHours"]);

/** Which action a task change needs: editing your own task's status, notes
 *  or hours is update_own_task; anything else is edit_plan. */
export function taskChangeAction(userId: string, task: { owner_user_id: string | null }, changedKeys: string[]): ProjectAction {
  const own = task.owner_user_id !== null && task.owner_user_id === userId;
  return own && changedKeys.every((k) => OWN_TASK_FIELDS.has(k)) ? "update_own_task" : "edit_plan";
}

// ---------- Step 3, batch 3: invitations and role changes ----------

export const INVITE_LIMIT_REFUSAL =
  "Project managers can invite team members, stakeholders and guests. Ask an admin to add an admin or project manager.";

export async function rolesAreOn(): Promise<boolean> {
  return (await getRolesMode(db())) === "on";
}

/** The role and (for guests) end date chosen for someone, or a plain error. */
export function parseRoleChoice(body: { accessRole?: unknown; accessExpiresAt?: unknown }, now: Date = new Date()):
  { role: Role; expiresAt: Date | null } | { error: string } {
  const raw = body.accessRole ?? "team_member";
  if (!isRole(raw)) return { error: "Choose a role: Admin, Project manager, Team member, Stakeholder or Guest." };
  if (raw !== "guest") return { role: raw, expiresAt: null };
  if (body.accessExpiresAt === undefined || body.accessExpiresAt === null) return { role: raw, expiresAt: guestExpiry(now) };
  const when = new Date(String(body.accessExpiresAt));
  if (Number.isNaN(when.getTime()) || when.getTime() <= now.getTime()) {
    return { error: "Choose an end date in the future for this guest." };
  }
  return { role: raw, expiresAt: when };
}

/**
 * Decision 3: Admins invite anyone anywhere; a Project manager invites to
 * projects they created or were made Project manager on, as Team member,
 * Stakeholder or Guest only. `current` is the person's chosen role there now
 * (null for someone new, or added before roles and not given one yet), if
 * they are already on the project (a Project manager cannot change an
 * Admin's or another Project manager's role either).
 */
export async function refuseInvite(userId: string, projectId: string, target: Role, current: Role | null = null): Promise<Response | null> {
  const g = await projectGrants(db(), userId, projectId);
  if (g.role === null) return json({ error: "Not found" }, { status: 404 });
  const inviter = inviterOf(g);
  if (!inviter) return json({ error: ROLE_REFUSALS.invite }, { status: 403 });
  if (!canInviteAs(inviter, target) || (current !== null && !canInviteAs(inviter, current))) {
    return json({ error: INVITE_LIMIT_REFUSAL }, { status: 403 });
  }
  return null;
}

function inviterOf(g: Grants): Role | null {
  return g.role === "admin" ? "admin" : g.creator || g.pmHere ? "project_manager" : null;
}

/** The roles this person may give on this project (none if they cannot invite). */
export async function rolesYouCanGive(userId: string, projectId: string): Promise<Role[]> {
  const inviter = inviterOf(await projectGrants(db(), userId, projectId));
  return ROLES.filter((r) => canInviteAs(inviter, r));
}

/** The decision change that counts as approving: recording the outcome. */
export function decisionChangeAction(action: unknown): ProjectAction {
  return action === "confirm" ? "approve" : "edit_plan";
}

/** Change requests: a CCB sign-off, or deciding approved / rejected, is an
 *  approval; any other change is a plan change. */
export function changeRequestAction(body: Record<string, unknown>): ProjectAction {
  if (body.ccbSignOff) return "approve";
  const keys = Object.keys(body).filter((k) => k !== "id");
  if (keys.length === 1 && keys[0] === "status" && (body.status === "approved" || body.status === "rejected")) return "approve";
  return "edit_plan";
}
