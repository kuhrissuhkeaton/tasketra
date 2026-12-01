import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type WorkspaceSummary } from "../lib/api";
import { fmtDay } from "../lib/format";
import { SoftCard } from "./ui";
import { useConfirm } from "./ConfirmDialog";

// R6 (§2.4.4): the Account workspace section — "Your team". Your own
// team's name (rename for Admins), your role, your memberships in other
// teams (with Leave), invitations waiting for you, and the link to
// People. No billing content, no preferences — by design.

export function TeamCard() {
  const confirmDialog = useConfirm();
  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const s = await api.getWorkspaceSummary();
    setSummary(s);
    setNameDraft(s.ownWorkspace?.name ?? "");
  }, []);

  useEffect(() => {
    load().catch(() => setSummary(null));
  }, [load]);

  if (!summary) return null;
  const own = summary.ownWorkspace;
  const others = summary.memberships.filter((m) => !m.isCreator);
  const isAdmin = own?.role === "admin";

  async function saveName() {
    if (!own || !nameDraft.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api.renameWorkspace(own.workspaceId, nameDraft.trim());
      await load();
    } catch (err: any) {
      setError(err.message || "Could not save the team name.");
    } finally {
      setBusy(false);
    }
  }

  async function leave(m: WorkspaceSummary["memberships"][number]) {
    const ok = await confirmDialog(`Leave ${m.displayName}? Your access ends right away. Content you created stays with the workspace. If you need a copy of your work, ask a workspace Admin, or write to info@tasketra.com.`);
    if (!ok) return;
    setError("");
    try {
      await api.removeWorkspaceMember(m.workspaceId, m.rowId);
      await load();
    } catch (err: any) {
      setError(err.message || "Could not leave that team.");
    }
  }

  async function respond(inv: WorkspaceSummary["invitations"][number], accept: boolean) {
    setError("");
    setNotice("");
    try {
      await api.respondToWorkspaceInvite(inv.workspaceId, accept);
      setNotice(accept ? `You joined ${inv.displayName}.` : `You declined the invitation to ${inv.displayName}.`);
      await load();
    } catch (err: any) {
      setError(err.message || "Could not respond to that invitation.");
    }
  }

  return (
    <SoftCard title="Your team" className="ui-narrow billing-card">
      {own ? (
        <>
          <div className="member-row">
            <div className="member-info">
              <div className="member-name">{own.displayName}</div>
              <div className="member-email">
                Your team · you are {own.isCreator ? "the owner" : `a${own.role === "admin" ? "n" : ""} ${own.role}`}
                {typeof own.seatsUsed === "number" && typeof own.cap === "number" && ` · ${own.seatsUsed} of ${own.cap} member spots used`}
              </div>
            </div>
            <Link className="btn btn-ghost" to={`/app/people?workspaceId=${own.workspaceId}`}>People</Link>
          </div>
          {isAdmin && (
            <div className="inline-form" style={{ marginTop: 10, marginBottom: 0 }}>
              <input aria-label="Team name" value={nameDraft} placeholder={own.displayName} onChange={(e) => setNameDraft(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
              <button type="button" className="btn" disabled={busy || !nameDraft.trim()} onClick={saveName}>
                {busy ? "Saving..." : "Rename"}
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="muted" style={{ margin: 0 }}>Your team is being set up — refresh in a moment.</p>
      )}

      {summary.invitations.map((inv) => (
        <div className="member-row" key={inv.workspaceId}>
          <div className="member-info">
            <div className="member-name">{inv.displayName}</div>
            <div className="member-email">
              {inv.inviterName ? `${inv.inviterName} invited you` : "You were invited"} · {fmtDay(inv.invitedAt)}
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-small" onClick={() => respond(inv, true)}>Accept</button>
          <button type="button" className="btn btn-ghost btn-small" style={{ marginLeft: 8 }} onClick={() => respond(inv, false)}>Decline</button>
        </div>
      ))}

      {others.map((m) => (
        <div className="member-row" key={m.workspaceId}>
          <div className="member-info">
            <div className="member-name">{m.displayName}</div>
            <div className="member-email">You are a{m.role === "admin" ? "n" : ""} {m.role} here</div>
          </div>
          {m.role === "admin" && <Link className="btn btn-ghost btn-small" to={`/app/people?workspaceId=${m.workspaceId}`}>People</Link>}
          <button type="button" className="btn-link btn-link-danger" style={{ marginLeft: 10 }} onClick={() => leave(m)}>
            Leave
          </button>
        </div>
      ))}

      {notice && <p style={{ color: "var(--success)", fontSize: 13, marginTop: 8 }}>{notice}</p>}
      {error && <p className="form-error">{error}</p>}
    </SoftCard>
  );
}
