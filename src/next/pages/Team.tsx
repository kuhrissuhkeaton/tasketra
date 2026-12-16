import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type AccessRole, type Project, type ProjectMember } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { TeamOutside } from "./TeamOutside";
import { useToast } from "../Toast";
import { fmtDay } from "../../lib/format";
import { FIVE_ROLES, fiveRoleLabel, initialsOf, kindMessage } from "../people";
import { accessWords, dateInputValue, daysFrom, endOfDay, hasEnded, memberSub, roleCan } from "../team";

type Data = {
  project: Project;
  owner: { id: string; email: string };
  members: ProjectMember[];
  rolesOn: boolean;
  canGive: AccessRole[];
};

/** A project's Team: who is on this project, their role here, and when a guest's access ends. */
export default function Team() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const readOnly = user?.plan === "paused";
  const isPreview = import.meta.env.VITE_HOME_PREVIEW === "1";
  useDocumentTitle(data ? `Team · ${data.project.name}` : "Team");

  async function load() {
    setFailed(false);
    try {
      const [{ project }, list] = await Promise.all([api.getProject(id), api.listMembers(id)]);
      setData({ project, owner: list.owner, members: list.members, rolesOn: list.rolesOn === true, canGive: list.rolesYouCanGive ?? [] });
    } catch {
      setFailed(true);
    }
  }
  async function reload() {
    try {
      const list = await api.listMembers(id);
      setData((d) => d && { ...d, owner: list.owner, members: list.members, rolesOn: list.rolesOn === true, canGive: list.rolesYouCanGive ?? [] });
    } catch { /* the list on screen stays; the next visit loads it again */ }
  }
  useEffect(() => { setData(null); load(); }, [id]);

  if (failed) return <LoadError what="this project's team" onRetry={load} />;
  if (!data) return <Loading label="Loading the team" />;

  const { rolesOn, canGive } = data;
  const isCreator = data.owner?.id === user?.id;
  // With roles on, the server says which roles you may give; today, only the creator invites.
  const canManage = !readOnly && (rolesOn ? canGive.length > 0 : isCreator);
  const me = (m: ProjectMember) => !!user?.email && m.email.toLowerCase() === user.email.toLowerCase();

  async function changeAccess(m: ProjectMember, role: AccessRole, expiresAt?: string | null) {
    const before = { role: m.access_role ?? "project_manager", expiresAt: m.access_expires_at ?? null };
    try {
      await api.setMemberAccess(id, m.id, role, role === "guest" ? expiresAt : null);
      await reload();
      setEditingDate(null);
      toast.show({
        title: role === before.role ? `${m.email}'s access date changed` : `${m.email} is now ${fiveRoleLabel(role)} here`,
        detail: role === "guest" && before.role !== "guest" ? "Their access ends in 30 days. You can change the date." : undefined,
        // Someone added before roles had no chosen role to go back to, so no Undo there.
        undo: m.access_role_set === false ? undefined : async () => {
          try { await api.setMemberAccess(id, m.id, before.role, before.role === "guest" ? before.expiresAt : null); } finally { await reload(); }
        },
      });
    } catch (e) {
      toast.show({ title: "Nothing was changed", detail: kindMessage(e, "Try again in a moment.") });
    }
  }

  async function remove(m: ProjectMember) {
    setConfirming(null);
    try {
      await api.removeMember(id, m.id);
      await reload();
      toast.show(isPreview && m.status === "invited"
        ? { title: "Sample invitation withdrawn", detail: m.email }
        : { title: me(m) ? "You left this project" : `${m.email} was removed from this project`, detail: "What they made stays in the project." });
    } catch (e) {
      toast.show({ title: "Nothing was changed", detail: kindMessage(e, "Try again in a moment.") });
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects/${id}`}>{data.project.name}</Link></p>
          <h1 className="nx-h1">Team</h1>
          <p className="nx-lede">
            {rolesOn
              ? "Everyone involved: who works on this project, what each person can do here, and who to keep informed."
              : "Everyone involved: who works on this project and who to keep informed."}
          </p>
        </div>
      </div>
      <ProjectTabs projectId={id} />
      {isPreview && <p className="nx-muted">Try adding someone with an @example.invalid address. Sample invitations are saved without sending email.</p>}

      <div className="nx-people">
        <div className="nx-people-main">
          <section className="nx-card" style={{ overflow: "hidden" }} aria-labelledby="nx-team-list">
            <h2 className="nx-card-title" id="nx-team-list">Working on this project <span className="nx-count">{data.members.length + 1}</span></h2>
            <ul className="nx-list">
              <li className="nx-row nx-person">
                <span className="nx-avatar" aria-hidden="true">{initialsOf(data.owner?.email ?? "?")}</span>
                <div className="nx-row-main">
                  <div className="nx-row-title nx-person-name">{data.owner?.email}{isCreator && <span className="nx-muted"> (you)</span>}</div>
                  <div className="nx-row-sub">Created this project</div>
                </div>
                <span className="nx-pill nx-pill-ok">{rolesOn ? "Project manager" : "Owner"}</span>
              </li>
              {data.members.map((m) => {
                const role = m.access_role ?? "project_manager";
                const ended = hasEnded(m);
                const access = accessWords(m);
                // Added before roles: full rights as today until someone gives them a role.
                const notChosen = m.access_role_set === false;
                const canChange = rolesOn && canManage && (!isPreview || m.status === "active") && (canGive.includes(role) || notChosen);
                const selectId = `nx-team-role-${m.id}`;
                return (
                  <li key={m.id} className="nx-row nx-person">
                    <span className="nx-avatar" aria-hidden="true">{initialsOf(m.email)}</span>
                    <div className="nx-row-main">
                      <div className="nx-row-title nx-person-name">{m.email}{me(m) && <span className="nx-muted"> (you)</span>}</div>
                      <div className="nx-row-sub nx-wrap">
                        {[memberSub(m), access, rolesOn && notChosen ? "Added before roles. Choose a role when you are ready" : null].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <div className="nx-person-controls">
                      {canChange && role === "guest" && editingDate !== m.id && (
                        <button type="button" className="nx-more" onClick={() => setEditingDate(m.id)} aria-label={`Change when access ends for ${m.email}`}>
                          {ended ? "Give access again" : "Change end date"}
                        </button>
                      )}
                      {canChange ? (
                        <>
                          <label htmlFor={selectId} className="nx-sr-only">Role for {m.email} on this project</label>
                          <select id={selectId} className="nx-input nx-input-sm nx-role-select" value={role} onChange={(e) => changeAccess(m, e.target.value as AccessRole)}>
                            {!canGive.includes(role) && <option value={role} disabled>{fiveRoleLabel(role)} (from before roles)</option>}
                            {FIVE_ROLES.filter((r) => canGive.includes(r.key)).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                          </select>
                        </>
                      ) : rolesOn ? (
                        <span className={`nx-pill ${ended ? "nx-pill-soon" : "nx-pill-neutral"}`}>{fiveRoleLabel(role)}{ended ? " · access ended" : ""}</span>
                      ) : null}
                      {(!isPreview || m.status === "invited") && (canManage || me(m)) && !readOnly && (
                        <button type="button" className="nx-more" onClick={() => setConfirming(m.id)} aria-label={me(m) ? "Leave this project" : `Remove ${m.email}`}>
                          {me(m) ? "Leave" : "Remove"}
                        </button>
                      )}
                    </div>
                    {editingDate === m.id && (
                      <EndDateForm
                        email={m.email}
                        initial={m.access_expires_at && !ended ? dateInputValue(new Date(m.access_expires_at)) : dateInputValue(daysFrom(new Date(), 30))}
                        onSave={(value) => changeAccess(m, "guest", endOfDay(value))}
                        onCancel={() => setEditingDate(null)}
                      />
                    )}
                    {confirming === m.id && (
                      <div className="nx-confirm" role="group" aria-label={me(m) ? "Leave this project?" : `Remove ${m.email}?`}>
                        <p>{me(m) ? "Leave this project? Your access ends right away." : `Remove ${m.email} from this project? Their access ends right away. What they made stays.`}</p>
                        <div className="nx-confirm-actions">
                          <button type="button" className="nx-btn nx-btn-danger" onClick={() => remove(m)}>{me(m) ? "Leave this project" : `Remove ${m.email}`}</button>
                          <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {data.members.length === 0 && <p className="nx-muted nx-card-pad">Nobody else is on this project yet.</p>}
          </section>
          <TeamOutside projectId={id} canEdit={data.project.can_manage === true && !readOnly} />
        </div>

        <aside className="nx-people-side">
          {canManage && <AddPerson projectId={id} rolesOn={rolesOn} canGive={canGive} onAdded={reload} />}
          {rolesOn && (
            <section className="nx-card nx-card-pad" aria-labelledby="nx-team-roles">
              <h2 className="nx-eyebrow" id="nx-team-roles">What each role can do here</h2>
              <dl className="nx-roles">
                {FIVE_ROLES.filter((r) => r.key !== "admin").map((r) => (
                  <div key={r.key}><dt>{r.label}</dt><dd>{r.can}</dd></div>
                ))}
              </dl>
              <p className="nx-muted nx-people-note">Admins are set for the whole team, on the <Link to={`${NEXT_BASE}/people`}>People</Link> page.</p>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

function EndDateForm({ email, initial, onSave, onCancel }: { email: string; initial: string; onSave: (value: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const today = dateInputValue(new Date());
  const id = `nx-team-end-${email.replace(/\W+/g, "-")}`;
  return (
    <form className="nx-confirm nx-team-end" onSubmit={(e) => { e.preventDefault(); if (value >= today) onSave(value); }}>
      <label htmlFor={id} className="nx-field-label">Access for {email} ends on</label>
      <div className="nx-confirm-actions">
        <input id={id} type="date" className="nx-input nx-input-sm" min={today} value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className="nx-btn nx-btn-primary" disabled={!value || value < today}>Save date</button>
        <button type="button" className="nx-btn nx-btn-outline" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function AddPerson({ projectId, rolesOn, canGive, onAdded }: { projectId: string; rolesOn: boolean; canGive: AccessRole[]; onAdded: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AccessRole>(canGive.includes("team_member") ? "team_member" : canGive[0] ?? "team_member");
  const [ends, setEnds] = useState(dateInputValue(daysFrom(new Date(), 30)));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const today = dateInputValue(new Date());
  const guest = rolesOn && role === "guest";
  const isPreview = import.meta.env.VITE_HOME_PREVIEW === "1";

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const address = email.trim();
    if (!address || busy) return;
    if (isPreview && !/^[a-z0-9._+%-]+@example\.invalid$/i.test(address)) { setProblem("Use an @example.invalid address in the preview."); return; }
    if (guest && (!ends || ends < today)) { setProblem("Choose an end date from today on."); return; }
    setBusy(true);
    setProblem(null);
    try {
      await (rolesOn
        ? api.inviteMember(projectId, address, { accessRole: role, accessExpiresAt: guest ? endOfDay(ends) : null })
        : api.inviteMember(projectId, address));
      setEmail("");
      toast.show({ title: isPreview ? "Sample project invitation saved" : `${address} was added`, detail: rolesOn ? `As ${fiveRoleLabel(role)}${guest ? `, until ${fmtDay(ends)}` : ""}.` : undefined });
      onAdded();
    } catch (err) {
      setProblem(kindMessage(err, "That did not go through. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-team-add">
      <h2 className="nx-eyebrow" id="nx-team-add">Add someone to this project</h2>
      <form onSubmit={add}>
        <div className="nx-field">
          <label htmlFor="nx-team-email" className="nx-field-label">Email address</label>
          <input id="nx-team-email" type="email" className="nx-input" placeholder={isPreview ? "name@example.invalid" : "name@company.com"} value={email} onChange={(e) => { setEmail(e.target.value); setProblem(null); }} />
        </div>
        {rolesOn && (
          <div className="nx-field">
            <label htmlFor="nx-team-role" className="nx-field-label">Role on this project</label>
            <select id="nx-team-role" className="nx-input" value={role} onChange={(e) => setRole(e.target.value as AccessRole)} aria-describedby="nx-team-role-help">
              {FIVE_ROLES.filter((r) => canGive.includes(r.key)).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
            <p id="nx-team-role-help" className="nx-muted nx-people-note">{roleCan(role)}</p>
          </div>
        )}
        {guest && (
          <div className="nx-field">
            <label htmlFor="nx-team-ends" className="nx-field-label">Access ends on</label>
            <input id="nx-team-ends" type="date" className="nx-input" min={today} value={ends} onChange={(e) => { setEnds(e.target.value); setProblem(null); }} aria-describedby="nx-team-ends-help" />
            <p id="nx-team-ends-help" className="nx-muted nx-people-note">30 days from today unless you change it. You can extend it later.</p>
          </div>
        )}
        {problem && <p className="nx-error" role="alert">{problem}</p>}
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || !email.trim()}>{isPreview ? (busy ? "Saving..." : "Save sample invitation") : busy ? "Adding..." : "Add to project"}</button>
      </form>
    </section>
  );
}
