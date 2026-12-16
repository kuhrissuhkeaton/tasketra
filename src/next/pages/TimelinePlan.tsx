import { useState } from "react";
import { api, type Project, type RoadmapItem, type RoadmapItemType } from "../../lib/api";
import { useToast } from "../Toast";
import { kindMessage } from "../people";
import { ITEM_STATUSES, ITEM_TYPES, datesProblem, datesToSend, itemSub, planSections, pointDate, typeLabel } from "../plan";

/**
 * The plan's big steps, under the timeline: phases, milestones and other
 * dates, and the link that shares them. These are the project's roadmap
 * items; the Roadmap tab's lanes are shown, not edited, here.
 */
export function TimelinePlan({ project, items, canEdit, onChanged, preview = false }: {
  project: Project;
  items: RoadmapItem[];
  canEdit: boolean;
  preview?: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null); // an item's id, or "new:<type>"
  const [confirming, setConfirming] = useState<string | null>(null);
  const { phases, dates, notes } = planSections(items);

  async function remove(i: RoadmapItem) {
    setConfirming(null);
    try {
      await api.deleteRoadmapItem(i.id);
      await onChanged();
      toast.show({
        title: `${i.title} was removed`,
        detail: "It is in the Trash if you need it back.",
        undo: async () => { try { await api.restoreRoadmapItem(i.id); } finally { await onChanged(); } },
      });
    } catch (e) {
      toast.show({ title: "Nothing was changed", detail: kindMessage(e, "Try again in a moment.") });
    }
  }

  function startAdd(type: RoadmapItemType) { setEditing(`new:${type}`); setConfirming(null); }
  const adding = editing?.startsWith("new:") ? (editing.slice(4) as RoadmapItemType) : null;

  function row(i: RoadmapItem) {
    if (editing === i.id) {
      return (
        <li key={i.id} className="nx-row nx-plan-row">
          <PlanForm
            projectId={project.id}
            item={i}
            lockKind={preview}
            onSaved={async (title) => { setEditing(null); await onChanged(); toast.show({ title: `${title} was saved` }); }}
            onCancel={() => setEditing(null)}
          />
        </li>
      );
    }
    return (
      <li key={i.id} className="nx-row nx-plan-row">
        <span className={`nx-plan-mark nx-plan-mark-${i.type}`} aria-hidden="true" />
        <div className="nx-row-main">
          <div className="nx-row-title">
            {i.title}
            {i.type !== "phase" && i.type !== "milestone" && <span className="nx-muted"> ({typeLabel(i.type).toLowerCase()})</span>}
          </div>
          <div className="nx-row-sub nx-wrap">{itemSub(i)}</div>
          {i.description && <div className="nx-row-sub nx-plan-desc">{i.description}</div>}
        </div>
        {canEdit && (
          <div className="nx-person-controls">
            <button type="button" className="nx-more" onClick={() => { setEditing(i.id); setConfirming(null); }} aria-label={`Edit ${i.title}`}>Edit</button>
            {!preview && <button type="button" className="nx-more" onClick={() => setConfirming(i.id)} aria-label={`Remove ${i.title}`}>Remove</button>}
          </div>
        )}
        {confirming === i.id && (
          <div className="nx-confirm" role="group" aria-label={`Remove ${i.title}?`}>
            <p>
              Remove {i.title}?{" "}
              {i.type === "phase" && Number(i.task_total ?? 0) > 0
                ? "Its tasks stay in the plan and show as not in a phase."
                : "You can bring it back from the Trash."}
            </p>
            <div className="nx-confirm-actions">
              <button type="button" className="nx-btn nx-btn-danger" onClick={() => remove(i)}>Remove {i.title}</button>
              <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(null)}>Cancel</button>
            </div>
          </div>
        )}
      </li>
    );
  }

  return (
    <>
      <section className="nx-card nx-plan" aria-labelledby="nx-plan-title">
        <div className="nx-plan-head">
          <div>
            <h2 className="nx-card-title" id="nx-plan-title">Phases and milestones</h2>
            <p className="nx-muted nx-plan-lede">The big steps of the plan and the days that matter. They show on the timeline with your tasks.</p>
          </div>
          {canEdit && !adding && (
            <div className="nx-confirm-actions">
              <button type="button" className="nx-btn nx-btn-outline" onClick={() => startAdd("phase")}>Add a phase</button>
              <button type="button" className="nx-btn nx-btn-outline" onClick={() => startAdd("milestone")}>Add a milestone</button>
            </div>
          )}
        </div>

        {adding && (
          <PlanForm
            projectId={project.id}
            newType={adding}
            onSaved={async (title) => { setEditing(null); await onChanged(); toast.show({ title: `${title} was added` }); }}
            onCancel={() => setEditing(null)}
          />
        )}

        {items.length === 0 && !adding && (
          <p className="nx-muted nx-card-pad">
            {canEdit
              ? "No phases or milestones yet. Add phases for the big stretches of work, and milestones for the days that matter, like a sign-off."
              : "No phases or milestones yet."}
          </p>
        )}

        {phases.length > 0 && (
          <>
            <h3 className="nx-eyebrow nx-plan-sub">Phases <span className="nx-count">{phases.length}</span></h3>
            <ul className="nx-list">{phases.map(row)}</ul>
          </>
        )}
        {dates.length > 0 && (
          <>
            <h3 className="nx-eyebrow nx-plan-sub">Milestones and dates <span className="nx-count">{dates.length}</span></h3>
            <ul className="nx-list">{dates.map(row)}</ul>
          </>
        )}
        {notes.length > 0 && (
          <>
            <h3 className="nx-eyebrow nx-plan-sub">Notes <span className="nx-count">{notes.length}</span></h3>
            <ul className="nx-list">{notes.map(row)}</ul>
          </>
        )}
      </section>

      {!preview && (canEdit || project.roadmap_share_enabled) && <ShareCard project={project} canEdit={canEdit} onChanged={onChanged} />}
    </>
  );
}

