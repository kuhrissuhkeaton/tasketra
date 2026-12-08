import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest, verifyPassword } from "../lib/auth.ts";
import { hasProjectAccess, getWorkspaceRole } from "../lib/ownership.ts";
import { isRole, rolesAreOn, type Role } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { FREE_VIEWER_LIMIT } from "../lib/billing.ts";
import { withSentry } from "../lib/sentry.ts";
import { requireVerifiedEmail } from "../lib/emailVerification.ts";
import { checkRateLimit } from "../lib/rate-limit.ts";
import { sendEmail } from "../lib/notify.ts";
import { brandedEmailHtml } from "../lib/emailTemplate.ts";
import {
  INVITE_SENDS_PER_DAY,
  buildPeoplePayload,
  buildProjectPeople,
  countActiveAdmins,
  createWorkspaceInvite,
  deletePendingInvite,
  displayNameOf,
  getWorkspaceRow,
  resendWorkspaceInvite,
  softRemoveMembership,
  workspaceDisplayName,
  acceptWorkspaceInvite,
  logWorkspaceEvent,
  workspaceRoomFor,
  countWorkspaceSeats,
} from "../lib/workspaces.ts";
import { classifyWorkspaceOwnerStrings, confirmMapping, listMappingDecisions, undoMapping } from "../lib/ownerMapping.ts";

// R6: the workspace endpoints — People payloads, the invite lifecycle,
// membership administration (Class C), naming, ownership transfer, and
// the §1.5 owner-mapping surface. Gates follow §5.3's conventions:
// 401 signed-out · 404 when the caller has no relationship to the
// workspace (existence is not confirmed) · 403 for member-administration
// denials by someone who is a member but not an Admin.

type Gate = { error: Response } | { role: string };

async function requireMembership(database: any, userId: string, workspaceId: string): Promise<Gate> {
  const role = await getWorkspaceRole(database, userId, workspaceId);
  if (!role) return { error: json({ error: "Not found" }, { status: 404 }) as Response };
  return { role };
}

async function requireAdmin(database: any, userId: string, workspaceId: string): Promise<Gate> {
  const role = await getWorkspaceRole(database, userId, workspaceId);
  if (!role) return { error: json({ error: "Not found" }, { status: 404 }) as Response };
  if (role !== "admin") return { error: json({ error: "Only a workspace Admin can do that." }, { status: 403 }) as Response };
  return { role };
}

