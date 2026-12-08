// R6: the workspace domain — display naming, membership reads, the
// invite lifecycle (Marshall's spec, plan §1.3 item 5 + SR-1.1–1.7), and
// the membership lifecycle (removal / leaving / roles / transfer,
// SR-5.1/5.2). Everything here reads membership from the database at
// call time; nothing is cached in a cookie or a client (SR-3.4).
//
// Removal is SOFT from birth (R6 Choice 5): the row gains deleted_at,
// every reader filters it out, and the partial unique indexes were
// rebuilt by the R6 migration to exclude removed rows, so a later
// re-invite creates a fresh row with its own lifecycle. Decline and
// revoke, by contrast, DELETE the invited row (SR-5.5) — a person who
// was never a member leaves no membership record.

import crypto from "node:crypto";
import { sendEmail } from "./notify.ts";
import { brandedEmailHtml } from "./emailTemplate.ts";
import { getSiteUrl } from "./env.ts";
import { logActivity } from "./activity.ts";
import { getWorkspaceRole } from "./ownership.ts";
import { FREE_VIEWER_LIMIT, MEMBER_LIMIT_PER_WORKSPACE } from "./billing.ts";
import { getRolesMode } from "./flags.ts";
import { fmtDay } from "./format.ts";

export const INVITE_EXPIRY_DAYS = 7;
export const INVITE_RESEND_COOLDOWN_HOURS = 24;
export const INVITE_SENDS_PER_DAY = 10;

export function hashInviteToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/** How a person's name reads in product copy: their display name when
 *  they set one, else their email address (the same fallback the app
 *  already uses for people who never filled in a profile). */
export function displayNameOf(user: { display_name?: string | null; email: string }): string {
  const name = (user.display_name ?? "").trim();
  return name || user.email;
}

export async function getWorkspaceRow(database: any, workspaceId: string) {
  const [ws] = await database.sql`
    SELECT w.id, w.name, w.created_by, w.created_at,
           u.display_name AS creator_display_name, u.email AS creator_email
    FROM workspaces w JOIN users u ON u.id = w.created_by
    WHERE w.id = ${workspaceId}
  `;
  return ws ?? null;
}

/** The name every surface shows for a workspace: the Admin-set name, or
 *  the fallback "{creator}'s team" (R6 Choice 1). The word "workspace"
 *  stays out of the chrome; this is the one place the fallback lives. */
export function workspaceDisplayName(ws: { name: string | null; creator_display_name: string | null; creator_email: string }): string {
  const set = (ws.name ?? "").trim();
  if (set) return set;
  return `${displayNameOf({ display_name: ws.creator_display_name, email: ws.creator_email })}'s team`;
}

/** The workspaces a person is an active member of, with their role and
 *  the name every surface shows. Programs (redesign, mockup R28) reads
 *  its workspace scope from here so its own SQL names no workspace table. */
export async function listMyWorkspaces(database: any, userId: string): Promise<{ id: string; name: string; role: "admin" | "member" }[]> {
  const rows = await database.sql`
    SELECT w.id, w.name, wm.role, u.display_name AS creator_display_name, u.email AS creator_email
    FROM workspace_members wm
    JOIN workspaces w ON w.id = wm.workspace_id
    JOIN users u ON u.id = w.created_by
    WHERE wm.user_id = ${userId} AND wm.status = 'active' AND wm.deleted_at IS NULL
    ORDER BY w.created_at
  `;
  return (rows as any[])
    .filter((r) => r.role === "admin" || r.role === "member")
    .map((r) => ({ id: r.id, name: workspaceDisplayName(r), role: r.role }));
}

/** Seats the cap counts: active members + live (unexpired) invitations.
 *  Pending invites count toward the cap so it cannot be outrun by
 *  invitations (§2.9). Removed rows never count. */
