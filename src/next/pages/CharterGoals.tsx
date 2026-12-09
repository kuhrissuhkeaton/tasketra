import { useEffect, useState } from "react";
import { api, type Objective } from "../../lib/api";
import { todayKeyInZone } from "../../lib/format";
import { GOAL_STATUSES, goalLate, goalStatus, goalSub, keyResultWords, orderGoals } from "../goals";
import { kindMessage } from "../people";
import { useToast } from "../Toast";

/**
 * Goals, under the charter: what the project is working toward, each with a
 * date, an owner and how it is going. Only project managers change them,
 * as on the server.
 */
export function CharterGoals({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const toast = useToast();
  const [goals, setGoals] = useState<Objective[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // a goal's id, or "new"
  const today = todayKeyInZone();

  async function load() {
    setFailed(false);
    try { setGoals((await api.listObjectives(projectId)).objectives); } catch { setFailed(true); }
  }
  useEffect(() => { setGoals(null); setEditing(null); load(); }, [projectId]);

  async function remove(g: Objective) {
    const before = goals ?? [];
    setGoals(before.filter((x) => x.id !== g.id));
    try {
      await api.deleteObjective(g.id);
      toast.show({
        title: `Removed "${g.title}"`,
        undo: async () => {
          setGoals((x) => (x?.some((y) => y.id === g.id) ? x : [...(x ?? []), g]));
          try { await api.restoreObjective(g.id); } catch { await load(); }
        },
      });
    } catch {
      setGoals(before);
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  function saved(g: Objective, added: boolean) {
    setEditing(null);
    setGoals((x) => {
      const list = x ?? [];
      const old = list.find((y) => y.id === g.id);
      const merged = { ...old, ...g, key_results: old?.key_results ?? g.key_results ?? [] };
      return old ? list.map((y) => (y.id === g.id ? merged : y)) : [...list, merged];
    });
    toast.show({ title: added ? `Added "${g.title}"` : `Saved "${g.title}"` });
  }

  const list = orderGoals(goals ?? []);
  return (
    <section className="nx-card nx-goals nx-no-print" aria-labelledby="nx-goals-title">
      <div className="nx-plan-head">
        <div>
          <h2 className="nx-card-title" id="nx-goals-title">Goals{list.length ? ` (${list.length})` : ""}</h2>
          <p className="nx-muted nx-plan-lede">What this project is working toward, each with a date, one owner and how it is going.</p>
        </div>
        {canEdit && goals && editing !== "new" && (
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => setEditing("new")}>Add a goal</button>
        )}
      </div>

      {editing === "new" && <GoalForm projectId={projectId} onSaved={(g) => saved(g, true)} onCancel={() => setEditing(null)} />}

      {failed ? (
        <div className="nx-card-pad">
          <p className="nx-muted nx-people-note">We could not load the goals.</p>
          <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={load}>Try again</button>
        </div>
      ) : !goals ? (
        <p className="nx-muted nx-card-pad">Loading goals...</p>
      ) : list.length === 0 && editing !== "new" ? (
        <p className="nx-muted nx-card-pad">
          {canEdit ? "No goals yet. A goal is a result you can check, like \"Families get an answer within 7 days by June.\"" : "No goals yet."}
        </p>
      ) : (
        <ul className="nx-list">
          {list.map((g) => {
            if (editing === g.id) {
              return <li key={g.id} className="nx-row nx-plan-row"><GoalForm projectId={projectId} goal={g} onSaved={(x) => saved(x, false)} onCancel={() => setEditing(null)} /></li>;
            }
            const s = goalStatus(g.status);
            const late = goalLate(g, today);
            return (
              <li key={g.id} className="nx-row nx-plan-row">
                <div className="nx-row-main">
                  <div className="nx-row-title">{g.title}</div>
                  <div className="nx-row-sub nx-wrap">
                    <span className={`nx-pill nx-pill-${s.tone}`}>{s.label}</span> {goalSub(g)}
                  </div>
                  {late && <div className="nx-row-sub nx-wrap nx-warn">Its date has passed. Mark it achieved, or set a new date.</div>}
                  {g.description && <div className="nx-row-sub nx-wrap nx-plan-desc">{g.description}</div>}
                  {g.key_results.length > 0 && (
                    <ul className="nx-goal-measures" aria-label={`Measures for ${g.title}`}>
                      {g.key_results.map((kr) => <li key={kr.id}>{keyResultWords(kr)}</li>)}
                    </ul>
                  )}
                </div>
                {canEdit && (
                  <div className="nx-person-controls">
                    <button type="button" className="nx-more" onClick={() => setEditing(g.id)} aria-label={`Edit ${g.title}`}>Edit</button>
                    <button type="button" className="nx-more" onClick={() => remove(g)} aria-label={`Remove ${g.title}`}>Remove</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function GoalForm({ projectId, goal, onSaved, onCancel }: {
  projectId: string; goal?: Objective; onSaved: (g: Objective) => void; onCancel: () => void;
}) {
  const key = goal?.id ?? "new";
  const [title, setTitle] = useState(goal?.title ?? "");
  const [status, setStatus] = useState<Objective["status"]>(goal?.status ?? "on_track");
  const [owner, setOwner] = useState(goal?.owner_name ?? "");
  const [date, setDate] = useState((goal?.target_date ?? "").slice(0, 10));
  const [description, setDescription] = useState(goal?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const f = (field: string) => `nx-goal-${field}-${key}`;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const clean = title.trim();
    if (!clean || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const { objective } = goal
        ? await api.updateObjective(goal.id, { title: clean, status, owner_name: owner.trim() || null, target_date: date || null, description: description.trim() || null })
        : await api.createObjective(projectId, clean, { status, ownerName: owner.trim() || undefined, targetDate: date || undefined, description: description.trim() || undefined });
      onSaved(objective);
    } catch (err) {
      setProblem(kindMessage(err, "That didn't save. Try again in a moment."));
      setBusy(false);
    }
  }

  return (
    <form className="nx-plan-form" onSubmit={save} aria-label={goal ? `Edit ${goal.title}` : "Add a goal"}>
      <div className="nx-field">
        <label htmlFor={f("title")} className="nx-field-label">Goal</label>
        <input id={f("title")} className="nx-input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required maxLength={300}
          placeholder="A result you can check" />
      </div>
      <div className="nx-plan-grid">
        <div className="nx-field">
          <label htmlFor={f("status")} className="nx-field-label">How it is going</label>
          <select id={f("status")} className="nx-input" value={status} onChange={(e) => setStatus(e.target.value as Objective["status"])}>
            {GOAL_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>
        <div className="nx-field">
          <label htmlFor={f("owner")} className="nx-field-label">Owner <span className="nx-muted">(optional)</span></label>
          <input id={f("owner")} className="nx-input" value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={200} placeholder="One person" />
        </div>
        <div className="nx-field">
          <label htmlFor={f("date")} className="nx-field-label">By when <span className="nx-muted">(optional)</span></label>
          <input id={f("date")} type="date" className="nx-input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      <div className="nx-field">
        <label htmlFor={f("desc")} className="nx-field-label">Details <span className="nx-muted">(optional)</span></label>
        <textarea id={f("desc")} className="nx-input" rows={2} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)}
          placeholder="How you will know it is done" />
      </div>
      {problem && <p className="nx-error" role="alert">{problem}</p>}
      <div className="nx-confirm-actions">
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || !title.trim()}>{busy ? "Saving..." : goal ? "Save changes" : "Add this goal"}</button>
        <button type="button" className="nx-btn nx-btn-outline" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
