import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { withSentry } from "../lib/sentry.ts";
import { checkRateLimit, getClientIp } from "../lib/rate-limit.ts";
import { requireVerifiedEmail } from "../lib/emailVerification.ts";
import { acceptWorkspaceInvite, deletePendingInvite, displayNameOf, findInviteByToken, workspaceDisplayName, INVITE_EXPIRY_DAYS } from "../lib/workspaces.ts";

// R6: the public side of the workspace invite (Marshall SR-1.1–1.4).
// The token is a capability: ≥32 bytes, stored hashed, single-use on
// acceptance, dead on decline/revoke/expiry. The landing payload carries
// at most the workspace display name and the inviter's display name —
// never a project name or any project data. On the validating GET the
// token moves into a short-lived first-party cookie so it never sits in
// a bookmark, a screenshot, or a referrer header; the page strips it
// from the URL (history replace) at the same moment.

const COOKIE = "tasketra_invite";

function tokenFromCookie(req: Request): string | null {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function inviteCookie(raw: string, clear = false): string {
  const attrs = ["HttpOnly", "Secure", "SameSite=Lax", `Path=/api/workspace-invite-public`];
  return clear
    ? `${COOKIE}=; ${attrs.join("; ")}; Max-Age=0`
    : `${COOKIE}=${encodeURIComponent(raw)}; ${attrs.join("; ")}; Max-Age=7200`;
}

export default withSentry(async (req: Request) => {
  const database = db();
  const url = new URL(req.url);

  if (req.method === "GET") {
    const token = url.searchParams.get("token") ?? "";
    if (!token) return json({ state: "gone" });
    const ipOk = await checkRateLimit(database, `ws-invite-lookup:ip:${getClientIp(req)}`, 30, 60);
    if (!ipOk) return json({ error: "Too many attempts. Please try again later." }, { status: 429 });
    const found = await findInviteByToken(database, token);
    if (found.state !== "ok") return json({ state: found.state });
    const expiresAt = new Date(new Date(found.row.invited_at).getTime() + INVITE_EXPIRY_DAYS * 86_400_000);
    return json(
      {
        state: "ok",
        workspaceName: workspaceDisplayName(found.workspace),
        inviterName: found.inviter ? displayNameOf(found.inviter) : "A Tasketra user",
        invitedEmail: found.row.invited_email,
        expiresAt: expiresAt.toISOString(),
      },
      { headers: { "set-cookie": inviteCookie(token) } }
    );
  }

  if (req.method === "POST") {
    const body = (await req.json().catch(() => null)) as any;
    const action = body?.action;
    if (action !== "accept" && action !== "decline") {
      return json({ error: "action must be accept or decline." }, { status: 400 });
    }
    const token = (typeof body?.token === "string" && body.token) || tokenFromCookie(req) || "";
    if (!token) return json({ error: "This invitation link is no longer valid." }, { status: 400 });
    const tokenOk = await checkRateLimit(database, `ws-invite-respond:token:${token.slice(0, 16)}`, 10, 60);
    if (!tokenOk) return json({ error: "Too many attempts. Please try again later." }, { status: 429 });
    const found = await findInviteByToken(database, token);
    if (found.state !== "ok") {
      return json({ error: "This invitation is no longer available." }, { status: 410, headers: { "set-cookie": inviteCookie("", true) } });
    }

    if (action === "decline") {
      // A decline is the invitee's private answer: the row is deleted,
      // the token dies, and the inviter is not emailed (§2.3.3).
      await deletePendingInvite(database, found.row.id);
      return json({ ok: true }, { headers: { "set-cookie": inviteCookie("", true) } });
    }

    // Accept requires a signed-in, verified account whose address
    // matches the invited address (SR-1.2/1.4).
    const userId = await getUserIdFromRequest(req);
    if (!userId) return json({ error: "Sign in or create an account with the invited email address to accept." }, { status: 401 });
    const unverified = await requireVerifiedEmail(database, userId);
    if (unverified) return unverified;
    const [user] = await database.sql`SELECT id, email, display_name FROM users WHERE id = ${userId}`;
    if (!user) return json({ error: "Not authenticated" }, { status: 401 });
    const matches = found.row.user_id === userId || (found.row.invited_email && found.row.invited_email === user.email);
    if (!matches) {
      return json(
        { error: "This invitation was sent to a different address and cannot be accepted from your account." },
        { status: 403 }
      );
    }
    await acceptWorkspaceInvite(database, { row: found.row, user: user as any });
    return json({ ok: true }, { headers: { "set-cookie": inviteCookie("", true) } });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/workspace-invite-public" };
