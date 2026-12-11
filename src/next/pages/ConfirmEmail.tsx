import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { AuthFrame } from "../AuthFrame";
import { HOME_PATH } from "../nav";

/** The link in the confirmation email lands here (/verify-email?token=…).
 *  Works whether or not the person is signed in on this device. */
export default function ConfirmEmail() {
  useDocumentTitle("Confirm your email");
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const { user, refresh } = useAuth();
  const [state, setState] = useState<"working" | "done" | "failed">(token ? "working" : "failed");
  const [message, setMessage] = useState(token ? "" : "Part of the link is missing. Open it again straight from the email.");
  const [founding, setFounding] = useState(false);
  const ran = useRef(false);

  useEffect(() => {
    if (!token || ran.current) return;
    ran.current = true;
    api.verifyEmail(token)
      .then(async (r) => { setFounding(r.founding); setState("done"); await refresh(); })
      .catch((err) => { setMessage(err instanceof Error && err.message ? err.message : "Something went wrong."); setState("failed"); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const next = user
    ? <Link className="nx-btn nx-btn-primary nx-auth-submit" to={HOME_PATH}>Go to Tasketra</Link>
    : <Link className="nx-btn nx-btn-primary nx-auth-submit" to="/login">Sign in</Link>;

  return (
    <AuthFrame>
      {state === "working" && (
        <>
          <h1 className="nx-auth-title">Confirming your email</h1>
          <p className="nx-auth-tag" role="status">One moment...</p>
        </>
      )}
      {state === "done" && (
        <>
          <h1 className="nx-auth-title">Your email is confirmed</h1>
          <p className="nx-ok nx-auth-note" role="status">{founding ? "Thank you. You're a founding member: Pro, free, for good." : "Thank you. Your account is ready."}</p>
          {next}
        </>
      )}
      {state === "failed" && (
        <>
          <h1 className="nx-auth-title">We couldn't confirm that link</h1>
          <p className="nx-error" role="alert">{message}</p>
          <p className="nx-auth-tag">Sign in and we'll help you get a new link.</p>
          {next}
        </>
      )}
    </AuthFrame>
  );
}

/** Shown in place of Tasketra until the person confirms their email. They
 *  can ask for another link or fix a mistyped address. */
export function CheckEmailGate() {
  useDocumentTitle("Check your email");
  const { user, refresh, logout } = useAuth();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [newEmail, setNewEmail] = useState("");

  async function resend() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const r = await api.resendVerification();
      if (r.alreadyVerified) await refresh();
      else setNotice(`We sent a new link to ${r.email ?? user?.email}.`);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.");
    } finally { setBusy(false); }
  }

  async function changeEmail(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null); setSuggestion(null);
    try {
      const r = await api.changeUnverifiedEmail(newEmail);
      setEditing(false); setNewEmail("");
      await refresh();
      setNotice(r.verificationEmailSent ? `We sent a link to ${r.email}.` : `We saved ${r.email}, but the email didn't go out. Try "Send it again" in a few minutes.`);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.");
      if (err instanceof ApiError && err.suggestion) setSuggestion(err.suggestion);
    } finally { setBusy(false); }
  }

  return (
    <AuthFrame>
      <h1 className="nx-auth-title">Check your email</h1>
      <p className="nx-auth-tag">
        We sent a confirmation link to <b>{user?.email}</b>. Open it to finish setting up your account. It can take a minute to arrive, so check spam too.
      </p>
      {notice && <p className="nx-ok nx-auth-note" role="status">{notice}</p>}
      {error && <p className="nx-error" role="alert">{error}</p>}
      {suggestion && (
        <button type="button" className="nx-btn nx-btn-outline nx-auth-fix" onClick={() => { setNewEmail(suggestion); setError(null); setSuggestion(null); }}>Use {suggestion}</button>
      )}
      {editing ? (
        <form onSubmit={changeEmail}>
          <div className="nx-field">
            <label className="nx-field-label" htmlFor="nx-fix-email">Correct email address</label>
            <input id="nx-fix-email" className="nx-input" type="email" required autoFocus autoComplete="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          </div>
          <div className="nx-auth-row">
            <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>{busy ? "Saving..." : "Save and send link"}</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => { setEditing(false); setError(null); }}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="nx-auth-row">
          <button type="button" className="nx-btn nx-btn-primary" onClick={resend} disabled={busy}>Send it again</button>
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => { setEditing(true); setNotice(null); }}>Change my email</button>
        </div>
      )}
      <p className="nx-auth-foot"><button type="button" className="nx-link-btn nx-link-muted" onClick={() => void logout()}>Sign out</button></p>
    </AuthFrame>
  );
}
