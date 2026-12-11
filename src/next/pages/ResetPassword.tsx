import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { AuthFrame, PasswordInput } from "../AuthFrame";
import { HOME_PATH } from "../nav";

/** Choose a new password from the emailed link (/reset-password?token=…).
 *  A successful reset signs the person in and opens Tasketra. */
export default function ResetPassword() {
  useDocumentTitle("Choose a new password");
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { refresh } = useAuth();
  const navigate = useNavigate();

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("The two passwords don't match. Please type them again.");
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword(token, password);
      await refresh();
      navigate(HOME_PATH, { replace: true });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthFrame>
        <h1 className="nx-auth-title">This link isn't complete</h1>
        <p className="nx-auth-tag">Part of the reset link is missing. Ask for a new one and open it straight from the email.</p>
        <Link className="nx-btn nx-btn-primary nx-auth-submit" to="/forgot-password">Get a new link</Link>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <h1 className="nx-auth-title">Choose a new password</h1>
      <form onSubmit={onSubmit}>
        {error && <p className="nx-error" role="alert">{error}</p>}
        <PasswordInput id="nx-new-pw" label="New password" value={password} onChange={setPassword} autoComplete="new-password" minLength={8} hint="At least 8 characters." autoFocus />
        <PasswordInput id="nx-new-pw-2" label="Type it again" value={confirm} onChange={setConfirm} autoComplete="new-password" minLength={8} />
        <button type="submit" className="nx-btn nx-btn-primary nx-auth-submit" disabled={busy}>{busy ? "Saving..." : "Save new password"}</button>
      </form>
      <p className="nx-auth-foot"><Link className="nx-link-muted" to="/login">Back to sign in</Link></p>
    </AuthFrame>
  );
}
