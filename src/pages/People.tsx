import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type MappingPreviewRow, type PeoplePayload } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { avatarColor, initials } from "../lib/avatar";
import { useConfirm } from "../components/ConfirmDialog";
import { ContentSheet } from "../components/ContentSheet";
import { track } from "../lib/analytics";
import { fmtDay } from "../lib/format";

// R6 People (Panel A + Panel F): the one workspace-scoped management
// screen. Manages your workspace by default; Admins of another
// workspace get a plain switcher. Emails are visible to Admins only
// (the payload itself withholds them from everyone else).

export default function People() {
  const { user } = useAuth();
  const confirmDialog = useConfirm();
  const [params, setParams] = useSearchParams();
  const [workspaceId, setWorkspaceId] = useState<string | null>(params.get("workspaceId"));
  const [adminWorkspaces, setAdminWorkspaces] = useState<{ workspaceId: string; displayName: string }[]>([]);
  const [data, setData] = useState<PeoplePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (id: string) => {
    const payload = await api.getPeople(id);
    setData(payload);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const summary = await api.getWorkspaceSummary();
        if (cancelled) return;
        setAdminWorkspaces(
          summary.memberships.filter((m) => m.role === "admin").map((m) => ({ workspaceId: m.workspaceId, displayName: m.displayName }))
        );
        const target = workspaceId ?? summary.ownWorkspace?.workspaceId ?? null;
        if (!target) { setLoading(false); return; }
        setWorkspaceId(target);
        await load(target);
      } catch (err: any) {
        if (!cancelled) setError(err.message || "Could not load your team.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function switchWorkspace(id: string) {
    setWorkspaceId(id);
    setParams({ workspaceId: id });
    setLoading(true);
    try { await load(id); } catch (err: any) { setError(err.message || "Could not load that team."); } finally { setLoading(false); }
  }

  if (loading) return <div className="project-shell"><main id="main-content" className="project-main"><p className="muted">Loading…</p></main></div>;
  if (!data) return <div className="project-shell"><main id="main-content" className="project-main"><p className="muted">You don't have a team workspace yet.</p>{error && <p className="form-error">{error}</p>}</main></div>;

  const isAdmin = data.myRole === "admin";
  const teamName = data.workspace.displayName;

  return (
    <div className="project-shell">
      <main id="main-content" className="project-main">
        <ContentSheet>
        <div className="settings-max">
          <h1 style={{ marginBottom: 4 }}>{teamName}</h1>
          <p className="muted" style={{ marginTop: 0 }}>
            {data.workspace.seatsUsed} of {data.workspace.cap} member spots used
          </p>
          {adminWorkspaces.length > 1 && (
            <label style={{ display: "block", marginBottom: 16 }}>
              Team{" "}
              <select value={workspaceId ?? ""} onChange={(e) => switchWorkspace(e.target.value)}>
                {adminWorkspaces.map((w) => (
                  <option key={w.workspaceId} value={w.workspaceId}>{w.displayName}</option>
                ))}
              </select>
            </label>
          )}
          {error && <p className="form-error">{error}</p>}

          {isAdmin && <RenameCard data={data} onSaved={() => workspaceId && load(workspaceId)} />}
          {isAdmin && workspaceId && (
            <InviteCard workspaceId={workspaceId} teamName={teamName} inviterName={user?.display_name || user?.email || "You"} onSent={() => load(workspaceId)} />
          )}

          <div className="settings-card">
            <p className="settings-card-label">Members</p>
            {data.members.map((m) => (
              <div className="member-row" key={m.rowId}>
                <div className="member-avatar" style={{ background: avatarColor(m.email ?? m.name) }}>{initials(m.email ?? m.name)}</div>
                <div className="member-info">
                  <div className="member-name">{m.name}{m.userId === user?.id && " (you)"}</div>
                  {m.email && <div className="member-email">{m.email}</div>}
                </div>
                {m.isCreator && <span className="role-pill">Owner</span>}
                <span className="role-pill">{m.role === "admin" ? "Admin" : "Member"}</span>
                {isAdmin && !m.isCreator && m.userId !== user?.id && workspaceId && (
                  <>
                    <button type="button" className="btn-link" style={{ marginLeft: 10 }}
                      onClick={async () => {
                        try {
                          await api.setWorkspaceMemberRole(workspaceId, m.rowId, m.role === "admin" ? "member" : "admin");
                          load(workspaceId);
                        } catch (err: any) { setError(err.message || "Could not change the role."); }
                      }}>
                      {m.role === "admin" ? "Make member" : "Make admin"}
                    </button>
                    <button type="button" className="btn-link btn-link-danger" style={{ marginLeft: 10 }}
                      onClick={async () => {
                        const ok = await confirmDialog(`Remove ${m.name} from ${teamName}? They will immediately lose access to its projects, including through their API tokens. Anything they already viewed or exported can't be taken back. Open tasks assigned to them in this workspace become Unassigned. Content they created stays in the workspace, and the record of their work keeps their name.`);
                        if (!ok) return;
                        try {
                          const result = await api.removeWorkspaceMember(workspaceId, m.rowId);
                          setError("");
                          await load(workspaceId);
                          if (result.unassignedOpenTasks > 0) setError(`${m.name} removed. ${result.unassignedOpenTasks} open task${result.unassignedOpenTasks === 1 ? "" : "s"} became Unassigned.`);
                        } catch (err: any) { setError(err.message || "Could not remove that member."); }
                      }}>
                      Remove
                    </button>
                  </>
                )}
                {!m.isCreator && m.userId === user?.id && workspaceId && (
                  <button type="button" className="btn-link btn-link-danger" style={{ marginLeft: 10 }}
                    onClick={async () => {
                      const ok = await confirmDialog(`Leave ${teamName}? Your access ends right away. Content you created stays with the workspace. If you need a copy of your work, ask a workspace Admin, or write to info@tasketra.com.`);
                      if (!ok) return;
                      try {
                        await api.removeWorkspaceMember(workspaceId, m.rowId);
                        window.location.href = "/app/account";
                      } catch (err: any) { setError(err.message || "Could not leave this team."); }
                    }}>
                    Leave
                  </button>
                )}
              </div>
            ))}
          </div>

          {data.invited.length > 0 && (
            <div className="settings-card">
              <p className="settings-card-label">Invited</p>
              {data.invited.filter((i) => !i.suspended).map((i) => (
                <div className="member-row" key={i.rowId}>
                  <div className="member-info">
                    <div className="member-name">{i.email}</div>
                    <div className="member-email">
                      Invited{i.invitedByName ? ` by ${i.invitedByName}` : ""} · expires {fmtDay(i.expiresAt)}
                    </div>
                  </div>
                  {isAdmin && workspaceId && (
                    <>
                      <button type="button" className="btn-link" onClick={async () => {
                        try { await api.resendWorkspaceInvite(workspaceId, i.rowId); load(workspaceId); }
                        catch (err: any) { setError(err.message || "Could not resend."); }
                      }}>Resend</button>
                      <button type="button" className="btn-link btn-link-danger" style={{ marginLeft: 10 }} onClick={async () => {
                        try { await api.revokeWorkspaceInvite(workspaceId, i.rowId); load(workspaceId); }
                        catch (err: any) { setError(err.message || "Could not revoke."); }
                      }}>Revoke</button>
                    </>
                  )}
                </div>
              ))}
              {data.invited.filter((i) => i.suspended).map((i) => (
                <div className="member-row" key={i.rowId}>
                  <div className="member-info">
                    <div className="member-name">{i.email}</div>
                    <div className="member-email">
                      Invitation from {i.invitedByName ?? "a former member"}, who has left — resend as yours or withdraw.
                    </div>
                  </div>
                  {isAdmin && workspaceId && (
                    <>
                      <button type="button" className="btn-link" onClick={async () => {
                        try { await api.resolveSuspendedInvite(workspaceId, i.rowId, "resend"); load(workspaceId); }
                        catch (err: any) { setError(err.message || "Could not resend."); }
                      }}>Resend as mine</button>
                      <button type="button" className="btn-link btn-link-danger" style={{ marginLeft: 10 }} onClick={async () => {
                        try { await api.resolveSuspendedInvite(workspaceId, i.rowId, "withdraw"); load(workspaceId); }
                        catch (err: any) { setError(err.message || "Could not withdraw."); }
                      }}>Withdraw</button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {data.isCreator && workspaceId && (
            <TransferCard workspaceId={workspaceId} teamName={teamName} members={data.members} myId={user?.id ?? ""} />
          )}

          {isAdmin && workspaceId && (data.mappingPending ?? 0) >= 0 && (
            <MappingSection workspaceId={workspaceId} members={data.members} initialCount={data.mappingPending ?? 0} />
          )}

          <p className="muted" style={{ marginTop: 16 }}>
            <Link to="/app/account">Back to Account</Link>
          </p>
        </div>
        </ContentSheet>
      </main>
    </div>
  );
}

function RenameCard({ data, onSaved }: { data: PeoplePayload; onSaved: () => void }) {
  const [name, setName] = useState(data.workspace.name ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  return (
    <div className="settings-card">
      <p className="settings-card-label">Team name</p>
      <div className="inline-form" style={{ marginBottom: 0 }}>
        <input aria-label="Team name" value={name} placeholder={data.workspace.displayName} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
        <button type="button" className="btn btn-primary" disabled={busy || !name.trim()} onClick={async () => {
          setBusy(true); setErr(""); setMsg("");
          try {
            await api.renameWorkspace(data.workspace.id, name.trim());
            setMsg("Saved.");
            onSaved();
          } catch (e: any) { setErr(e.message || "Could not save the name."); } finally { setBusy(false); }
        }}>{busy ? "Saving..." : "Save"}</button>
      </div>
      {msg && <p style={{ color: "var(--success)", fontSize: 13, marginTop: 6 }}>{msg}</p>}
      {err && <p className="form-error">{err}</p>}
    </div>
  );
}

function InviteCard({ workspaceId, teamName, inviterName, onSent }: { workspaceId: string; teamName: string; inviterName: string; onSent: () => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  return (
    <div className="settings-card">
      <p className="settings-card-label">Invite someone</p>
      <p className="muted" style={{ marginBottom: 12 }}>
        They will see only your team's name ({teamName}) and your name ({inviterName}). No project names, nothing from inside your projects.
      </p>
      <form className="inline-form" style={{ marginBottom: 0 }} onSubmit={async (e) => {
        e.preventDefault();
        if (!email.trim()) return;
        setBusy(true); setErr(""); setMsg("");
        try {
          const result = await api.inviteToWorkspace(workspaceId, email.trim());
          track("teammate_invited", { surface: "workspace" });
          setMsg(result.toast);
          setEmail("");
          onSent();
        } catch (e2: any) { setErr(e2.message || "Could not send the invitation."); } finally { setBusy(false); }
      }}>
        <input aria-label="Email to invite" type="email" placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
        <button className="btn btn-primary" disabled={busy || !email.trim()}>{busy ? "Sending..." : "Send invitation"}</button>
      </form>
      {msg && <p style={{ color: "var(--success)", fontSize: 13, marginTop: 6 }}>{msg}</p>}
      {err && <p className="form-error">{err}</p>}
    </div>
  );
}

function TransferCard({ workspaceId, teamName, members, myId }: { workspaceId: string; teamName: string; members: PeoplePayload["members"]; myId: string }) {
  const confirmDialog = useConfirm();
  const [target, setTarget] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const admins = members.filter((m) => m.role === "admin" && m.userId !== myId);
  if (admins.length === 0) return null;
  return (
    <div className="settings-card">
      <p className="settings-card-label">Transfer ownership</p>
      <p className="muted" style={{ marginBottom: 12 }}>
        Move ownership of {teamName} to another Admin. You stay on as an Admin, and both of you get an email about the change.
      </p>
      <div className="inline-form" style={{ marginBottom: 8 }}>
        <select aria-label="New owner" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Choose an Admin…</option>
          {admins.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
        </select>
        <input aria-label="Your password" type="password" placeholder="Your password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="button" className="btn" disabled={busy || !target || !password} onClick={async () => {
          const chosen = admins.find((m) => m.userId === target);
          const ok = await confirmDialog(`Make ${chosen?.name ?? "this Admin"} the owner of ${teamName}? You will stay on as an Admin.`);
          if (!ok) return;
          setBusy(true); setErr("");
          try {
            await api.transferWorkspaceOwnership(workspaceId, target, password);
            window.location.reload();
          } catch (e: any) { setErr(e.message || "Could not transfer ownership."); } finally { setBusy(false); }
        }}>{busy ? "Working..." : "Transfer"}</button>
      </div>
      {err && <p className="form-error">{err}</p>}
    </div>
  );
}

function MappingSection({ workspaceId, members, initialCount }: { workspaceId: string; members: PeoplePayload["members"]; initialCount: number }) {
  const [preview, setPreview] = useState<MappingPreviewRow[] | null>(null);
  const [sorted, setSorted] = useState<import("../lib/api").MappingDecisionBatch[]>([]);
  const [openSection, setOpenSection] = useState(false);
  const [err, setErr] = useState("");
  const [memberChoice, setMemberChoice] = useState<Record<string, string>>({});

  async function loadMapping() {
    const result = await api.getOwnerMapping(workspaceId);
    setPreview(result.preview);
    setSorted(result.sorted);
  }

  useEffect(() => {
    if (openSection && preview === null) loadMapping().catch((e: any) => setErr(e.message || "Could not load the list."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSection]);

  async function decide(row: MappingPreviewRow, decision: "member" | "stakeholder" | "text", memberUserId?: string) {
    setErr("");
    try {
      await api.confirmOwnerMapping(workspaceId, row.ownerText, decision, memberUserId);
      await loadMapping();
    } catch (e: any) { setErr(e.message || "Could not save that decision."); }
  }

  const count = preview ? preview.length : initialCount;
  return (
    <div className="settings-card">
      <p className="settings-card-label">Task owners to sort out</p>
      <p className="muted" style={{ marginBottom: 12 }}>
        Some tasks name their owner as typed text. Match each name to the right person so "my work" means the same thing everywhere. Nothing typed is deleted, and every match can be undone.
      </p>
      {!openSection ? (
        <button type="button" className="btn" onClick={() => setOpenSection(true)}>
          {count > 0 ? `Review ${count} name${count === 1 ? "" : "s"}` : "Review"}
        </button>
      ) : preview === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          {preview.length === 0 && <p className="muted">All sorted. Nothing left to match.</p>}
          {preview.map((row) => (
            <div key={row.ownerText} style={{ borderBottom: "1px solid var(--border)", padding: "12px 0" }}>
              <div style={{ fontWeight: 600 }}>“{row.ownerText}” <span className="muted" style={{ fontWeight: 400 }}>· {row.taskCount} task{row.taskCount === 1 ? "" : "s"} · {row.projectNames.join(", ")}</span></div>
              {row.kind === "candidate" && row.candidate && (
                <>
                  <p className="muted" style={{ margin: "6px 0" }}>{row.candidate.ruleLabel}</p>
                  <button type="button" className="btn btn-primary btn-small" onClick={() => decide(row, "member", row.candidate!.userId)}>
                    Yes, that's {row.candidate.name}
                  </button>
                </>
              )}
              {row.kind === "stakeholder" && (
                <p className="muted" style={{ margin: "6px 0" }}>This matches a stakeholder on the project, {row.stakeholderName}. Stakeholders don't sign in, so the name stays as the record.</p>
              )}
              {row.kind === "multi" && (
                <p className="muted" style={{ margin: "6px 0" }}>This looks like more than one person, so it can't be matched to one member. Edit those tasks individually, or keep the text.</p>
              )}
              {row.kind === "ambiguous" && (
                <p className="muted" style={{ margin: "6px 0" }}>This name matches more than one person. Choose who it means:</p>
              )}
              {row.kind === "none" && (
                <p className="muted" style={{ margin: "6px 0" }}>No exact match found. Choose a member, or keep the text.</p>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
                <select aria-label={`Match "${row.ownerText}" to a member`} value={memberChoice[row.ownerText] ?? ""} onChange={(e) => setMemberChoice((c) => ({ ...c, [row.ownerText]: e.target.value }))}>
                  <option value="">Match to a member…</option>
                  {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                </select>
                <button type="button" className="btn btn-small" disabled={!memberChoice[row.ownerText]} onClick={() => decide(row, "member", memberChoice[row.ownerText])}>
                  Match
                </button>
                {row.kind === "stakeholder" && (
                  <button type="button" className="btn btn-small" onClick={() => decide(row, "stakeholder")}>Record as the stakeholder</button>
                )}
                <button type="button" className="btn btn-ghost btn-small" onClick={() => decide(row, "text")}>Keep as text</button>
              </div>
            </div>
          ))}
          {sorted.length > 0 && (
            <>
              <p className="settings-card-label" style={{ marginTop: 18 }}>Sorted</p>
              {sorted.map((b) => (
                <div className="member-row" key={b.batchId}>
                  <div className="member-info">
                    <div className="member-name">“{b.ownerText}”</div>
                    <div className="member-email">
                      {b.decision === "member" && `Matched to ${b.memberName ?? "a member"}`}
                      {b.decision === "auto_self_match" && `Matched automatically to ${b.memberName ?? "the project owner"} (exact name match)`}
                      {b.decision === "stakeholder" && "Recorded as a stakeholder"}
                      {b.decision === "text" && "Kept as text"}
                      {" · "}{b.taskCount} task{b.taskCount === 1 ? "" : "s"} · {b.projectNames.join(", ")}
                      {b.decidedByName ? ` · by ${b.decidedByName}` : ""}
                    </div>
                  </div>
                  <button type="button" className="btn-link" onClick={async () => {
                    setErr("");
                    try { await api.undoOwnerMapping(b.batchId); await loadMapping(); }
                    catch (e: any) { setErr(e.message || "Could not undo."); }
                  }}>Undo</button>
                </div>
              ))}
            </>
          )}
        </>
      )}
      {err && <p className="form-error">{err}</p>}
    </div>
  );
}
