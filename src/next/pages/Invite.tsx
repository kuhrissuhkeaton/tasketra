import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type InviteLandingInfo } from "../../lib/api";
import { fmtDay } from "../../lib/format";
import { useDocumentTitle } from "../../lib/documentTitle";
import { useAuth } from "../../lib/auth-context";
import { AuthFrame } from "../AuthFrame";
import { NEXT_BASE } from "../nav";

/** The public invitation page (/invite/:token). It shows at most the team
 *  name and who sent it, never anything from inside the projects. The
 *  server checks the token on load and keeps it in a short-lived cookie,
 *  so it is taken out of the address bar and never sits in a bookmark. */
export default function Invite() {
  const { token } = useParams<{ token: string }>();
  const { user } = useAuth();
  const [info, setInfo] = useState<InviteLandingInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<"accepted" | "declined" | null>(null);

  useDocumentTitle("Invitation");
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, []);

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    let cancelled = false;
    (async () => {
      try {
        const result = await api.getInviteLanding(token);
        if (cancelled) return;
        setInfo(result);
        window.history.replaceState(null, "", "/invite");
      } catch {
        if (!cancelled) setInfo({ state: "gone" });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  async function respond(action: "accept" | "decline") {
    setBusy(true);
    setError("");
    try {
      await api.respondToInviteLanding(action);
      setDone(action === "accept" ? "accepted" : "declined");
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const ok = info && info.state === "ok" ? info : null;
  let body: React.ReactNode;
  if (loading) {
    body = <p className="nx-auth-tag" role="status">Loading your invitation...</p>;
  } else if (info?.state === "expired") {
    body = <><h1 className="nx-auth-title">This invitation has expired</h1><p className="nx-auth-tag">Invitations last 7 days. Ask the person who invited you to send a new one.</p></>;
  } else if (info?.state === "suspended") {
    body = <><h1 className="nx-auth-title">This invitation is no longer available</h1><p className="nx-auth-tag">The person who sent it has left the team, so it can't be accepted. A team Admin can send a new one.</p></>;
  } else if (!ok) {
    body = <><h1 className="nx-auth-title">This invitation link no longer works</h1><p className="nx-auth-tag">It may already have been answered, withdrawn, or replaced by a newer invitation.</p></>;
  } else if (done === "accepted") {
    body = (
      <>
        <h1 className="nx-auth-title">You're in</h1>
        <p className="nx-ok nx-auth-note" role="status">You joined {ok.workspaceName}. Their projects are waiting for you.</p>
        <Link className="nx-btn nx-btn-primary nx-auth-submit" to={`${NEXT_BASE}/projects`}>Open Tasketra</Link>
      </>
    );
  } else if (done === "declined") {
    body = <><h1 className="nx-auth-title">Invitation declined</h1><p className="nx-auth-tag" role="status">You declined the invitation to {ok.workspaceName}. Nothing was shared, and declining doesn't create an account.</p></>;
  } else {
    body = (
      <>
        <h1 className="nx-auth-title">{ok.inviterName} invited you to {ok.workspaceName}</h1>
        <p className="nx-auth-tag">
          If you accept, you can see and work on this team's projects. Team members will see your name and the work you do there, and its Admins will also see your email address. Anything you add stays with the team if you leave.{" "}
          <Link to="/legal/privacy">How teams work in Tasketra</Link>
        </p>
        {user ? (
          <>
            <div className="nx-auth-row">
              <button type="button" className="nx-btn nx-btn-primary" disabled={busy} onClick={() => respond("accept")}>Accept invitation</button>
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => respond("decline")}>Decline</button>
            </div>
            <p className="nx-fine">Signed in as {user.email}. To accept, use the account with the invited email address.</p>
          </>
        ) : (
          <>
            <p className="nx-auth-tag">To answer, sign in or create an account with the invited email address, then come back to this page. We're keeping your invitation for you.</p>
            <div className="nx-auth-row">
              <Link className="nx-btn nx-btn-primary" to="/login?src=workspace-invite">Sign in</Link>
              <Link className="nx-btn nx-btn-outline" to="/login?mode=register&src=workspace-invite">Create account</Link>
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => respond("decline")}>Decline</button>
            </div>
          </>
        )}
        {error && <p className="nx-error" role="alert">{error}</p>}
        <p className="nx-fine">This invitation was sent to {ok.invitedEmail} and works until {fmtDay(ok.expiresAt.slice(0, 10))}.</p>
      </>
    );
  }

  return <AuthFrame wide>{body}</AuthFrame>;
}