export async function countWorkspaceSeats(database: any, workspaceId: string, kind: "member" | "free" = "member"): Promise<number> {
  // Five roles: with roles on, Stakeholders and Guests are free and counted
  // apart ("free"); everyone else, including rows with no role chosen yet,
  // uses a member spot. With roles off, everyone is a member, as before.
  const rolesOn = (await getRolesMode(database)) === "on";
  if (!rolesOn && kind === "free") return 0;
  const [{ count }] = await database.sql`
    SELECT count(*)::int AS count FROM workspace_members
    WHERE workspace_id = ${workspaceId} AND deleted_at IS NULL
      AND (status = 'active' OR (status = 'invited' AND invited_at > now() - (${INVITE_EXPIRY_DAYS} || ' days')::interval))
      AND (${!rolesOn} OR (COALESCE(access_role, '') IN ('stakeholder', 'guest')) = ${kind === "free"})
  `;
  return count;
}

export const FREE_VIEWER_LIMIT_MESSAGE =
  `Your team can have up to ${FREE_VIEWER_LIMIT} stakeholders and guests. Contact us if you need more.`;

/** Room for one more person in this role? Null when there is; a plain refusal when not. */
export async function workspaceRoomFor(database: any, workspaceId: string, role: string | null | undefined): Promise<string | null> {
  const free = (await getRolesMode(database)) === "on" && (role === "stakeholder" || role === "guest");
  if (free) return (await countWorkspaceSeats(database, workspaceId, "free")) >= FREE_VIEWER_LIMIT ? FREE_VIEWER_LIMIT_MESSAGE : null;
  return (await countWorkspaceSeats(database, workspaceId)) >= MEMBER_LIMIT_PER_WORKSPACE
    ? `Your workspace is at its ${MEMBER_LIMIT_PER_WORKSPACE}-member limit. Remove someone, or contact us for larger teams.`
    : null;
}

/** Expiry is lazy (no sweeper in R6, stated plainly in the package):
 *  expired invited rows are deleted on any read or invite action in
 *  their workspace. Returns how many were removed. */
export async function purgeExpiredInvites(database: any, workspaceId: string): Promise<number> {
  const rows = await database.sql`
    DELETE FROM workspace_members
    WHERE workspace_id = ${workspaceId} AND status = 'invited' AND deleted_at IS NULL
      AND invited_at <= now() - (${INVITE_EXPIRY_DAYS} || ' days')::interval
    RETURNING id
  `;
  return rows.length;
}

export async function listActiveMembers(database: any, workspaceId: string) {
  return database.sql`
    SELECT wm.id AS row_id, wm.user_id, wm.role, wm.joined_at,
           u.email, u.display_name
    FROM workspace_members wm JOIN users u ON u.id = wm.user_id
    WHERE wm.workspace_id = ${workspaceId} AND wm.status = 'active' AND wm.deleted_at IS NULL
    ORDER BY wm.joined_at ASC NULLS LAST, wm.id ASC
  `;
}

/** Writes a membership fact into the activity log of every project in
 *  the workspace — the activity log is per-project (its project_id is
 *  NOT NULL), and a join/removal genuinely concerns each project's
 *  people. Summaries are written for the humans reading those logs. */
