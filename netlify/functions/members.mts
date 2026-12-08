import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess, isProjectManager, isProjectOwner } from "../lib/ownership.ts";
import { json } from "../lib/http.ts";
import { logActivity } from "../lib/activity.ts";
import { sendEmail } from "../lib/notify.ts";
import { brandedEmailHtml } from "../lib/emailTemplate.ts";
import { getSiteUrl } from "../lib/env.ts";
import { FREE_VIEWER_LIMIT, MEMBER_LIMIT_PER_PROJECT } from "../lib/billing.ts";
import { withSentry } from "../lib/sentry.ts";
import { requireVerifiedEmail } from "../lib/emailVerification.ts";
import { asRole, parseRoleChoice, refuseInvite, rolesAreOn, rolesYouCanGive, type Role } from "../lib/roles.ts";

const isFreeRole = (r: string | null) => r === "stakeholder" || r === "guest";

/**
 * Room on this project for one more person in this role (null when there
 * is). Five roles, Karissa's Dec 8 decision: with roles on, Stakeholders and
 * Guests are free and do not use one of the 25 member spots; they have their
 * own ceiling. With roles off (role null here), everyone counts, as before.
 * The person's own row never counts against them (re-invites, role changes).
 */
async function projectRoomFor(database: any, projectId: string, role: string | null, email: string): Promise<string | null> {
  const rolesOn = role !== null;
  const free = rolesOn && isFreeRole(role);
  const [{ count }] = await database.sql`
    SELECT count(*)::int AS count FROM project_members
    WHERE project_id = ${projectId} AND invited_email != ${email}
      AND (${!rolesOn} OR (COALESCE(access_role, '') IN ('stakeholder', 'guest')) = ${free})
  `;
  if (free) return count >= FREE_VIEWER_LIMIT ? `This project can have up to ${FREE_VIEWER_LIMIT} stakeholders and guests. Contact us if you need more.` : null;
  if (count < MEMBER_LIMIT_PER_PROJECT) return null;
  return rolesOn
    ? `This project is at the ${MEMBER_LIMIT_PER_PROJECT}-member limit. Stakeholders and guests do not count. Contact us for larger teams.`
    : `This project is at the ${MEMBER_LIMIT_PER_PROJECT}-member limit. Contact us for larger teams.`;
}

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  const database = db();
  const url = new URL(req.url);

  if (req.method === "GET") {
    const projectId = url.searchParams.get("projectId");
    if (!projectId) return json({ error: "projectId required" }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });

    const [owner] = await database.sql`
      SELECT u.id, u.email FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.id = ${projectId}
    `;
    const members = await database.sql`
      SELECT pm.id, pm.invited_email AS email, pm.status, pm.invited_at, pm.joined_at, pm.is_ccb_reviewer
      FROM project_members pm
      WHERE pm.project_id = ${projectId}
      ORDER BY pm.invited_at ASC
    `;
    if (await rolesAreOn()) {
      // Five roles: each person's role on this project, and a guest's end date.
      const roles = await database.sql`SELECT id, access_role, access_expires_at FROM project_members WHERE project_id = ${projectId}`;
      const byId = new Map(roles.map((r: any) => [r.id, r]));
      for (const m of members as any[]) {
        const r: any = byId.get(m.id);
        m.access_role = r?.access_role ?? "project_manager";
        m.access_role_set = r?.access_role != null; // false: added before roles, not chosen yet
        m.access_expires_at = r?.access_expires_at ?? null;
      }
      // What the viewer may do here: the roles they can give (none: view only).
      return json({ owner, members, rolesOn: true, rolesYouCanGive: await rolesYouCanGive(userId, projectId) });
    }
    return json({ owner, members });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    const projectId = body?.projectId;
    if (!id || !projectId) return json({ error: "id and projectId required" }, { status: 400 });
    if (("accessRole" in body || "accessExpiresAt" in body) && (await rolesAreOn())) {
      // Five roles: change someone's role on this project, or a guest's end date.
      const [row] = await database.sql`SELECT id, invited_email, access_role FROM project_members WHERE id = ${id} AND project_id = ${projectId}`;
      if (!row) return json({ error: "Not found" }, { status: 404 });
      // A row from before roles (no role chosen yet) keeps today's full rights
      // until someone who can invite here gives it a role, so null counts as
      // "not chosen", not as a Project manager the inviter could not change.
      const current: Role | null = row.access_role === null ? null : asRole(row.access_role);
      const choice = parseRoleChoice({ accessRole: body.accessRole ?? current ?? "project_manager", accessExpiresAt: body.accessExpiresAt });
      if ("error" in choice) return json({ error: choice.error }, { status: 400 });
      const refused = await refuseInvite(userId, projectId, choice.role, current);
      if (refused) return refused;
      if (isFreeRole(current ?? "project_manager") !== isFreeRole(choice.role)) {
        const noRoom = await projectRoomFor(database, projectId, choice.role, row.invited_email);
        if (noRoom) return json({ error: noRoom }, { status: 402 });
      }
      const [member] = await database.sql`
        UPDATE project_members SET access_role = ${choice.role}, access_expires_at = ${choice.expiresAt}
        WHERE id = ${id} AND project_id = ${projectId}
        RETURNING id, invited_email AS email, status, invited_at, joined_at, is_ccb_reviewer, access_role, access_expires_at
      `;
      await logActivity(database, {
        projectId, entityType: "member", entityId: id, entityTitle: member.email, action: "updated",
        summary: `${member.email} is now ${choice.role.replace("_", " ")}`,
      });
      return json({ member });
    }
    if (typeof body?.isCcbReviewer !== "boolean") return json({ error: "isCcbReviewer (boolean) is required" }, { status: 400 });
    if (!(await isProjectManager(userId, projectId))) return json({ error: "Not authorized" }, { status: 403 });

    const [member] = await database.sql`
      UPDATE project_members SET is_ccb_reviewer = ${body.isCcbReviewer}
      WHERE id = ${id} AND project_id = ${projectId}
      RETURNING id, invited_email AS email, status, invited_at, joined_at, is_ccb_reviewer
    `;
    if (!member) return json({ error: "Not found" }, { status: 404 });

    await logActivity(database, {
      projectId, entityType: "member", entityId: id, entityTitle: member.email, action: "updated",
      summary: body.isCcbReviewer ? `${member.email} added as a CCB reviewer` : `${member.email} removed as a CCB reviewer`,
    });
    return json({ member });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const email = (body?.email || "").trim().toLowerCase();
    if (!projectId || !email) return json({ error: "projectId and email are required." }, { status: 400 });
    const unverified = await requireVerifiedEmail(database, userId);
    if (unverified) return unverified;
    // Five roles (decision 3): with roles on, Admins and the project's
    // Project managers invite, with a role; today only the creator invites.
    const rolesOn = await rolesAreOn();
    let choice: { role: Role; expiresAt: Date | null } | null = null;
    if (rolesOn) {
      const parsed = parseRoleChoice(body);
      if ("error" in parsed) return json({ error: parsed.error }, { status: 400 });
      choice = parsed;
      const [already] = await database.sql`SELECT access_role FROM project_members WHERE project_id = ${projectId} AND invited_email = ${email}`;
      const current: Role | null = already?.access_role ? asRole(already.access_role) : null;
      const refused = await refuseInvite(userId, projectId, choice.role, current);
      if (refused) return refused;
    } else if (!(await isProjectOwner(userId, projectId))) return json({ error: "Not found" }, { status: 404 });

    const [project] = await database.sql`SELECT name, owner_id FROM projects WHERE id = ${projectId}`;
    if (project?.owner_id) {
      const [ownerRow] = await database.sql`SELECT email FROM users WHERE id = ${project.owner_id}`;
      if (ownerRow?.email === email) {
        return json({ error: "That's already the project owner." }, { status: 400 });
      }
    }

    // Self-serve ceiling on team size per project, regardless of plan --
    // protects against the "one flat-rate account, hundreds of active
    // members" cost scenario. Doesn't count against an email already on the
    // project (re-inviting/updating an existing row shouldn't be blocked).
    const noRoom = await projectRoomFor(database, projectId, rolesOn ? choice!.role : null, email);
    if (noRoom) return json({ error: noRoom }, { status: 402 });

    const [existingUser] = await database.sql`SELECT id FROM users WHERE email = ${email}`;

    const member = existingUser
      ? (await database.sql`
          INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at)
          VALUES (${projectId}, ${existingUser.id}, ${email}, 'active', now())
          ON CONFLICT (project_id, invited_email) DO UPDATE SET
            user_id = EXCLUDED.user_id, status = 'active', joined_at = now()
          RETURNING id, invited_email AS email, status, invited_at, joined_at
        `)[0]
      : (await database.sql`
          INSERT INTO project_members (project_id, user_id, invited_email, status)
          VALUES (${projectId}, NULL, ${email}, 'invited')
          ON CONFLICT (project_id, invited_email) DO UPDATE SET
            status = CASE WHEN project_members.status = 'active' THEN project_members.status ELSE EXCLUDED.status END
          RETURNING id, invited_email AS email, status, invited_at, joined_at
        `)[0];

    if (choice) {
      await database.sql`UPDATE project_members SET access_role = ${choice.role}, access_expires_at = ${choice.expiresAt} WHERE id = ${member.id}`;
      member.access_role = choice.role;
      member.access_expires_at = choice.expiresAt;
    }

    await logActivity(database, {
      projectId, entityType: "member", entityId: member.id, entityTitle: email, action: "created",
      summary: existingUser ? `${email} added to the project` : `${email} invited to the project`,
    });

    if (!existingUser) {
      // v224: text part unchanged; branded HTML part with the sign-up
      // link as its one button.
      const html = brandedEmailHtml({
        headline: "You've been invited",
        intro: [
          `You've been invited to collaborate on "${project?.name || "a project"}" in Tasketra. Create an account with this email address (${email}) to get access:`,
        ],
        cta: { label: "Create your account", url: `${getSiteUrl()}/login` },
      });
      await sendEmail(
        email,
        `You've been invited to a Tasketra project${project?.name ? `: ${project.name}` : ""}`,
        `You've been invited to collaborate on "${project?.name || "a project"}" in Tasketra. Create an account with this email address (${email}) to get access: ${getSiteUrl()}/login`,
        undefined,
        html
      );
    }

    return json({ member }, { status: 201 });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    const projectId = url.searchParams.get("projectId");
    if (!id || !projectId) return json({ error: "id and projectId required" }, { status: 400 });

    const [member] = await database.sql`SELECT * FROM project_members WHERE id = ${id} AND project_id = ${projectId}`;
    if (!member) return json({ error: "Not found" }, { status: 404 });

    const isOwner = await isProjectManager(userId, projectId);
    const isSelf = member.user_id === userId;
    if (!isOwner && !isSelf) return json({ error: "Not authorized" }, { status: 403 });

    await database.sql`DELETE FROM project_members WHERE id = ${id}`;
    await logActivity(database, {
      projectId, entityType: "member", entityId: id, entityTitle: member.invited_email, action: "deleted",
      summary: isSelf ? `${member.invited_email} left the project` : `${member.invited_email} removed from the project`,
    });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/members" };
