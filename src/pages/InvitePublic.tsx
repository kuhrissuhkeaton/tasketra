import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type InviteLandingInfo } from "../lib/api";
import { Logomark } from "../components/Wordmark";
import { fmtDay } from "../lib/format";
import { useDocumentTitle } from "../lib/documentTitle";
import { useAuth } from "../lib/auth-context";

// R6 (§2.3.5): the public invitation landing page. It shows at most the
// team name and the inviter's name — never anything from inside the
// projects. The token is validated server-side on load, stripped from
// the URL, and held in a short-lived first-party cookie for the
// respond call, so it never sits in a bookmark or a referrer header.

function BrandBand() {
  return (
    <header className="public-decision-brand">
      <Logomark size={40} />
      <span className="public-decision-brand-name">tasketra</span>
    </header>
  );
}

export default function InvitePublic() {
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
        // Strip the token from the URL now that the server holds it in
        // the cookie — it should never sit in a bookmark or screenshot.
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
    } catch (err: any) {
      setError(err.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="public-decision">
      <BrandBand />
      <main id="main-content" className="public-decision-main">
        {loading && <p className="muted">Loading your invitation…</p>}
        {!loading && info?.state === "expired" && (
          <>
            <h1>This invitation has expired</h1>
            <p className="muted">Invitations last 7 days. Ask the person who invited you to send a fresh one.</p>
          </>
        )}
        {!loading && info?.state === "suspended" && (
          <>
            <h1>This invitation is no longer available</h1>
            <p className="muted">The person who sent it has left the team, so it can't be accepted. A team Admin can send a new one.</p>
          </>
        )}
        {!loading && (info === null || info.state === "gone") && (
          <>
            <h1>This invitation link is no longer valid</h1>
            <p className="muted">It may already have been answered, withdrawn, or replaced by a newer invitation.</p>
          </>
        )}
        {!loading && info?.state === "ok" && done === null && (
          <>
            <h1>{info.inviterName} invited you to {info.workspaceName}</h1>
            <p>
              If you accept, you'll be able to see and work on this workspace's projects. Its members will see your name
              and the work you do there; its Admins will also see your email address. Anything you add to the workspace
              stays with the workspace if you leave.{" "}
              <Link to="/legal/privacy">How teams work in Tasketra →</Link>
            </p>
            {user ? (
              <>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => respond("accept")}>
                    Accept invitation
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => respond("decline")}>
                    Decline
                  </button>
                </div>
                <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>
                  Signed in as {user.email}. Accepting needs the account whose email matches the invitation.
                </p>
              </>
            ) : (
              <>
                <p className="muted">
                  To respond, sign in or create an account with the invited email address — then come back to this page
                  and accept. Your invitation is being kept for you.
                </p>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
                  <Link className="btn btn-primary" to="/login?src=workspace-invite">Sign in</Link>
                  <Link className="btn" to="/login?mode=register&src=workspace-invite">Create account</Link>
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => respond("decline")}>
                    Decline
                  </button>
                </div>
              </>
            )}
            {error && <p className="form-error">{error}</p>}
            <p className="muted" style={{ marginTop: 16, fontSize: 13 }}>
              This invitation expires on {fmtDay(info.expiresAt.slice(0, 10))}. It was sent to {info.invitedEmail}.
            </p>
          </>
        )}
        {!loading && info?.state === "ok" && done === "accepted" && (
          <>
            <h1>You're in</h1>
            <p className="muted">You accepted the invitation to {info.workspaceName}. Your projects there are waiting in Tasketra.</p>
            <Link className="btn btn-primary" to="/app">Open Tasketra</Link>
          </>
        )}
        {!loading && info?.state === "ok" && done === "declined" && (
          <>
            <h1>Declined</h1>
            <p className="muted">You've declined the invitation to {info.workspaceName}. Nothing was shared, and no account was created by declining.</p>
          </>
        )}
      </main>
    </div>
  );
}
