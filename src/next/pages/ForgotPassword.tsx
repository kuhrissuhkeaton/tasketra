import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { AuthFrame } from "../AuthFrame";

/** Ask for a reset link (/forgot-password). The answer never says whether an
 *  account exists, so the page can't be used to check someone's email. */
export default function ForgotPassword() {
  useDocumentTitle("Reset your password");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.forgotPassword(email.trim());
      setSent(true);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame>
      <h1 className="nx-auth-title">Reset your password</h1>
      {sent ? (
        <p className="nx-ok nx-auth-note" role="status">
          If an account exists for that email, we've sent a link to reset the password. It works for one hour. Check spam if it isn't there in a minute.
        </p>
      ) : (
        <form onSubmit={onSubmit}>
          <p className="nx-auth-tag">Enter the email you sign in with. We'll send you a link to choose a new password.</p>
          {error && <p className="nx-error" role="alert">{error}</p>}
          <div className="nx-field">
            <label className="nx-field-label" htmlFor="nx-forgot-email">Email</label>
            <input id="nx-forgot-email" className="nx-input" type="email" required autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <button type="submit" className="nx-btn nx-btn-primary nx-auth-submit" disabled={busy}>{busy ? "Sending..." : "Send reset link"}</button>
        </form>
      )}
      <p className="nx-auth-foot"><Link className="nx-link-muted" to="/login">Back to sign in</Link></p>
    </AuthFrame>
  );
}