export async function logWorkspaceEvent(
  database: any,
  workspaceId: string,
  params: { entityId: string; entityTitle: string | null; action: "created" | "updated" | "deleted"; summary: string }
): Promise<void> {
  const projects = await database.sql`SELECT id FROM projects WHERE workspace_id = ${workspaceId} AND deleted_at IS NULL`;
  for (const p of projects as any[]) {
    await logActivity(database, {
      projectId: p.id,
      entityType: "member",
      entityId: params.entityId,
      entityTitle: params.entityTitle,
      action: params.action,
      summary: params.summary,
    });
  }
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

export type InviteResult =
  | { ok: true; row: any; rawToken: string; existingUser: boolean }
  | { ok: false; status: number; error: string };

async function sendInviteEmail(params: {
  email: string; inviterName: string; workspaceName: string; rawToken: string; expiresAt: Date;
}): Promise<void> {
  const link = `${getSiteUrl()}/invite/${encodeURIComponent(params.rawToken)}`;
  const expiry = fmtDay(params.expiresAt, { long: true });
  // v224: text part unchanged; branded HTML part with the invite link
  // as its one button.
  const html = brandedEmailHtml({
    headline: "You've been invited",
    intro: [
      `Hi — ${params.inviterName} invited you to join ${params.workspaceName} on Tasketra, the project workspace their team works in. If you accept, you'll be a member of the workspace and able to see and work on its projects. Your email address came from ${params.inviterName}; nothing about their projects — no names, no contents — is shared in this invitation.`,
    ],
    cta: { label: "Review the invitation", url: link },
    outro: [
      `This invitation expires on ${expiry}. If you weren't expecting it, you can decline it on that page, or simply ignore this email — ignoring it creates no account and shares nothing.`,
    ],
  });
  await sendEmail(
    params.email,
    `${params.inviterName} invited you to ${params.workspaceName} on Tasketra`,
    `Hi — ${params.inviterName} invited you to join ${params.workspaceName} on Tasketra, the project workspace their team works in. If you accept, you'll be a member of the workspace and able to see and work on its projects. Your email address came from ${params.inviterName}; nothing about their projects — no names, no contents — is shared in this invitation. Review and respond to the invitation: ${link}. This invitation expires on ${expiry}. If you weren't expecting it, you can decline it on that page, or simply ignore this email — ignoring it creates no account and shares nothing. — Tasketra`,
    undefined,
    html
  );
}

/** Creates an invited row + token and sends the §2.3.4 email. The caller
 *  has already established the actor is a workspace Admin. */
export async function createWorkspaceInvite(
  database: any,
  params: { workspaceId: string; email: string; invitedBy: string; accessRole?: string }
): Promise<InviteResult> {
  const email = params.email.trim().toLowerCase();
  await purgeExpiredInvites(database, params.workspaceId);

  const [existingUser] = await database.sql`SELECT id, email, display_name FROM users WHERE email = ${email}`;

  // Already an active member? The invite would be a no-op with a
  // confusing email attached — refuse plainly instead.
  if (existingUser) {
    const [member] = await database.sql`
      SELECT id FROM workspace_members
      WHERE workspace_id = ${params.workspaceId} AND user_id = ${existingUser.id} AND status = 'active' AND deleted_at IS NULL
    `;
    if (member) return { ok: false, status: 400, error: `${email} is already a member of this workspace.` };
  }
  const [pending] = await database.sql`
    SELECT id FROM workspace_members
    WHERE workspace_id = ${params.workspaceId} AND invited_email = ${email} AND status = 'invited' AND deleted_at IS NULL
  `;
  if (pending) return { ok: false, status: 400, error: `${email} already has a pending invitation. Resend it from People instead.` };

  const noRoom = await workspaceRoomFor(database, params.workspaceId, params.accessRole);
  if (noRoom) return { ok: false, status: 402, error: noRoom };

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const [row] = await database.sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, invite_token_hash, invited_by, invited_at)
    VALUES (${params.workspaceId}, ${existingUser?.id ?? null}, ${email}, 'member', 'invited', ${hashInviteToken(rawToken)}, ${params.invitedBy}, now())
    RETURNING id, workspace_id, user_id, invited_email, role, status, invited_at
  `;
  // Five roles: the chosen role rides on the invitation row, which becomes
  // the membership on acceptance. The old column stays in step.
  if (params.accessRole) {
    const oldRole = params.accessRole === "admin" ? "admin" : "member";
    await database.sql`UPDATE workspace_members SET role = ${oldRole}, access_role = ${params.accessRole} WHERE id = ${row.id}`;
    row.role = oldRole;
  }

  const ws = await getWorkspaceRow(database, params.workspaceId);
  const [inviter] = await database.sql`SELECT email, display_name FROM users WHERE id = ${params.invitedBy}`;
  const expiresAt = new Date(new Date(row.invited_at).getTime() + INVITE_EXPIRY_DAYS * 86_400_000);
  await sendInviteEmail({
    email,
    inviterName: inviter ? displayNameOf(inviter) : "A Tasketra user",
    workspaceName: ws ? workspaceDisplayName(ws) : "a team",
    rawToken,
    expiresAt,
  });
  return { ok: true, row, rawToken, existingUser: !!existingUser };
}

/** Resend: a new token replaces the old one in the same write (the old
 *  link dies immediately), the 24h cooldown is honoured, and when the
 *  resender is not the original inviter the invite becomes theirs
 *  (SR-1.6's "resend as yours"). */
export async function resendWorkspaceInvite(
  database: any,
  params: { workspaceId: string; rowId: string; actorId: string; ignoreCooldown?: boolean }
): Promise<InviteResult> {
  const [row] = await database.sql`
    SELECT * FROM workspace_members
    WHERE id = ${params.rowId} AND workspace_id = ${params.workspaceId} AND status = 'invited' AND deleted_at IS NULL
  `;
  if (!row) return { ok: false, status: 404, error: "That invitation is no longer pending." };
  const ageMs = Date.now() - new Date(row.invited_at).getTime();
  if (!params.ignoreCooldown && ageMs < INVITE_RESEND_COOLDOWN_HOURS * 3_600_000) {
    return { ok: false, status: 429, error: "That invitation was sent recently. You can resend it once 24 hours have passed." };
  }
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const [updated] = await database.sql`
    UPDATE workspace_members
    SET invite_token_hash = ${hashInviteToken(rawToken)}, invited_at = now(), invited_by = ${params.actorId}
    WHERE id = ${row.id}
    RETURNING id, workspace_id, user_id, invited_email, role, status, invited_at
  `;
  const ws = await getWorkspaceRow(database, params.workspaceId);
  const [inviter] = await database.sql`SELECT email, display_name FROM users WHERE id = ${params.actorId}`;
  const expiresAt = new Date(new Date(updated.invited_at).getTime() + INVITE_EXPIRY_DAYS * 86_400_000);
  await sendInviteEmail({
    email: row.invited_email,
    inviterName: inviter ? displayNameOf(inviter) : "A Tasketra user",
    workspaceName: ws ? workspaceDisplayName(ws) : "a team",
    rawToken,
    expiresAt,
  });
  return { ok: true, row: updated, rawToken, existingUser: !!row.user_id };
}

/** Revoke (Admin) and decline (invitee) share one mechanic: the invited
 *  row is deleted and its token dies with it (SR-5.5). */
export async function deletePendingInvite(database: any, rowId: string): Promise<boolean> {
  const rows = await database.sql`
    DELETE FROM workspace_members WHERE id = ${rowId} AND status = 'invited' RETURNING id
  `;
  return rows.length > 0;
}

export type InviteLookup =
  | { state: "ok"; row: any; workspace: any; inviter: { email: string; display_name: string | null } | null }
  | { state: "expired" | "suspended" | "gone" };

/** Resolves a raw invite token for the public landing page. Expired rows
 *  are deleted lazily here; suspended rows (inviter departed) resolve to
 *  their own state so the page can say the invitation is unavailable
 *  without disclosing anything new. */
export async function findInviteByToken(database: any, rawToken: string): Promise<InviteLookup> {
  const [row] = await database.sql`
    SELECT * FROM workspace_members WHERE invite_token_hash = ${hashInviteToken(rawToken)} AND status = 'invited' AND deleted_at IS NULL
  `;
  if (!row) return { state: "gone" };
  const expiresAt = new Date(new Date(row.invited_at).getTime() + INVITE_EXPIRY_DAYS * 86_400_000);
  if (expiresAt.getTime() <= Date.now()) {
    await deletePendingInvite(database, row.id);
    return { state: "expired" };
  }
  if (row.invited_by) {
    const [inviterRow] = await database.sql`
      SELECT id FROM workspace_members
      WHERE workspace_id = ${row.workspace_id} AND user_id = ${row.invited_by} AND status = 'active' AND deleted_at IS NULL
    `;
    if (!inviterRow) return { state: "suspended" };
  }
  const workspace = await getWorkspaceRow(database, row.workspace_id);
  if (!workspace) return { state: "gone" };
  const [inviter] = row.invited_by
    ? await database.sql`SELECT email, display_name FROM users WHERE id = ${row.invited_by}`
    : [null];
  return { state: "ok", row, workspace, inviter: inviter ?? null };
}

/** Accept: the only path by which a workspace row becomes active
 *  (SR-1.1). The caller has verified the signed-in user's email matches
 *  the invited address. Links the tasks the picker assigned to this
 *  email (§2.5) and notifies the inviter by email (SR-1.2). */
export async function acceptWorkspaceInvite(
  database: any,
  params: { row: any; user: { id: string; email: string; display_name: string | null } }
): Promise<{ linkedTasks: number }> {
  const { row, user } = params;
  await database.sql`
    UPDATE workspace_members
    SET status = 'active', joined_at = now(), invite_token_hash = NULL, user_id = ${user.id}
    WHERE id = ${row.id}
  `;
  // Tasks assigned to this invite's email from the picker recorded the
  // assignment intent at assignment time; acceptance claims exactly
  // those — this workspace's projects, unlinked, owner text exactly the
  // accepted email (the R1 principle applied at the door).
  const linked = await database.sql`
    UPDATE tasks t SET owner_user_id = ${user.id}, owner_name = ${displayNameOf(user)}
    FROM projects p
    WHERE t.project_id = p.id AND p.workspace_id = ${row.workspace_id}
      AND t.owner_user_id IS NULL AND t.deleted_at IS NULL
      AND lower(btrim(t.owner_name)) = ${row.invited_email}
    RETURNING t.id
  `;
  const ws = await getWorkspaceRow(database, row.workspace_id);
  const wsName = ws ? workspaceDisplayName(ws) : "a team";
  await logWorkspaceEvent(database, row.workspace_id, {
    entityId: row.id,
    entityTitle: row.invited_email,
    action: "created",
    summary: `${displayNameOf(user)} joined ${wsName}`,
  });
  if (row.invited_by) {
    // Settings > Notifications (redesign): skipped if they turned it off.
    const [inviter] = await database.sql`SELECT email FROM users WHERE id = ${row.invited_by} AND email_invite_accepted`;
    if (inviter?.email) {
      await sendEmail(
        inviter.email,
        `${displayNameOf(user)} accepted your invitation to ${wsName}`,
        `${displayNameOf(user)} accepted your invitation and is now a member of ${wsName} on Tasketra. They can see and work on the workspace's projects.`,
        undefined,
        // v224: branded shell, no action link in this notice.
        brandedEmailHtml({
          headline: "Invitation accepted",
          intro: [
            `${displayNameOf(user)} accepted your invitation and is now a member of ${wsName} on Tasketra. They can see and work on the workspace's projects.`,
          ],
        })
      );
    }
  }
  return { linkedTasks: linked.length };
}