export default withSentry(async (req: Request): Promise<Response> => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  const database = db();
  const url = new URL(req.url);
  const action = url.searchParams.get("action") ?? "";

  // ---- GET: my team summary (Account "Your team" card) -----------------
  if (req.method === "GET" && action === "") {
    const memberships = await database.sql`
      SELECT wm.id AS row_id, wm.workspace_id, wm.role, w.name, w.created_by,
             cu.display_name AS creator_display_name, cu.email AS creator_email
      FROM workspace_members wm
      JOIN workspaces w ON w.id = wm.workspace_id
      JOIN users cu ON cu.id = w.created_by
      WHERE wm.user_id = ${userId} AND wm.status = 'active' AND wm.deleted_at IS NULL
      ORDER BY (w.created_by = ${userId}) DESC, wm.joined_at ASC
    `;
    const mine = (memberships as any[]).map((m) => ({
      rowId: m.row_id,
      workspaceId: m.workspace_id,
      displayName: workspaceDisplayName(m),
      name: m.name,
      role: m.role,
      isCreator: m.created_by === userId,
    }));
    const own = mine.find((m) => m.isCreator) ?? null;
    let ownDetail: any = null;
    if (own) {
      const payload = await buildPeoplePayload(database, own.workspaceId, userId);
      ownDetail = payload
        ? { ...own, cap: payload.workspace.cap, seatsUsed: payload.workspace.seatsUsed }
        : own;
    }
    // Pending invitations addressed to this account (linked at send or at
    // email verification; suspended ones are an Admin's to resolve first,
    // so they are not actionable here and not shown).
    const invitations = await database.sql`
      SELECT wm.workspace_id, wm.invited_at, wm.invited_by, w.name,
             cu.display_name AS creator_display_name, cu.email AS creator_email,
             iu.display_name AS inviter_display_name, iu.email AS inviter_email
      FROM workspace_members wm
      JOIN workspaces w ON w.id = wm.workspace_id
      JOIN users cu ON cu.id = w.created_by
      LEFT JOIN users iu ON iu.id = wm.invited_by
      WHERE wm.user_id = ${userId} AND wm.status = 'invited' AND wm.deleted_at IS NULL
        AND wm.invited_at > now() - interval '7 days'
        AND (wm.invited_by IS NULL OR EXISTS (
          SELECT 1 FROM workspace_members am
          WHERE am.workspace_id = wm.workspace_id AND am.user_id = wm.invited_by AND am.status = 'active' AND am.deleted_at IS NULL
        ))
      ORDER BY wm.invited_at ASC
    `;
    return json({
      ownWorkspace: ownDetail,
      memberships: mine,
      invitations: (invitations as any[]).map((i) => ({
        workspaceId: i.workspace_id,
        displayName: workspaceDisplayName(i),
        inviterName: i.invited_by ? displayNameOf({ display_name: i.inviter_display_name, email: i.inviter_email ?? "" }) : null,
        invitedAt: i.invited_at,
      })),
    });
  }

  // ---- GET: People payload for one workspace ---------------------------
  if (req.method === "GET" && action === "people") {
    const workspaceId = url.searchParams.get("workspaceId");
    const projectId = url.searchParams.get("projectId");
    if (projectId) {
      if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
      const payload = await buildProjectPeople(database, projectId, userId);
      if (!payload) return json({ error: "Not found" }, { status: 404 });
      return json(payload);
    }
    if (!workspaceId) return json({ error: "workspaceId or projectId required" }, { status: 400 });
    const gate = await requireMembership(database, userId, workspaceId);
    if ("error" in gate) return gate.error;
    const payload = await buildPeoplePayload(database, workspaceId, userId);
    if (!payload) return json({ error: "Not found" }, { status: 404 });
    // The mapping entry point's count is an Admin surface (§2.4.2).
    let mappingPending = 0;
    if (gate.role === "admin") {
      mappingPending = (await classifyWorkspaceOwnerStrings(database, workspaceId)).length;
    }
    // Five roles: with roles on, each person's role (and each invitation's).
    // A row with no role yet reads as today: admin stays Admin, member is
    // Project manager (decision 1).
    if (await rolesAreOn()) {
      const rows = await database.sql`
        SELECT id, role, access_role FROM workspace_members WHERE workspace_id = ${workspaceId} AND deleted_at IS NULL
      `;
      const roleOf = new Map<string, Role>((rows as any[]).map((r) => [
        r.id, isRole(r.access_role) ? r.access_role : r.role === "admin" ? "admin" : "project_manager",
      ]));
      return json({
        ...payload,
        mappingPending,
        rolesOn: true,
        // Stakeholders and Guests are free: counted apart from member spots.
        freeUsed: await countWorkspaceSeats(database, workspaceId, "free"),
        freeCap: FREE_VIEWER_LIMIT,
        members: payload.members.map((m: any) => ({ ...m, accessRole: roleOf.get(m.rowId) ?? "project_manager" })),
        invited: payload.invited.map((i: any) => ({ ...i, accessRole: roleOf.get(i.rowId) ?? "team_member" })),
      });
    }
    return json({ ...payload, mappingPending });
  }

  // ---- GET: the owner-mapping preview + Sorted list (Admin) ------------
  if (req.method === "GET" && action === "mapping") {
    const workspaceId = url.searchParams.get("workspaceId");
    if (!workspaceId) return json({ error: "workspaceId required" }, { status: 400 });
    const gate = await requireAdmin(database, userId, workspaceId);
    if ("error" in gate) return gate.error;
    const [preview, sorted] = await Promise.all([
      classifyWorkspaceOwnerStrings(database, workspaceId),
      listMappingDecisions(database, workspaceId),
    ]);
    return json({ preview, sorted });
  }

  if (req.method === "POST") {
    const body = (await req.json().catch(() => null)) as any;

    // ---- invite ---------------------------------------------------------
    if (action === "invite") {
      const workspaceId = body?.workspaceId;
      const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!workspaceId || !email) return json({ error: "workspaceId and email are required." }, { status: 400 });
      const unverified = await requireVerifiedEmail(database, userId);
      if (unverified) return unverified;
      const gate = await requireAdmin(database, userId, workspaceId);
      if ("error" in gate) return gate.error;
      const allowed = await checkRateLimit(database, `ws-invite-send:${userId}:${workspaceId}`, INVITE_SENDS_PER_DAY, 24 * 60);
      if (!allowed) return json({ error: "You've sent a lot of invitations today. Try again tomorrow." }, { status: 429 });
      // Five roles: with roles on, an Admin chooses the role (Team member if none).
      let accessRole: Role | undefined;
      if (await rolesAreOn()) {
        const raw = body?.role ?? "team_member";
        if (!isRole(raw)) return json({ error: "Choose a role: Admin, Project manager, Team member, Stakeholder or Guest." }, { status: 400 });
        accessRole = raw;
      }
      const result = await createWorkspaceInvite(database, { workspaceId, email, invitedBy: userId, accessRole });
      if (!result.ok) return json({ error: result.error }, { status: result.status });
      return json({
        ok: true,
        member: { rowId: result.row.id, email, status: "invited" },
        toast: `Invitation sent to ${email}. They'll see your team name and your name — nothing else.`,
      }, { status: 201 });
    }

    // ---- resend / revoke / suspended remedies ---------------------------
    if (action === "resend" || action === "revoke" || action === "suspended") {
      const workspaceId = body?.workspaceId;
      const rowId = body?.rowId;
      if (!workspaceId || !rowId) return json({ error: "workspaceId and rowId are required." }, { status: 400 });
      const gate = await requireAdmin(database, userId, workspaceId);
      if ("error" in gate) return gate.error;
      if (action === "revoke") {
        const gone = await deletePendingInvite(database, rowId);
        return gone ? json({ ok: true }) : json({ error: "That invitation is no longer pending." }, { status: 404 });
      }
      if (action === "suspended" && body?.remedy === "withdraw") {
        const gone = await deletePendingInvite(database, rowId);
        return gone ? json({ ok: true }) : json({ error: "That invitation is no longer pending." }, { status: 404 });
      }
      // resend (also the suspended remedy "resend as yours": the resend
      // re-attributes invited_by to the actor; a suspended invite's
      // remedy is not held to the cooldown).
      const result = await resendWorkspaceInvite(database, {
        workspaceId, rowId, actorId: userId, ignoreCooldown: action === "suspended",
      });
      if (!result.ok) return json({ error: result.error }, { status: result.status });
      return json({ ok: true });
    }

    // ---- rename -----------------------------------------------------------
    if (action === "rename") {
      const workspaceId = body?.workspaceId;
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      if (!workspaceId) return json({ error: "workspaceId required" }, { status: 400 });
      if (!name) return json({ error: "Team name can't be empty." }, { status: 400 });
      const gate = await requireAdmin(database, userId, workspaceId);
      if ("error" in gate) return gate.error;
      await database.sql`UPDATE workspaces SET name = ${name} WHERE id = ${workspaceId}`;
      return json({ ok: true });
    }

    // ---- role change ------------------------------------------------------
    if (action === "role") {
      const workspaceId = body?.workspaceId;
      const rowId = body?.rowId;
      const role = body?.role;
      // Five roles: with roles on, any of the five; otherwise admin or member, as today.
      const rolesOn = await rolesAreOn();
      const validRole = rolesOn ? isRole(role) || role === "member" : role === "admin" || role === "member";
      if (!workspaceId || !rowId || !validRole) {
        return json({ error: "workspaceId, rowId and a valid role are required." }, { status: 400 });
      }
      const gate = await requireAdmin(database, userId, workspaceId);
      if ("error" in gate) return gate.error;
      const [row] = await database.sql`
        SELECT * FROM workspace_members WHERE id = ${rowId} AND workspace_id = ${workspaceId} AND status = 'active' AND deleted_at IS NULL
      `;
      if (!row) return json({ error: "Not found" }, { status: 404 });
      if (row.role === "admin" && role !== "admin") {
        // The last-Admin guard is a hard block (Class C, SR-3.5) — a
        // sole Admin cannot demote anyone, themselves included, into a
        // zero-Admin workspace. With other Admins present, a
        // self-demotion is an ordinary demotion.
        if ((await countActiveAdmins(database, workspaceId)) <= 1) {
          return json({ error: "This workspace needs at least one Admin. Promote someone else first." }, { status: 400 });
        }
      }
      if (rolesOn) {
        // Moving between free (Stakeholder, Guest) and member roles needs
        // room in the group they are moving into.
        const target = role === "member" ? "project_manager" : role;
        const isFree = (r: string | null) => r === "stakeholder" || r === "guest";
        if (isFree(row.access_role) !== isFree(target)) {
          const noRoom = await workspaceRoomFor(database, workspaceId, target);
          if (noRoom) return json({ error: noRoom }, { status: 402 });
        }
        // The old column stays in step (admin only for Admins), so every
        // existing Admin check and the last-Admin guard keep working.
        const accessRole = role === "member" ? "project_manager" : role;
        await database.sql`UPDATE workspace_members SET role = ${accessRole === "admin" ? "admin" : "member"}, access_role = ${accessRole} WHERE id = ${rowId}`;
      } else {
        await database.sql`UPDATE workspace_members SET role = ${role} WHERE id = ${rowId}`;
      }
      return json({ ok: true });
    }

    // ---- ownership transfer (creator only, password-confirmed) ------------
    if (action === "transfer") {
      const workspaceId = body?.workspaceId;
      const newOwnerId = body?.newOwnerId;
      const password = typeof body?.password === "string" ? body.password : "";
      if (!workspaceId || !newOwnerId) return json({ error: "workspaceId and newOwnerId are required." }, { status: 400 });
      const ws = await getWorkspaceRow(database, workspaceId);
      if (!ws) return json({ error: "Not found" }, { status: 404 });
      if (ws.created_by !== userId) {
        // Membership is not confirmed to non-members; a member who is not
        // the creator gets the administration denial.
        const gate = await requireMembership(database, userId, workspaceId);
        if ("error" in gate) return gate.error;
        return json({ error: "Only the workspace owner can transfer ownership." }, { status: 403 });
      }
      const [me] = await database.sql`SELECT email, display_name, password_hash FROM users WHERE id = ${userId}`;
      if (!me || !(await verifyPassword(password, me.password_hash))) {
        return json({ error: "That password isn't right." }, { status: 400 });
      }
      const [target] = await database.sql`
        SELECT wm.user_id, u.email, u.display_name FROM workspace_members wm JOIN users u ON u.id = wm.user_id
        WHERE wm.workspace_id = ${workspaceId} AND wm.user_id = ${newOwnerId}
          AND wm.status = 'active' AND wm.deleted_at IS NULL AND wm.role = 'admin'
      `;
      if (!target) return json({ error: "Ownership can only move to an existing Admin of this workspace." }, { status: 400 });
      await database.sql`UPDATE workspaces SET created_by = ${newOwnerId} WHERE id = ${workspaceId}`;
      const wsName = workspaceDisplayName(ws);
      const fromName = displayNameOf(me as any);
      const toName = displayNameOf(target as any);
      await logWorkspaceEvent(database, workspaceId, {
        entityId: workspaceId, entityTitle: wsName, action: "updated",
        summary: `Ownership of ${wsName} moved from ${fromName} to ${toName}`,
      });
      // v224: text parts unchanged; branded shells (notices, no action links).
      await sendEmail(me.email, `You transferred ownership of ${wsName}`, `You transferred ownership of ${wsName} on Tasketra to ${toName}. You remain a member and an Admin of the workspace.`, undefined, brandedEmailHtml({
        headline: "Ownership transferred",
        intro: [`You transferred ownership of ${wsName} on Tasketra to ${toName}. You remain a member and an Admin of the workspace.`],
      }));
      await sendEmail(target.email, `You now own ${wsName} on Tasketra`, `${fromName} transferred ownership of ${wsName} to you. The workspace's projects, members, and history are unchanged; its plan is now covered by your account.`, undefined, brandedEmailHtml({
        headline: `You now own ${wsName}`,
        intro: [`${fromName} transferred ownership of ${wsName} to you. The workspace's projects, members, and history are unchanged; its plan is now covered by your account.`],
      }));
      return json({ ok: true });
    }

    // ---- in-app accept / decline (user-linked invited rows) ---------------
    if (action === "respond") {
      const workspaceId = body?.workspaceId;
      const accept = body?.accept === true;
      if (!workspaceId) return json({ error: "workspaceId required" }, { status: 400 });
      const [row] = await database.sql`
        SELECT * FROM workspace_members
        WHERE workspace_id = ${workspaceId} AND user_id = ${userId} AND status = 'invited' AND deleted_at IS NULL
      `;
      if (!row) return json({ error: "No pending invitation for this workspace." }, { status: 404 });
      if (!accept) {
        await deletePendingInvite(database, row.id);
        return json({ ok: true });
      }
      const unverified = await requireVerifiedEmail(database, userId);
      if (unverified) return unverified;
      const [me] = await database.sql`SELECT id, email, display_name, email_verified_at FROM users WHERE id = ${userId}`;
      if (!me) return json({ error: "Not found" }, { status: 404 });
      if (row.invited_email && row.invited_email !== me.email) {
        return json({ error: "This invitation was sent to a different address and cannot be accepted from your account." }, { status: 403 });
      }
      await acceptWorkspaceInvite(database, { row, user: me as any });
      return json({ ok: true });
    }

    // ---- mapping confirm / undo (Admin) -----------------------------------
    if (action === "mapping-confirm" || action === "mapping-undo") {
      if (action === "mapping-undo") {
        const batchId = body?.batchId;
        if (!batchId) return json({ error: "batchId required" }, { status: 400 });
        const [rec] = await database.sql`SELECT workspace_id FROM task_owner_mappings WHERE batch_id = ${batchId} LIMIT 1`;
        if (!rec) return json({ error: "Not found" }, { status: 404 });
        const gate = await requireAdmin(database, userId, rec.workspace_id);
        if ("error" in gate) return gate.error;
        const result = await undoMapping(database, { batchId, actorId: userId });
        return json({ ok: true, ...result });
      }
      const workspaceId = body?.workspaceId;
      const ownerText = typeof body?.ownerText === "string" ? body.ownerText : "";
      const decision = body?.decision;
      if (!workspaceId || !ownerText || (decision !== "member" && decision !== "stakeholder" && decision !== "text")) {
        return json({ error: "workspaceId, ownerText and a valid decision are required." }, { status: 400 });
      }
      const gate = await requireAdmin(database, userId, workspaceId);
      if ("error" in gate) return gate.error;
      let memberUserId: string | null = null;
      if (decision === "member") {
        memberUserId = typeof body?.memberUserId === "string" ? body.memberUserId : null;
        if (!memberUserId) return json({ error: "memberUserId is required for a member decision." }, { status: 400 });
        const role = await getWorkspaceRole(database, memberUserId, workspaceId);
        if (!role) return json({ error: "That person is not an active member of this workspace." }, { status: 400 });
      }
      const result = await confirmMapping(database, { workspaceId, ownerText, decision, memberUserId, decidedBy: userId });
      return json({ ok: true, ...result });
    }

    return json({ error: "Unknown action" }, { status: 400 });
  }

  // ---- DELETE: remove a member (Admin) or leave (self) -------------------
  if (req.method === "DELETE") {
    const workspaceId = url.searchParams.get("workspaceId");
    const rowId = url.searchParams.get("rowId");
    if (!workspaceId || !rowId) return json({ error: "workspaceId and rowId required" }, { status: 400 });
    const [row] = await database.sql`
      SELECT * FROM workspace_members WHERE id = ${rowId} AND workspace_id = ${workspaceId} AND status = 'active' AND deleted_at IS NULL
    `;
    if (!row) return json({ error: "Not found" }, { status: 404 });
    const ws = await getWorkspaceRow(database, workspaceId);
    if (!ws) return json({ error: "Not found" }, { status: 404 });
    const isSelf = row.user_id === userId;
    if (!isSelf) {
      const gate = await requireAdmin(database, userId, workspaceId);
      if ("error" in gate) return gate.error;
      if (row.user_id === ws.created_by) {
        return json({ error: "The workspace owner can't be removed. They can transfer ownership first." }, { status: 400 });
      }
      if (row.role === "admin" && (await countActiveAdmins(database, workspaceId)) <= 1) {
        return json({ error: "This workspace needs at least one Admin. Promote someone else first." }, { status: 400 });
      }
    } else {
      if (row.user_id === ws.created_by) {
        return json({ error: "You own this workspace. Transfer ownership, or delete your account, to leave it." }, { status: 400 });
      }
      if (row.role === "admin" && (await countActiveAdmins(database, workspaceId)) <= 1) {
        return json({ error: "You're the only Admin. Promote someone else before leaving." }, { status: 400 });
      }
    }
    const [target] = row.user_id
      ? await database.sql`SELECT email, display_name FROM users WHERE id = ${row.user_id}`
      : [null];
    const targetName = target ? displayNameOf(target as any) : row.invited_email ?? "A member";
    const wsName = workspaceDisplayName(ws);
    const result = await softRemoveMembership(database, {
      workspaceId,
      row,
      summary: isSelf ? `${targetName} left ${wsName}` : `${targetName} was removed from ${wsName}`,
    });
    return json({ ok: true, ...result });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/workspace" };
