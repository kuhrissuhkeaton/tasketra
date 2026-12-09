import { useEffect, useState } from "react";
import { api, type Stakeholder, type StakeholderContactMethod, type StakeholderInterest } from "../../lib/api";
import { useToast } from "../Toast";
import { initialsOf, kindMessage } from "../people";
import { CONTACT_WAYS, LEVELS, decisionWords, engageWords, outsideSub } from "../team";

/**
 * People outside the team: sponsors, clients and others who care about the
 * project but don't sign in. This is the project's stakeholder list, shown
 * on the Team tab so everyone involved is in one place.
 */
export function TeamOutside({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const toast = useToast();
  const [people, setPeople] = useState<Stakeholder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // a person's id, or "new"
  const [confirming, setConfirming] = useState<string | null>(null);

  async function load() {
    setFailed(false);
    try {
      const { stakeholders } = await api.listStakeholders(projectId);
      setPeople(stakeholders);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setPeople(null); load(); }, [projectId]);

  async function remove(s: Stakeholder) {
    setConfirming(null);
    try {
      await api.deleteStakeholder(s.id);
      await load();
      toast.show({
        title: `${s.name} was removed`,
        detail: "They are in the Trash if you need them back.",
        undo: async () => { try { await api.restoreStakeholder(s.id); } finally { await load(); } },
      });
    } catch (e) {
      toast.show({ title: "Nothing was changed", detail: kindMessage(e, "Try again in a moment.") });
    }
  }

  return (
    <section className="nx-card nx-outside" style={{ overflow: "hidden" }} aria-labelledby="nx-outside-title">
      <div className="nx-outside-head">
        <div>
          <h2 className="nx-card-title" id="nx-outside-title">
            Outside the team {people && <span className="nx-count">{people.length}</span>}
          </h2>
          <p className="nx-muted nx-outside-lede">Sponsors, clients and others who care about this project but don't sign in. They use no member spot.</p>
        </div>
        {canEdit && editing !== "new" && people && (
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => { setEditing("new"); setConfirming(null); }}>Add a person</button>
        )}
      </div>

      {failed && (
        <p className="nx-card-pad nx-muted">
          This list didn't load. <button type="button" className="nx-more" onClick={load}>Try again</button>
        </p>
      )}
      {!people && !failed && <p className="nx-card-pad nx-muted" role="status">Loading people outside the team...</p>}

      {editing === "new" && (
        <OutsideForm
          projectId={projectId}
          onSaved={async (name) => { setEditing(null); await load(); toast.show({ title: `${name} was added` }); }}
          onCancel={() => setEditing(null)}
        />
      )}

      {people && people.length > 0 && (
        <ul className="nx-list">
          {people.map((s) => {
            const engage = engageWords(s.power_level, s.interest_level);
            const answered = decisionWords(s);
            const sub = outsideSub(s);
            if (editing === s.id) {
              return (
                <li key={s.id} className="nx-row nx-person">
                  <OutsideForm
                    projectId={projectId}
                    person={s}
                    onSaved={async (name) => { setEditing(null); await load(); toast.show({ title: `${name} was saved` }); }}
                    onCancel={() => setEditing(null)}
                  />
                </li>
              );
            }
            return (
              <li key={s.id} className="nx-row nx-person">
                <span className="nx-avatar nx-avatar-outside" aria-hidden="true">{initialsOf(s.name)}</span>
                <div className="nx-row-main">
                  <div className="nx-row-title nx-person-name">{s.name}</div>
                  {sub && <div className="nx-row-sub nx-wrap">{sub}</div>}
                  {answered && <div className="nx-row-sub">{answered}</div>}
                  {s.notes && <div className="nx-row-sub nx-outside-notes">{s.notes}</div>}
                </div>
                <div className="nx-person-controls">
                  {engage && <span className="nx-pill nx-pill-neutral" title="From how much influence and interest they have">{engage}</span>}
                  {canEdit && (
                    <>
                      <button type="button" className="nx-more" onClick={() => { setEditing(s.id); setConfirming(null); }} aria-label={`Edit ${s.name}`}>Edit</button>
                      <button type="button" className="nx-more" onClick={() => setConfirming(s.id)} aria-label={`Remove ${s.name}`}>Remove</button>
                    </>
                  )}
                </div>
                {confirming === s.id && (
                  <div className="nx-confirm" role="group" aria-label={`Remove ${s.name}?`}>
                    <p>Remove {s.name} from this project? Decisions they answered keep their answers.</p>
                    <div className="nx-confirm-actions">
                      <button type="button" className="nx-btn nx-btn-danger" onClick={() => remove(s)}>Remove {s.name}</button>
                      <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(null)}>Cancel</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {people && people.length === 0 && editing !== "new" && (
        <p className="nx-muted nx-card-pad">
          {canEdit
            ? "Nobody yet. Add your sponsor first. You can send them decisions to approve from a link."
            : "Nobody has been added yet."}
        </p>
      )}
    </section>
  );
}

function OutsideForm({ projectId, person, onSaved, onCancel }: {
  projectId: string;
  person?: Stakeholder;
  onSaved: (name: string) => void;
  onCancel: () => void;
}) {
  const key = person?.id ?? "new";
  const [name, setName] = useState(person?.name ?? "");
  const [role, setRole] = useState(person?.role ?? "");
  const [email, setEmail] = useState(person?.email ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [power, setPower] = useState<StakeholderInterest | "">(person?.power_level ?? "");
  const [interest, setInterest] = useState<StakeholderInterest | "">(person?.interest_level ?? "");
  const [contact, setContact] = useState<StakeholderContactMethod | "">(person?.preferred_contact ?? "");
  const [notes, setNotes] = useState(person?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const f = (field: string) => `nx-out-${field}-${key}`;
  const advice = engageWords(power || null, interest || null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      if (person) {
        await api.updateStakeholder(person.id, {
          name: clean, role: role.trim() || null, email: email.trim() || null, phone: phone.trim() || null,
          power_level: power || null, interest_level: interest || null, preferred_contact: contact || null, notes: notes.trim() || null,
        });
      } else {
        const { stakeholder } = await api.createStakeholder(projectId, clean, email.trim() || undefined, role.trim() || undefined, phone.trim() || undefined, power || undefined, interest || undefined);
        // Create takes the main fields; the rest are saved straight after.
        if (contact || notes.trim()) {
          await api.updateStakeholder(stakeholder.id, { preferred_contact: contact || null, notes: notes.trim() || null });
        }
      }
      onSaved(clean);
    } catch (err) {
      setProblem(kindMessage(err, "That didn't save. Try again in a moment."));
      setBusy(false);
    }
  }

  return (
    <form className="nx-outside-form" onSubmit={save} aria-label={person ? `Edit ${person.name}` : "Add a person outside the team"}>
      <div className="nx-outside-grid">
        <div className="nx-field">
          <label htmlFor={f("name")} className="nx-field-label">Name</label>
          <input id={f("name")} className="nx-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        </div>
        <div className="nx-field">
          <label htmlFor={f("role")} className="nx-field-label">Role or title <span className="nx-muted">(optional)</span></label>
          <input id={f("role")} className="nx-input" placeholder="Sponsor, client, director..." value={role} onChange={(e) => setRole(e.target.value)} />
        </div>
        <div className="nx-field">
          <label htmlFor={f("email")} className="nx-field-label">Email <span className="nx-muted">(optional)</span></label>
          <input id={f("email")} type="email" className="nx-input" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="nx-field">
          <label htmlFor={f("phone")} className="nx-field-label">Phone <span className="nx-muted">(optional)</span></label>
          <input id={f("phone")} type="tel" className="nx-input" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <div className="nx-field">
          <label htmlFor={f("power")} className="nx-field-label">Influence over the project</label>
          <select id={f("power")} className="nx-input" value={power} onChange={(e) => setPower(e.target.value as StakeholderInterest | "")}>
            <option value="">Not sure yet</option>
            {LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </select>
        </div>
        <div className="nx-field">
          <label htmlFor={f("interest")} className="nx-field-label">Interest in the project</label>
          <select id={f("interest")} className="nx-input" value={interest} onChange={(e) => setInterest(e.target.value as StakeholderInterest | "")}>
            <option value="">Not sure yet</option>
            {LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </select>
        </div>
        <div className="nx-field">
          <label htmlFor={f("contact")} className="nx-field-label">Best way to reach them</label>
          <select id={f("contact")} className="nx-input" value={contact} onChange={(e) => setContact(e.target.value as StakeholderContactMethod | "")}>
            <option value="">Not sure yet</option>
            {CONTACT_WAYS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
      </div>
      <p className="nx-muted nx-outside-advice" aria-live="polite">
        {advice ? `Suggested approach: ${advice.toLowerCase()}.` : "Choose influence and interest to get a suggested approach."}
      </p>
      <div className="nx-field">
        <label htmlFor={f("notes")} className="nx-field-label">Notes <span className="nx-muted">(optional)</span></label>
        <textarea id={f("notes")} className="nx-input" rows={2} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {problem && <p className="nx-error" role="alert">{problem}</p>}
      <div className="nx-confirm-actions">
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || !name.trim()}>{busy ? "Saving..." : person ? "Save changes" : "Add this person"}</button>
        <button type="button" className="nx-btn nx-btn-outline" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