// ---------------------------------------------------------------------------
// Membership lifecycle
// ---------------------------------------------------------------------------

/** Soft-removes a membership row and unassigns the member's OPEN tasks
 *  in the workspace (Item 24: unassigned-by-default; completed tasks
 *  keep their attribution via the owner_name display cache). Shared by
 *  Admin removal and self-leave; the caller applies the gates and the
 *  copy. Returns the number of open tasks unassigned. */
export async function softRemoveMembership(
  database: any,
  params: { workspaceId: string; row: any; summary: string }
): Promise<{ unassignedOpenTasks: number }> {
  const { workspaceId, row, summary } = params;
  await database.sql`
    UPDATE workspace_members SET deleted_at = now(), invite_token_hash = NULL WHERE id = ${row.id}
  `;
  let unassigned = 0;
  if (row.user_id) {
    const updated = await database.sql`
      UPDATE tasks t SET owner_user_id = NULL
      FROM projects p
      WHERE t.project_id = p.id AND p.workspace_id = ${workspaceId}
        AND t.owner_user_id = ${row.user_id} AND t.status != 'done' AND t.deleted_at IS NULL
      RETURNING t.id
    `;
    unassigned = updated.length;
  }
  await logWorkspaceEvent(database, workspaceId, {
    entityId: row.id,
    entityTitle: row.invited_email ?? null,
    action: "deleted",
    summary,
  });
  return { unassignedOpenTasks: unassigned };
}