function PlanForm({ projectId, item, newType, onSaved, onCancel, lockKind = false }: {
  projectId: string;
  item?: RoadmapItem;
  newType?: RoadmapItemType;
  lockKind?: boolean;
  onSaved: (title: string) => void;
  onCancel: () => void;
}) {
  const key = item?.id ?? "new";
  const [type, setType] = useState<RoadmapItemType>(item?.type ?? newType ?? "milestone");
  const [title, setTitle] = useState(item?.title ?? "");
  const [start, setStart] = useState(item ? ((item.type === "phase" ? item.start_date : pointDate(item)) ?? "").slice(0, 10) : "");
  const [end, setEnd] = useState(item?.type === "phase" ? (item.end_date ?? "").slice(0, 10) : "");
  const [status, setStatus] = useState<RoadmapItem["status"]>(item?.status ?? "not_started");
  const [description, setDescription] = useState(item?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const f = (field: string) => `nx-plan-${field}-${key}`;
  const phase = type === "phase";
  const help = ITEM_TYPES.find((t) => t.key === type)?.help;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const clean = title.trim();
    if (!clean || busy) return;
    const bad = datesProblem(type, start, end);
    if (bad) { setProblem(bad); return; }
    setBusy(true);
    setProblem(null);
    const dates = datesToSend(type, start, end);
    try {
      if (item) {
        await api.updateRoadmapItem(item.id, { type, title: clean, status, description: description.trim(), ...dates });
      } else {
        await api.createRoadmapItem(projectId, {
          type, title: clean, status,
          description: description.trim() || undefined,
          startDate: dates.startDate ?? undefined,
          endDate: dates.endDate ?? undefined,
        });
      }
      onSaved(clean);
    } catch (err) {
      setProblem(kindMessage(err, "That didn't save. Try again in a moment."));
      setBusy(false);
    }
  }

  return (
    <form className="nx-plan-form" onSubmit={save} aria-label={item ? `Edit ${item.title}` : `Add a ${typeLabel(type).toLowerCase()}`}>
      <div className="nx-plan-grid">
        <div className="nx-field">
          <label htmlFor={f("title")} className="nx-field-label">Name</label>
          <input id={f("title")} className="nx-input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required maxLength={200} />
        </div>
        <div className="nx-field">
          <label htmlFor={f("type")} className="nx-field-label">Kind</label>
          <select id={f("type")} className="nx-input" value={type} disabled={lockKind} onChange={(e) => { setType(e.target.value as RoadmapItemType); setProblem(null); }} aria-describedby={f("type-help")}>
            {ITEM_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
          <p id={f("type-help")} className="nx-muted nx-people-note">{help}</p>
        </div>
        <div className="nx-field">
          <label htmlFor={f("start")} className="nx-field-label">{phase ? "Starts" : "Date"} <span className="nx-muted">(optional)</span></label>
          <input id={f("start")} type="date" className="nx-input" value={start} onChange={(e) => { setStart(e.target.value); setProblem(null); }} />
        </div>
        {phase && (
          <div className="nx-field">
            <label htmlFor={f("end")} className="nx-field-label">Ends <span className="nx-muted">(optional)</span></label>
            <input id={f("end")} type="date" className="nx-input" min={start || undefined} value={end} onChange={(e) => { setEnd(e.target.value); setProblem(null); }} />
          </div>
        )}
        {type !== "note" && (
          <div className="nx-field">
            <label htmlFor={f("status")} className="nx-field-label">Status</label>
            <select id={f("status")} className="nx-input" value={status} onChange={(e) => setStatus(e.target.value as RoadmapItem["status"])}>
              {ITEM_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
        )}
      </div>
      <div className="nx-field">
        <label htmlFor={f("desc")} className="nx-field-label">Details <span className="nx-muted">(optional)</span></label>
        <textarea id={f("desc")} className="nx-input" rows={2} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      {problem && <p className="nx-error" role="alert">{problem}</p>}
      <div className="nx-confirm-actions">
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || !title.trim()}>{busy ? "Saving..." : item ? "Save changes" : `Add this ${typeLabel(type).toLowerCase()}`}</button>
        <button type="button" className="nx-btn nx-btn-outline" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function ShareCard({ project, canEdit, onChanged }: { project: Project; canEdit: boolean; onChanged: () => Promise<void> | void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = project.roadmap_share_enabled === true && !!project.roadmap_share_token;
  const url = on ? `${window.location.origin}/r/${project.roadmap_share_token}` : "";

  async function setSharing(enabled: boolean) {
    setBusy(true);
    try {
      await api.setProjectRoadmapShareEnabled(project.id, enabled);
      await onChanged();
      toast.show({ title: enabled ? "The plan link is on" : "The plan link is off", detail: enabled ? "Copy it below to send it." : "Anyone who had it can no longer open it." });
    } catch (e) {
      toast.show({ title: "Nothing was changed", detail: kindMessage(e, "Try again in a moment.") });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.show({ title: "Link copied" });
    } catch {
      toast.show({ title: "Couldn't copy", detail: "Select the link and copy it yourself." });
    }
  }

  return (
    <section className="nx-card nx-card-pad nx-plan-share" aria-labelledby="nx-plan-share-title">
      <h2 className="nx-eyebrow" id="nx-plan-share-title">Share the plan</h2>
      <p className="nx-muted nx-people-note">
        A read-only page with the phases and milestones, and how far along each phase is. No tasks, people or costs. No sign-in needed.
      </p>
      {on ? (
        <>
          <label htmlFor="nx-plan-share-url" className="nx-field-label">Link to the plan</label>
          <input id="nx-plan-share-url" className="nx-input" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          <div className="nx-confirm-actions nx-plan-share-actions">
            <button type="button" className="nx-btn nx-btn-primary" onClick={copy}>Copy link</button>
            {canEdit && <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => setSharing(false)}>Turn the link off</button>}
          </div>
        </>
      ) : (
        canEdit && <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => setSharing(true)}>Turn on a link</button>
      )}
    </section>
  );
}
