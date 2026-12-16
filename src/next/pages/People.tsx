import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, type AccessRole, type MappingDecisionBatch, type MappingPreviewRow, type PeoplePayload, type WorkspaceSummary } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { HOME_PATH } from "../nav";
import { FIVE_ROLES, ROLES, fiveRoleLabel, initialsOf, inviteWords, joinedWords, kindMessage, parseEmails, roleLabel, roleOf, sortByFiveRoles, sortMembers, type Member } from "../people";

/** People (mockup A2): your team, what each role can do, and invites. */
export default function People() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [data, setData] = useState<PeoplePayload | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const readOnly = user?.plan === "paused";
  const isPreview = import.meta.env.VITE_HOME_PREVIEW === "1";
  useDocumentTitle("People");

  const workspaceId = params.get("workspaceId") ?? summary?.ownWorkspace?.workspaceId ?? summary?.memberships[0]?.workspaceId ?? null;

  async function load() {
    setFailed(false);
    try {
      const s = await api.getWorkspaceSummary();
      setSummary(s);
      const id = params.get("workspaceId") ?? s.ownWorkspace?.workspaceId ?? s.memberships[0]?.workspaceId ?? null;
      setData(id ? await api.getPeople(id) : null);
    } catch {
      setFailed(true);
    }
  }
  async function reload() {
    if (!workspaceId) return load();
    try { setData(await api.getPeople(workspaceId)); } catch { setFailed(true); }
  }
  useEffect(() => { load(); }, [params.get("workspaceId")]);

  if (failed) return <LoadError what="your team" onRetry={load} />;
  if (!summary) return <Loading label="Loading your team" />;

  if (!data || !workspaceId) {
    return (
      <>
        <Head title="People" />
        <Invitations summary={summary} readOnly={readOnly} onAnswered={load} />
        <section className="nx-card nx-empty">
          <p className="nx-empty-title">You are not on a team yet</p>
          <p>When someone invites you to their team, the invitation shows up here. Your own projects keep working on their own.</p>
        </section>
      </>
    );
  }

  const isAdmin = data.myRole === "admin" && !readOnly;
  const team = data.workspace.displayName;
  const adminTeams = summary.memberships.filter((m) => m.role === "admin");
  // Five roles: while the switch is on, the server sends each person's role.
  const rolesOn = data.rolesOn === true;
  const members = rolesOn ? sortByFiveRoles(data.members) : sortMembers(data.members);

  type AnyRole = "admin" | "member" | AccessRole;
  const currentRole = (m: Member): AnyRole => (rolesOn ? m.accessRole ?? "project_manager" : m.role);
  const roleWords = (r: AnyRole) => (r === "member" ? "a Member" : r === "admin" ? "an Admin" : fiveRoleLabel(r as AccessRole));

  async function changeRole(m: Member, role: AnyRole) {
    const before = currentRole(m);
    const put = (r: AnyRole) => setData((d) => d && {
      ...d,
      members: d.members.map((x) => (x.rowId !== m.rowId ? x : rolesOn
        ? { ...x, accessRole: r as AccessRole, role: r === "admin" ? "admin" : "member" }
        : { ...x, role: r as "admin" | "member" })),
    });
    put(role);
    try {
      await api.setWorkspaceMemberRole(workspaceId!, m.rowId, role);
      toast.show({
        title: `${m.name} is now ${roleWords(role)}`,
        undo: async () => {
          put(before);
          try { await api.setWorkspaceMemberRole(workspaceId!, m.rowId, before); } catch { await reload(); }
        },
      });
    } catch (e) {
      put(before);
      toast.show({ title: "The role did not change", detail: kindMessage(e, "Nothing was changed. Try again in a moment.") });
    }
  }

  async function remove(m: Member, self: boolean) {
    setConfirming(null);
    try {
      const result = await api.removeWorkspaceMember(workspaceId!, m.rowId);
      if (self) { navigate(HOME_PATH); return; }
      await reload();
      const n = result.unassignedOpenTasks;
      toast.show({ title: `${m.name} was removed`, detail: n > 0 ? `${n} open ${n === 1 ? "task" : "tasks"} now ${n === 1 ? "has" : "have"} no owner.` : "Their work stays in the projects." });
    } catch (e) {
      toast.show({ title: self ? "You are still on the team" : `${m.name} is still on the team`, detail: kindMessage(e, "Nothing was changed. Try again in a moment.") });
    }
  }

  async function inviteAction(kind: "resend" | "revoke" | "resend-mine" | "withdraw", rowId: string, email: string) {
    try {
      if (kind === "resend") await api.resendWorkspaceInvite(workspaceId!, rowId);
      if (kind === "revoke") await api.revokeWorkspaceInvite(workspaceId!, rowId);
      if (kind === "resend-mine") await api.resolveSuspendedInvite(workspaceId!, rowId, "resend");
      if (kind === "withdraw") await api.resolveSuspendedInvite(workspaceId!, rowId, "withdraw");
      await reload();
      toast.show({ title: kind === "revoke" || kind === "withdraw" ? "Invitation withdrawn" : "Invitation sent again", detail: email });
    } catch (e) {
      toast.show({ title: "That did not go through", detail: kindMessage(e, "Nothing was changed. Try again in a moment.") });
    }
  }

  return (
    <>
      <Head
        title={team}
        lede={rolesOn
          ? `${data.workspace.seatsUsed} of ${data.workspace.cap} member spots used. Stakeholders and guests are free and do not use a spot${data.freeUsed ? ` (${data.freeUsed} on the team)` : ""}. Each role is described below in plain words.`
          : `${data.workspace.seatsUsed} of ${data.workspace.cap} member spots used. Each role is described below in plain words.`}
      />
      {isPreview && <p className="nx-muted">Try inviting someone with an @example.invalid address. Sample invitations are saved without sending email.</p>}
      {adminTeams.length > 1 && (
        <div className="nx-field nx-people-switch">
          <label htmlFor="nx-team" className="nx-field-label">Team</label>
          <select id="nx-team" className="nx-input" value={workspaceId} onChange={(e) => setParams({ workspaceId: e.target.value })}>
            {adminTeams.map((t) => <option key={t.workspaceId} value={t.workspaceId}>{t.displayName}</option>)}
          </select>
        </div>
      )}
      <Invitations summary={summary} readOnly={readOnly} onAnswered={load} />

      <div className="nx-people">
        <div className="nx-people-main">
          <section className="nx-card" style={{ overflow: "hidden" }} aria-labelledby="nx-people-list">
            <h2 className="nx-card-title" id="nx-people-list">People <span className="nx-count">{members.length}</span></h2>
            <ul className="nx-list">
              {members.map((m) => {
                const self = m.userId === user?.id;
                const canEdit = isAdmin && !m.isCreator && !self;
                return (
                  <li key={m.rowId} className="nx-row nx-person">
                    <span className="nx-avatar" aria-hidden="true">{initialsOf(m.name)}</span>
                    <div className="nx-row-main">
                      <div className="nx-row-title nx-person-name">{m.name}{self && <span className="nx-muted"> (you)</span>}</div>
                      <div className="nx-row-sub">{[m.email, joinedWords(m)].filter(Boolean).join(" · ")}</div>
                    </div>
                    {canEdit ? (
                      <select className="nx-input nx-input-sm nx-role-select" aria-label={`Role for ${m.name}`} value={currentRole(m)} onChange={(e) => changeRole(m, e.target.value as AnyRole)}>
                        {rolesOn
                          ? FIVE_ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)
                          : <><option value="admin">Admin</option><option value="member">Member</option></>}
                      </select>
                    ) : rolesOn ? (
                      <span className={`nx-pill ${m.isCreator || m.accessRole === "admin" ? "nx-pill-ok" : "nx-pill-neutral"}`}>{m.isCreator ? "Owner" : fiveRoleLabel(m.accessRole ?? "project_manager")}</span>
                    ) : (
                      <span className={`nx-pill ${roleOf(m) === "member" ? "nx-pill-neutral" : "nx-pill-ok"}`}>{roleLabel(m)}</span>
                    )}
                    {!isPreview && (canEdit || (self && !m.isCreator && !readOnly)) && (
                      confirming === m.rowId ? (
                        <div className="nx-confirm" role="group" aria-label={self ? "Leave the team?" : `Remove ${m.name}?`}>
                          <p>
                            {self
                              ? `Leave ${team}? Your access ends right away. What you made stays with the team.`
                              : `Remove ${m.name} from ${team}? They lose access to its projects right away. Their open tasks will have no owner. What they made stays, with their name on it.`}
                          </p>
                          <div className="nx-confirm-actions">
                            <button type="button" className="nx-btn nx-btn-danger" onClick={() => remove(m, self)}>{self ? "Leave the team" : `Remove ${m.name}`}</button>
                            <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(null)}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <button type="button" className="nx-more" onClick={() => setConfirming(m.rowId)} aria-label={self ? "Leave the team" : `Remove ${m.name}`}>
                          {self ? "Leave" : "Remove"}
                        </button>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {data.invited.length > 0 && (
            <section className="nx-card" style={{ overflow: "hidden" }} aria-labelledby="nx-people-invited">
              <h2 className="nx-card-title" id="nx-people-invited">Invited <span className="nx-count">{data.invited.length}</span></h2>
              <ul className="nx-list">
                {data.invited.map((i) => (
                  <li key={i.rowId} className="nx-row nx-person">
                    <span className="nx-avatar nx-avatar-invited" aria-hidden="true">{initialsOf(i.email)}</span>
                    <div className="nx-row-main">
                      <div className="nx-row-title">{i.email}</div>
                      <div className="nx-row-sub nx-wrap">{rolesOn && i.accessRole ? `Joins as ${fiveRoleLabel(i.accessRole)}. ` : ""}{isPreview ? "Sample invitation pending. No email sent." : inviteWords(i)}</div>
                    </div>
                    {isAdmin && (
                      <div className="nx-person-actions">
                        {!isPreview && <button type="button" className="nx-more" onClick={() => inviteAction(i.suspended ? "resend-mine" : "resend", i.rowId, i.email)}>{i.suspended ? "Resend as mine" : "Resend"}</button>}
                        <button type="button" className="nx-more" onClick={() => inviteAction(i.suspended ? "withdraw" : "revoke", i.rowId, i.email)}>Withdraw</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {isAdmin && !isPreview && <Matching workspaceId={workspaceId} members={members} pending={data.mappingPending ?? 0} />}
        </div>

        <aside className="nx-people-side">
          {isAdmin && <InviteCard workspaceId={workspaceId} team={team} inviter={user?.display_name || "you"} rolesOn={rolesOn} onSent={reload} />}
          <section className="nx-card nx-card-pad" aria-labelledby="nx-roles">
            <h2 className="nx-eyebrow" id="nx-roles">What each role can do</h2>
            <dl className="nx-roles">
              {(rolesOn ? FIVE_ROLES : ROLES).map((r) => (
                <div key={r.key}>
                  <dt>{r.label}</dt>
                  <dd>{r.can}</dd>
                </div>
              ))}
            </dl>
          </section>
          {isAdmin && !isPreview && <RenameCard workspaceId={workspaceId} current={data.workspace.name} placeholder={team} onSaved={reload} />}
          {data.isCreator && !readOnly && !isPreview && (
            <HandOverCard workspaceId={workspaceId} team={team} members={members} myId={user?.id ?? ""} onDone={reload} />
          )}
        </aside>
      </div>
    </>
  );
}

function Head({ title, lede }: { title: string; lede?: string }) {
  return (
    <div className="nx-page-head">
      <div>
        <p className="nx-crumb">People</p>
        <h1 className="nx-h1">{title}</h1>
        {lede && <p className="nx-lede">{lede}</p>}
      </div>
    </div>
  );
}

function Invitations({ summary, readOnly, onAnswered }: { summary: WorkspaceSummary; readOnly: boolean; onAnswered: () => void }) {
  const toast = useToast();
  if (summary.invitations.length === 0) return null;
  async function answer(workspaceId: string, name: string, accept: boolean) {
    try {
      await api.respondToWorkspaceInvite(workspaceId, accept);
      toast.show({ title: accept ? `You joined ${name}` : "Invitation declined", detail: accept ? "Its projects now show up in your list." : undefined });
      onAnswered();
    } catch (e) {
      toast.show({ title: "That did not go through", detail: kindMessage(e, "Try again in a moment.") });
    }
  }
  return (
    <section className="nx-card nx-card-pad nx-people-invites" aria-labelledby="nx-invites-for-you">
      <h2 className="nx-eyebrow" id="nx-invites-for-you">Invitations for you</h2>
      <ul className="nx-list">
        {summary.invitations.map((i) => (
          <li key={i.workspaceId} className="nx-people-invite">
            <p><b>{i.inviterName ?? "Someone"}</b> invited you to join <b>{i.displayName}</b>.</p>
            {!readOnly && (
              <div className="nx-confirm-actions">
                <button type="button" className="nx-btn nx-btn-primary" onClick={() => answer(i.workspaceId, i.displayName, true)}>Join {i.displayName}</button>
                <button type="button" className="nx-btn nx-btn-outline" onClick={() => answer(i.workspaceId, i.displayName, false)}>Decline</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function InviteCard({ workspaceId, team, inviter, rolesOn, onSent }: { workspaceId: string; team: string; inviter: string; rolesOn: boolean; onSent: () => void }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [role, setRole] = useState<AccessRole>("team_member");
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const { valid, invalid } = parseEmails(text);
  const isPreview = import.meta.env.VITE_HOME_PREVIEW === "1";

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (valid.length === 0 || busy) return;
    setBusy(true);
    const failed: string[] = [];
    let sent = 0;
    for (const email of valid) {
      if (isPreview && !/^[a-z0-9._+%-]+@example\.invalid$/i.test(email)) {
        failed.push(`${email}: use an @example.invalid address in the preview.`);
        continue;
      }
      try { await (rolesOn ? api.inviteToWorkspace(workspaceId, email, role) : api.inviteToWorkspace(workspaceId, email)); sent++; }
      catch (err) { failed.push(`${email}: ${kindMessage(err, "This one did not send. Try it again.")}`); }
    }
    setBusy(false);
    setProblems([...invalid.map((x) => `${x}: this does not look like an email address.`), ...failed]);
    setText(failed.map((f) => f.split(":")[0]).join("\n"));
    if (sent > 0) {
      toast.show(isPreview
        ? { title: sent === 1 ? "Sample invitation saved" : `${sent} sample invitations saved`, detail: "You can find them under Invited." }
        : { title: sent === 1 ? "Invitation sent" : `${sent} invitations sent`, detail: "They will see your team's name and your name. Nothing else." });
      onSent();
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-invite-title">
      <h2 className="nx-eyebrow" id="nx-invite-title">Invite people</h2>
      <form onSubmit={send}>
        <div className="nx-field">
          <label htmlFor="nx-invite-emails" className="nx-field-label">Email addresses</label>
          <textarea id="nx-invite-emails" className="nx-input nx-invite-box" rows={3} placeholder={isPreview ? "teammate@example.invalid" : "teammate@company.com"} value={text} onChange={(e) => { setText(e.target.value); setProblems([]); }} aria-describedby="nx-invite-help" />
        </div>
        <p id="nx-invite-help" className="nx-muted nx-people-note">
          {isPreview ? "Use one or more @example.invalid addresses, separated by commas or new lines." : rolesOn
            ? `One or more, separated by commas or new lines. They will see only ${team} and your name (${inviter}).`
            : `One or more, separated by commas or new lines. Everyone joins as a Member, and you can make someone an Admin once they join. They will see only ${team} and your name (${inviter}).`}
        </p>
        {rolesOn && (
          <div className="nx-field">
            <label htmlFor="nx-invite-role" className="nx-field-label">Role</label>
            <select id="nx-invite-role" className="nx-input" value={role} onChange={(e) => setRole(e.target.value as AccessRole)} aria-describedby="nx-invite-role-help">
              {FIVE_ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
            <p id="nx-invite-role-help" className="nx-muted nx-people-note">{FIVE_ROLES.find((r) => r.key === role)!.can} You can change it later.</p>
          </div>
        )}
        {problems.length > 0 && (
          <ul className="nx-error nx-invite-problems" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        )}
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || valid.length === 0}>
          {isPreview ? (busy ? "Saving..." : "Save sample invitation") : busy ? "Sending..." : valid.length > 1 ? `Send ${valid.length} invitations` : "Send invitation"}
        </button>
      </form>
    </section>
  );
}

function RenameCard({ workspaceId, current, placeholder, onSaved }: { workspaceId: string; current: string | null; placeholder: string; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || name.trim() === current) return;
    setBusy(true);
    try {
      await api.renameWorkspace(workspaceId, name.trim());
      toast.show({ title: "Team name saved", detail: name.trim() });
      onSaved();
    } catch (err) {
      toast.show({ title: "The name did not save", detail: kindMessage(err, "Try again in a moment.") });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-rename-title">
      <h2 className="nx-eyebrow" id="nx-rename-title">Team name</h2>
      <form onSubmit={save} className="nx-rename">
        <label htmlFor="nx-team-name" className="nx-sr-only">Team name</label>
        <input id="nx-team-name" className="nx-input" value={name} placeholder={placeholder} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="nx-btn nx-btn-outline" disabled={busy || !name.trim() || name.trim() === current}>Save</button>
      </form>
    </section>
  );
}

/** The owner hands the team to another Admin. Password first, then one
 *  plain confirmation; the server checks both again and emails both people. */
function HandOverCard({ workspaceId, team, members, myId, onDone }: { workspaceId: string; team: string; members: Member[]; myId: string; onDone: () => void }) {
  const toast = useToast();
  const [target, setTarget] = useState("");
  const [password, setPassword] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // The server's rule: ownership only moves to an active Admin of this team.
  const admins = members.filter((m) => m.role === "admin" && m.userId !== myId && !m.isCreator);
  const chosen = admins.find((m) => m.userId === target);

  async function handOver() {
    if (!chosen || !password || busy) return;
    setBusy(true);
    setProblem("");
    try {
      await api.transferWorkspaceOwnership(workspaceId, chosen.userId, password);
      toast.show({ title: `${chosen.name} now owns ${team}`, detail: "You stay on as an Admin. You both get an email about the change." });
      onDone();
    } catch (err) {
      setAsking(false);
      setProblem(kindMessage(err, "The team was not handed over. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-handover-title">
      <h2 className="nx-eyebrow" id="nx-handover-title">Hand over the team</h2>
      {admins.length === 0 ? (
        <p className="nx-muted nx-people-note">The team can only go to another Admin. Make someone an Admin first, and this will let you hand {team} to them.</p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (chosen && password) { setProblem(""); setAsking(true); } }}>
          <p className="nx-muted nx-people-note">Make another Admin the owner of {team}. You stay on as an Admin, and both of you get an email about the change.</p>
          <div className="nx-field">
            <label htmlFor="nx-handover-to" className="nx-field-label">New owner</label>
            <select id="nx-handover-to" className="nx-input" value={target} onChange={(e) => { setTarget(e.target.value); setAsking(false); setProblem(""); }}>
              <option value="">Choose an Admin</option>
              {admins.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
            </select>
          </div>
          <div className="nx-field">
            <label htmlFor="nx-handover-password" className="nx-field-label">Your password</label>
            <input id="nx-handover-password" className="nx-input" type="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setProblem(""); }} aria-describedby="nx-handover-help" />
            <p id="nx-handover-help" className="nx-muted nx-people-note">We ask for it because this cannot be undone from here. Only the new owner can hand the team back.</p>
          </div>
          {problem && <p className="nx-error" role="alert">{problem}</p>}
          {asking && chosen ? (
            <div className="nx-confirm nx-team-end" role="group" aria-labelledby="nx-handover-ask">
              <p id="nx-handover-ask">Make {chosen.name} the owner of {team}? You will stay on as an Admin.</p>
              <div className="nx-confirm-actions">
                <button type="button" className="nx-btn nx-btn-primary" onClick={handOver} disabled={busy}>{busy ? "Handing over..." : `Yes, make ${chosen.name} the owner`}</button>
                <button type="button" className="nx-btn nx-btn-outline" onClick={() => setAsking(false)} disabled={busy}>Cancel</button>
              </div>
            </div>
          ) : (
            <button type="submit" className="nx-btn nx-btn-outline" disabled={!chosen || !password}>Hand over the team</button>
          )}
        </form>
      )}
    </section>
  );
}

const KIND_WORDS: Record<MappingPreviewRow["kind"], string> = {
  candidate: "",
  stakeholder: "This matches a stakeholder on the project. Stakeholders do not sign in, so the name can stay as the record.",
  multi: "This looks like more than one person, so it cannot go to one member. Change those tasks one by one, or keep the text.",
  ambiguous: "This name fits more than one person. Choose who it means.",
  none: "No exact match. Choose a member, or keep the text.",
};

/** Typed task owners ("Maria", "M. Santos") matched to real people, so "my work" means the same everywhere. */
function Matching({ workspaceId, members, pending }: { workspaceId: string; members: Member[]; pending: number }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<MappingPreviewRow[] | null>(null);
  const [sorted, setSorted] = useState<MappingDecisionBatch[]>([]);
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState<Record<string, string>>({});

  async function load() {
    setFailed(false);
    try {
      const r = await api.getOwnerMapping(workspaceId);
      setRows(r.preview);
      setSorted(r.sorted);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { if (open && rows === null) load(); }, [open]);

  async function decide(row: MappingPreviewRow, decision: "member" | "stakeholder" | "text", userId?: string) {
    try {
      const r = await api.confirmOwnerMapping(workspaceId, row.ownerText, decision, userId);
      const who = decision === "member" ? members.find((m) => m.userId === userId)?.name ?? "that person" : null;
      toast.show({
        title: who ? `"${row.ownerText}" is now ${who}` : decision === "stakeholder" ? `"${row.ownerText}" kept as a stakeholder` : `"${row.ownerText}" kept as typed`,
        detail: `${r.tasksWritten} ${r.tasksWritten === 1 ? "task" : "tasks"}`,
        undo: async () => { try { await api.undoOwnerMapping(r.batchId); } finally { await load(); } },
      });
      await load();
    } catch (e) {
      toast.show({ title: "That match did not save", detail: kindMessage(e, "Nothing was changed. Try again in a moment.") });
    }
  }

  const count = rows ? rows.length : pending;
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-match-title">
      <div className="nx-match-head">
        <div>
          <h2 className="nx-card-head-title" id="nx-match-title">Task owners to match {count > 0 && <span className="nx-count">{count}</span>}</h2>
          <p className="nx-muted nx-people-note">Some tasks name their owner as typed text. Match each name to the right person so My work and Workload count it for them. Nothing typed is deleted, and every match can be undone.</p>
        </div>
        <button type="button" className="nx-btn nx-btn-outline" aria-expanded={open} aria-controls="nx-match-body" onClick={() => setOpen((v) => !v)}>
          {open ? "Hide" : count > 0 ? `Review ${count} ${count === 1 ? "name" : "names"}` : "Review"}
        </button>
      </div>
      {open && (
        <div id="nx-match-body">
          {failed ? (
            <div role="alert"><p>We could not load the names. Nothing was lost.</p><button type="button" className="nx-btn nx-btn-outline" onClick={load}>Try again</button></div>
          ) : rows === null ? (
            <p className="nx-muted">Loading the names...</p>
          ) : (
            <>
              {rows.length === 0 && <p className="nx-muted">All matched. Nothing left to sort out.</p>}
              <ul className="nx-list">
                {rows.map((row) => {
                  const id = `nx-match-${row.ownerText.replace(/\W+/g, "-")}`;
                  return (
                    <li key={row.ownerText} className="nx-match-row">
                      <p className="nx-match-name">"{row.ownerText}" <span className="nx-muted">· {row.taskCount} {row.taskCount === 1 ? "task" : "tasks"} · {row.projectNames.join(", ")}</span></p>
                      {row.kind === "candidate" && row.candidate ? (
                        <p className="nx-muted">{row.candidate.ruleLabel}</p>
                      ) : <p className="nx-muted">{KIND_WORDS[row.kind]}</p>}
                      <div className="nx-match-actions">
                        {row.kind === "candidate" && row.candidate && (
                          <button type="button" className="nx-btn nx-btn-primary" onClick={() => decide(row, "member", row.candidate!.userId)}>Yes, that is {row.candidate.name}</button>
                        )}
                        <label htmlFor={id} className="nx-sr-only">Match "{row.ownerText}" to a person</label>
                        <select id={id} className="nx-input nx-input-sm" value={choice[row.ownerText] ?? ""} onChange={(e) => setChoice((c) => ({ ...c, [row.ownerText]: e.target.value }))}>
                          <option value="">Choose a person...</option>
                          {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                        </select>
                        <button type="button" className="nx-btn nx-btn-outline" disabled={!choice[row.ownerText]} onClick={() => decide(row, "member", choice[row.ownerText])}>Match</button>
                        {row.kind === "stakeholder" && <button type="button" className="nx-btn nx-btn-outline" onClick={() => decide(row, "stakeholder")}>Keep as the stakeholder</button>}
                        <button type="button" className="nx-more" onClick={() => decide(row, "text")}>Keep as typed</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {sorted.length > 0 && (
                <details className="nx-match-done">
                  <summary>Already matched ({sorted.length})</summary>
                  <ul className="nx-list">
                    {sorted.map((b) => (
                      <li key={b.batchId} className="nx-row">
                        <div className="nx-row-main">
                          <div className="nx-row-title">"{b.ownerText}"</div>
                          <div className="nx-row-sub nx-wrap">
                            {b.decision === "member" || b.decision === "auto_self_match" ? `Matched to ${b.memberName ?? "a member"}` : b.decision === "stakeholder" ? "Kept as a stakeholder" : "Kept as typed"}
                            {` · ${b.taskCount} ${b.taskCount === 1 ? "task" : "tasks"}`}
                          </div>
                        </div>
                        <button type="button" className="nx-more" onClick={async () => {
                          try { await api.undoOwnerMapping(b.batchId); toast.show({ title: "Match undone", detail: `"${b.ownerText}"` }); }
                          catch (e) { toast.show({ title: "That did not undo", detail: kindMessage(e, "Try again in a moment.") }); }
                          await load();
                        }}>Undo</button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