/** Picker validation (§2.5): a user id the "Who?" picker may write as a
 *  task's owner_user_id for this project — an active workspace member of
 *  the project's workspace, a pending invitee who already has an
 *  account, or the project's owner themselves (the owner is pickable
 *  even in a workspace whose membership rows predate provisioning).
 *  Returns the user row (for the dual-written display name) or null. */
export async function resolvePickerOwner(database: any, projectId: string, ownerUserId: string) {
  const [user] = await database.sql`
    SELECT u.id, u.email, u.display_name FROM users u
    WHERE u.id = ${ownerUserId}
      AND (
        u.id = (SELECT owner_id FROM projects WHERE id = ${projectId})
        OR EXISTS (
          SELECT 1 FROM projects p JOIN workspace_members wm ON wm.workspace_id = p.workspace_id
          WHERE p.id = ${projectId} AND wm.user_id = u.id AND wm.deleted_at IS NULL AND wm.status IN ('active', 'invited')
        )
      )
  `;
  return user ?? null;
}

/** Counts active Admins — the last-Admin guard's yardstick (Class C). */
export async function countActiveAdmins(database: any, workspaceId: string): Promise<number> {
  const [{ count }] = await database.sql`
    SELECT count(*)::int AS count FROM workspace_members
    WHERE workspace_id = ${workspaceId} AND role = 'admin' AND status = 'active' AND deleted_at IS NULL
  `;
  return count;
}

