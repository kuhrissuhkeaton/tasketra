import { useEffect, useState } from "react";
import { api, type TemplatePlanSummary, type UserTemplate, type UserTemplatePreview } from "../../lib/api";
import { PROJECT_TEMPLATES } from "../../lib/projectTemplates";
import { useToast } from "../Toast";

const n = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** "3 phases, 12 tasks and 2 risks": only the kinds that have something. */
export function savedCountsInWords(c: UserTemplatePreview["counts"]): string {
  const parts = [
    [c.phases, "phase"], [c.milestones, "milestone"], [c.tasks, "task"], [c.risks, "risk"], [c.assumptions, "assumption"],
  ].filter(([k]) => (k as number) > 0).map(([k, w]) => n(k as number, w as string));
  if (parts.length <= 1) return parts[0] ?? "nothing";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

const PLAN_KINDS: [keyof Omit<TemplatePlanSummary, "totalToAdd">, string][] = [
  ["phases", "phase"], ["milestones", "milestone"], ["tasks", "task"], ["risks", "risk"],
  ["assumptions", "assumption"], ["stakeholders", "stakeholder role"],
];

/** What adding a template would do, in words. */
export function planInWords(s: TemplatePlanSummary): { adds: string; skips: number } {
  const parts = PLAN_KINDS.filter(([k]) => s[k].add.length > 0).map(([k, w]) => n(s[k].add.length, w));
  const adds = parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  const skips = PLAN_KINDS.reduce((sum, [k]) => sum + s[k].skip.length, 0);
  return { adds, skips };
}

/**
 * Templates for one project, for its managers: keep this project's shape as
 * a template of your own, add a template's pieces to this project, and tidy
 * the templates you've saved.
 */
export function ProjectTemplatesCard({ projectId }: { projectId: string }) {
  const [mine, setMine] = useState<UserTemplate[]>([]);
  useEffect(() => { api.listUserTemplates().then((r) => setMine(r.templates)).catch(() => setMine([])); }, [projectId]);

  return (
    <section id="nx-ps-tpl-card" className="nx-card nx-card-pad nx-ptpl" aria-labelledby="nx-ps-tpl-title">
      <h2 className="nx-settings-title" id="nx-ps-tpl-title">Templates</h2>
      <SaveTemplate projectId={projectId} onSaved={(t) => setMine((m) => [t, ...m])} />
      <AddTemplate projectId={projectId} mine={mine} />
      {mine.length > 0 && <YourTemplates mine={mine} onDeleted={(id) => setMine((m) => m.filter((t) => t.id !== id))} />}
    </section>
  );
}

function SaveTemplate({ projectId, onSaved }: { projectId: string; onSaved: (t: UserTemplate) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<UserTemplatePreview | null>(null);
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setOpen(true);
    setPreview(null);
    setError(null);
    setAbout("");
    try {
      const p = await api.previewUserTemplate(projectId);
      setPreview(p);
      setName(p.suggestedName);
    } catch {
      setError("We couldn't read this project just now. Try again in a moment.");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Give the template a name."); return; }
    setBusy(true);
    setError(null);
    try {
      const r = await api.saveUserTemplate(projectId, name.trim(), about.trim());
      onSaved(r.template);
      setOpen(false);
      toast.show({
        title: "Template saved",
        detail: `${r.template.name} is ready when you start a new project${r.truncated ? ". Very large projects keep the first items of each kind." : "."}`,
      });
    } catch (err) {
      setError(err instanceof Error && err.message ? `We couldn't save it. ${err.message}` : "We couldn't save it. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="nx-ptpl-part">
      <h3 className="nx-ptpl-sub">Save as a template</h3>
      <p className="nx-muted">Keep this project's phases, milestones, tasks, risks and assumptions so you can start the next one from them. Only you can see it. People, owners, notes and statuses aren't copied, and dates become days from the start.</p>
      {!open ? (
        <button type="button" className="nx-btn nx-btn-outline" onClick={start}>Save as a template</button>
      ) : (
        <form onSubmit={save} noValidate className="nx-ptpl-form">
          {preview && (
            <p>{preview.empty
              ? "There's nothing to save yet. Add some phases, tasks, risks or assumptions first."
              : <>This saves <strong>{savedCountsInWords(preview.counts)}</strong>.{preview.truncated && " Very large projects keep the first items of each kind."}</>}
            </p>
          )}
          {!preview && !error && <p className="nx-muted" role="status">Checking what this project has...</p>}
          <label className="nx-field-label" htmlFor="nx-ptpl-name">Template name</label>
          <input id="nx-ptpl-name" className="nx-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <label className="nx-field-label" htmlFor="nx-ptpl-about">What it's for (optional)</label>
          <textarea id="nx-ptpl-about" className="nx-input" rows={3} maxLength={300} value={about} onChange={(e) => setAbout(e.target.value)} />
          {error && <p className="nx-error" role="alert">{error}</p>}
          <div className="nx-confirm-actions">
            <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || !preview || preview.empty}>{busy ? "Saving..." : "Save template"}</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

function AddTemplate({ projectId, mine }: { projectId: string; mine: UserTemplate[] }) {
  const toast = useToast();
  const [picked, setPicked] = useState("");
  const [plan, setPlan] = useState<TemplatePlanSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPlan(null);
    setError(null);
    if (!picked) return;
    let cancelled = false;
    setBusy(true);
    api.applyTemplateToProject(projectId, picked, true)
      .then((r) => { if (!cancelled) setPlan(r.summary); })
      .catch(() => { if (!cancelled) setError("We couldn't check that template just now. Try again in a moment."); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [projectId, picked]);

  async function add() {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.applyTemplateToProject(projectId, picked, false);
      const total = r.summary.totalToAdd;
      setPicked("");
      toast.show({ title: "Template added", detail: `${n(total, "item")} added to this project. Anything you don't need can be deleted.` });
    } catch {
      setError("We couldn't add the template. Nothing was changed. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const words = plan ? planInWords(plan) : null;

  return (
    <div className="nx-ptpl-part">
      <h3 className="nx-ptpl-sub">Add from a template</h3>
      <p className="nx-muted">Adds a template's pieces alongside what's already here. Anything with the same title is skipped, and nothing you have is changed. Dates count from today.</p>
      <label className="nx-field-label" htmlFor="nx-ptpl-pick">Template</label>
      <select id="nx-ptpl-pick" className="nx-input" value={picked} onChange={(e) => setPicked(e.target.value)}>
        <option value="">Choose a template</option>
        {PROJECT_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        {mine.length > 0 && (
          <optgroup label="Your templates">
            {mine.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </optgroup>
        )}
      </select>
      {busy && !plan && picked && <p className="nx-muted" role="status">Checking what it would add...</p>}
      {error && <p className="nx-error" role="alert">{error}</p>}
      {plan && words && (
        <div className="nx-ptpl-plan" aria-live="polite">
          {plan.totalToAdd === 0 ? (
            <p>This project already has everything in that template, so there's nothing to add.</p>
          ) : (
            <>
              <p>This adds <strong>{words.adds}</strong>.{words.skips > 0 && ` ${n(words.skips, "item")} already here will be skipped.`}</p>
              <div className="nx-confirm-actions">
                <button type="button" className="nx-btn nx-btn-primary" disabled={busy} onClick={add}>{busy ? "Adding..." : `Add ${n(plan.totalToAdd, "item")}`}</button>
                <button type="button" className="nx-btn nx-btn-outline" onClick={() => setPicked("")}>Cancel</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function YourTemplates({ mine, onDeleted }: { mine: UserTemplate[]; onDeleted: (id: string) => void }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(t: UserTemplate) {
    setBusy(true);
    setError(null);
    try {
      await api.deleteUserTemplate(t.id);
      onDeleted(t.id);
      setConfirming(null);
      toast.show({ title: "Template deleted", detail: `${t.name} is gone. Projects you made from it stay as they are.` });
    } catch {
      setError("We couldn't delete that template. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="nx-ptpl-part">
      <h3 className="nx-ptpl-sub">Your templates ({mine.length})</h3>
      {error && <p className="nx-error" role="alert">{error}</p>}
      <ul className="nx-ptpl-list">
        {mine.map((t) => (
          <li key={t.id}>
            <div>
              <strong>{t.name}</strong>
              <span className="nx-muted">{t.summary}</span>
            </div>
            {confirming === t.id ? (
              <div className="nx-confirm" role="group" aria-label={`Delete ${t.name}?`}>
                <p>Delete your template “{t.name}”? Projects you already made from it stay as they are.</p>
                <div className="nx-confirm-actions">
                  <button type="button" className="nx-btn nx-btn-danger" disabled={busy} onClick={() => remove(t)}>{busy ? "Deleting..." : "Delete template"}</button>
                  <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <button type="button" className="nx-btn nx-btn-outline" aria-label={`Delete ${t.name}`} onClick={() => setConfirming(t.id)}>Delete</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
