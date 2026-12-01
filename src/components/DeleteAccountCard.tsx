import { useState, type FormEvent } from "react";
import { api } from "../lib/api";

export function DeleteAccountCard({
  email,
  onDeleted = () => window.location.assign("/"),
}: {
  email: string;
  onDeleted?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = password.length > 0 && typed.trim().toLowerCase() === email.toLowerCase();

  function close() {
    setOpen(false);
    setPassword("");
    setTyped("");
    setError("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteMyAccount(password, typed.trim());
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete your account.");
      setBusy(false);
    }
  }

  return (
    <section className="tw-card ui-narrow billing-card danger-card">
      <h2 className="ui-card-title">Delete your account</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        This permanently deletes your account and the workspace you own, including its projects and everything in
        them (tasks, documents, budgets and so on). It can't be undone. If you have a paid subscription, cancel it
        from Billing first — deletion is paused while a subscription is active. If other people are members of your
        workspace, deletion is paused until you transfer ownership to another Admin or remove the members. Your
        memberships in other people's workspaces simply end.
      </p>
      {!open ? (
        <button type="button" className="btn" onClick={() => setOpen(true)}>Delete my account...</button>
      ) : (
        <form onSubmit={submit}>
          <label style={{ display: "block", marginBottom: 8 }}>
            Your password
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ display: "block", width: "100%" }} />
          </label>
          <label style={{ display: "block", marginBottom: 8 }}>
            Type your email address ({email}) to confirm
            <input type="text" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} style={{ display: "block", width: "100%" }} />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-danger" disabled={!ready || busy}>
            {busy ? "Deleting..." : "Permanently delete my account"}
          </button>{" "}
          <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
        </form>
      )}
    </section>
  );
}