/** The People payload for one workspace, from one viewer's seat.
 *  Emails appear only for Admin viewers (Item 10); a member sees names
 *  and roles. Suspended invitations are broken out for Admins (SR-1.6). */
export async function buildPeoplePayload(database: any, workspaceId: string, viewerId: string) {
  await purgeExpiredInvites(database, workspaceId);
  const ws = await getWorkspaceRow(database, workspaceId);
  if (!ws) return null;
  const myRole = await getWorkspaceRole(database, viewerId, workspaceId);
  const viewerIsAdmin = myRole === "admin";

  const members = await listActiveMembers(database, workspaceId);
  const invited = await database.sql`
    SELECT wm.id AS row_id, wm.invited_email, wm.user_id, wm.invited_at, wm.invited_by,
           u.display_name AS inviter_display_name, u.email AS inviter_email
    FROM workspace_members wm LEFT JOIN users u ON u.id = wm.invited_by
    WHERE wm.workspace_id = ${workspaceId} AND wm.status = 'invited' AND wm.deleted_at IS NULL
    ORDER BY wm.invited_at ASC
  `;
  const invitedWithState = [] as any[];
  for (const inv of invited as any[]) {
    let suspended = false;
    if (inv.invited_by) {
      suspended = !(members as any[]).some((m) => m.user_id === inv.invited_by);
    }
    invitedWithState.push({
      rowId: inv.row_id,
      email: inv.invited_email,
      userId: inv.user_id,
      invitedAt: inv.invited_at,
      expiresAt: new Date(new Date(inv.invited_at).getTime() + INVITE_EXPIRY_DAYS * 86_400_000).toISOString(),
      invitedByName: inv.invited_by
        ? displayNameOf({ display_name: inv.inviter_display_name, email: inv.inviter_email ?? "" })
        : null,
      suspended,
    });
  }

  const seatsUsed = await countWorkspaceSeats(database, workspaceId);
  return {
    workspace: {
      id: ws.id,
      name: ws.name,
      displayName: workspaceDisplayName(ws),
      createdBy: ws.created_by,
      cap: MEMBER_LIMIT_PER_WORKSPACE,
      seatsUsed,
    },
    myRole,
    isCreator: ws.created_by === viewerId,
    members: (members as any[]).map((m) => ({
      rowId: m.row_id,
      userId: m.user_id,
      name: displayNameOf(m),
      email: viewerIsAdmin ? m.email : null,
      role: m.role,
      isCreator: m.user_id === ws.created_by,
      joinedAt: m.joined_at,
    })),
    invited: invitedWithState,
  };
}

/** "People on this project" (Panel C): the derived truth list — the
 *  project owner, workspace members (marked), and legacy project members
 *  who are not workspace members (marked, with their CCB flag and legacy
 *  row id, since the CCB toggle stays on legacy rows). */
export async function buildProjectPeople(database: any, projectId: string, viewerId: string) {
  const [project] = await database.sql`
    SELECT p.id, p.owner_id, p.workspace_id, u.email AS owner_email, u.display_name AS owner_display_name
    FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.id = ${projectId}
  `;
  if (!project) return null;
  const people: any[] = [{
    key: `owner:${project.owner_id}`,
    userId: project.owner_id,
    name: displayNameOf({ display_name: project.owner_display_name, email: project.owner_email }),
    email: project.owner_email,
    marker: "Project owner",
    viaWorkspace: false,
    legacyRowId: null,
    isCcbReviewer: false,
  }];
  const seen = new Set<string>([project.owner_id]);

  let workspace: any = null;
  let viewerIsWorkspaceAdmin = false;
  if (project.workspace_id) {
    const ws = await getWorkspaceRow(database, project.workspace_id);
    if (ws) {
      workspace = { id: ws.id, displayName: workspaceDisplayName(ws) };
      viewerIsWorkspaceAdmin = (await getWorkspaceRole(database, viewerId, ws.id)) === "admin";
      const members = await listActiveMembers(database, ws.id);
      for (const m of members as any[]) {
        if (seen.has(m.user_id)) continue;
        seen.add(m.user_id);
        people.push({
          key: `ws:${m.row_id}`,
          userId: m.user_id,
          name: displayNameOf(m),
          email: m.email,
          marker: "via your workspace",
          viaWorkspace: true,
          legacyRowId: null,
          isCcbReviewer: false,
        });
      }
    }
  }
  const legacy = await database.sql`
    SELECT pm.id, pm.user_id, pm.invited_email, pm.status, pm.is_ccb_reviewer, u.display_name
    FROM project_members pm LEFT JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = ${projectId}
    ORDER BY pm.invited_at ASC
  `;
  for (const pm of legacy as any[]) {
    if (pm.user_id && seen.has(pm.user_id)) {
      // Already listed via the workspace — attach the legacy row's CCB
      // flag and id so the toggle still has a row to act on.
      const entry = people.find((p) => p.userId === pm.user_id);
      if (entry) {
        entry.legacyRowId = pm.id;
        entry.isCcbReviewer = !!pm.is_ccb_reviewer;
      }
      continue;
    }
    people.push({
      key: `legacy:${pm.id}`,
      userId: pm.user_id,
      name: pm.user_id ? displayNameOf({ display_name: pm.display_name, email: pm.invited_email }) : pm.invited_email,
      email: pm.invited_email,
      marker: pm.status === "active" ? "added to this project" : "invited to this project",
      viaWorkspace: false,
      legacyRowId: pm.id,
      isCcbReviewer: !!pm.is_ccb_reviewer,
    });
  }
  return { project: { id: project.id, ownerId: project.owner_id, workspaceId: project.workspace_id }, workspace, viewerIsWorkspaceAdmin, people };
}
