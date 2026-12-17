import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type CharterApproval, type Project, type QualityItem } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { projectHref } from "../project";
import { budgetSummary } from "../budget";
import { CLOSURE_ITEMS, closureDone, closureFact, closureNeedsLook, type ClosureFacts, type ClosureKey } from "../closure";

const soft = <T,>(get: () => Promise<T>, fallback: T) => Promise.resolve().then(get).catch(() => fallback);

/** The facts beside each checklist item. Any that can't be read show nothing, never a wrong number. */
async function loadFacts(projectId: string): Promise<ClosureFacts> {
  const [lessons, risks, issues, budget, approval, files] = await Promise.all([
    soft(() => api.listLessons(projectId).then((r) => r.lessons.length), null),
    soft(() => api.listRisks(projectId).then((r) => r.risks.filter((x) => x.status !== "resolved").length), null),
    soft(() => api.listIssues(projectId).then((r) => r.issues.filter((x) => x.status !== "resolved").length), null),
    soft(() => api.getBudget(projectId).then((b) => { const s = budgetSummary(b); return { total: s.total, spent: s.spent }; }), null),
    soft<CharterApproval | null | undefined>(() => api.getCharterApproval(projectId).then((r) => r.approval), undefined),
    soft(() => api.listDocuments(projectId).then((r) => r.documents.length), null),
  ]);
  return { lessons, openRisks: risks, openIssues: issues, budget, approval, files };
}

/**
 * Close the project: a short checklist with the project's own facts beside
 * each item, a charter check, notes, and one button. Closing never locks
 * anything and can be undone with Reopen.
 */
export default function Close() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [project, setProject] = useState<Project | null>(null);
  const [quality, setQuality] = useState<QualityItem[] | null>(null);
  const [facts, setFacts] = useState<ClosureFacts | null>(null);
  const [checklist, setChecklist] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState("");
  const [savedNotes, setSavedNotes] = useState("");
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  useDocumentTitle(project ? `Close · ${project.name}` : "Close the project");

  async function load() {
    setFailed(false);
    try {
      const [{ project: p }, f, checks] = await Promise.all([
        api.getProject(id),
        loadFacts(id),
        soft(() => api.listQuality(id).then(({ qualityItems }) => qualityItems.filter((item) => item.required_for_close)), null),
      ]);
      setQuality(checks);
      setProject(p);
      setFacts(f);
      setChecklist(p.closure_checklist ?? {});
      setNotes(p.closure_notes ?? "");
      setSavedNotes(p.closure_notes ?? "");
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setProject(null); setFacts(null); load(); }, [id]);

  if (failed) return <LoadError what="this project" onRetry={load} />;
  if (!project || !facts) return <Loading label="Loading the project" />;

  const closed = !!project.closed_at;
  const canEdit = project.can_manage === true && user?.plan !== "paused";
  const done = closureDone(checklist);
  const blockers = quality?.filter((item) => item.status !== "passed" && item.exception?.status !== "approved") ?? [];
  const acceptedExceptions = quality?.filter((item) => item.status !== "passed" && item.exception?.status === "approved") ?? [];

  async function toggle(key: ClosureKey) {
    const before = checklist;
    const next = { ...checklist, [key]: !checklist[key] };
    setChecklist(next);
    setError(null);
    try {
      await api.updateProject(id, { closureChecklist: next });
    } catch {
      setChecklist(before);
      setError("We couldn't save that tick. Nothing changed. Try again in a moment.");
    }
  }

  async function saveNotes() {
    if (notes === savedNotes) return;
    setError(null);
    try {
      await api.updateProject(id, { closureNotes: notes });
      setSavedNotes(notes);
      toast.show({ title: "Closure notes saved" });
    } catch {
      setError("We couldn't save your notes. They're still here, so try again in a moment.");
    }
  }

  async function setClosed(close: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api.setProjectClosed(id, close);
      setConfirming(false);
      await load();
      toast.show(close
        ? { title: "Project closed", detail: "Everything stays as it was. You can reopen it any time.", undo: async () => { await api.setProjectClosed(id, false); await load(); } }
        : { title: "Project reopened" });
    } catch (e) {
      if (close && e instanceof Error && "status" in e && e.status === 409) {
        const checks = await soft(() => api.listQuality(id).then(({ qualityItems }) => qualityItems.filter((item) => item.required_for_close)), null);
        setQuality(checks);
        setConfirming(false);
        setError(e.message);
        return;
      }
      setError(close ? "We couldn't close the project. Nothing changed. Try again in a moment." : "We couldn't reopen the project. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const charter = project.charter;
  const success = charter?.success?.trim() || charter?.objectives?.trim() || "";

  return (
    <>
      <div className="nx-page-head">
        <div style={{ minWidth: 0 }}>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects/${id}`}>{project.name}</Link></p>
          <div className="nx-title-row">
            <h1 className="nx-h1">{closed ? "Closure record" : "Close the project"}</h1>
            {closed && <span className="nx-pill nx-pill-ok">Closed</span>}
          </div>
          <p className="nx-lede">
            {closed
              ? `Closed on ${fmtDay(project.closed_at!.slice(0, 10))}. Everything in the project stays as it was. Closing is a record, not a lock.`
              : "Check what’s left, write down what you learned, and review the required quality checks before closing."}
          </p>
        </div>
        {closed && <button type="button" className="nx-btn nx-btn-outline nx-no-print" onClick={() => window.print()}>Print or save as PDF</button>}
      </div>
      <ProjectTabs projectId={id} />
      <p className="nx-print-only nx-report-print-title">{project.name}: closure record</p>

      {error && <p className="nx-error" role="alert">{error}</p>}

      <div className="nx-close">
        <section className="nx-card" aria-labelledby="nx-close-list">
          <div className="nx-card-head">
            <h2 className="nx-card-head-title" id="nx-close-list">Closure checklist</h2>
            <span className="nx-muted">{done} of {CLOSURE_ITEMS.length} done</span>
          </div>
          <ul className="nx-list">
            {CLOSURE_ITEMS.map((item) => {
              const fact = closureFact(item.key, facts);
              const look = !closed && closureNeedsLook(item.key, facts);
              const ticked = !!checklist[item.key];
              const factId = `nx-close-fact-${item.key}`;
              return (
                <li key={item.key} className="nx-row nx-close-row">
                  {closed || !canEdit ? (
                    <span className="nx-close-state">{ticked ? "Done" : "Not done"}</span>
                  ) : (
                    <input type="checkbox" className="nx-close-box" id={`nx-close-${item.key}`} checked={ticked} onChange={() => toggle(item.key)} aria-describedby={fact ? factId : undefined} />
                  )}
                  <div className="nx-row-main">
                    {closed || !canEdit
                      ? <span className="nx-row-title">{item.label}</span>
                      : <label className="nx-row-title" htmlFor={`nx-close-${item.key}`}>{item.label}</label>}
                    {fact && (
                      <div className={`nx-row-sub${look ? " nx-warn" : ""}`} id={factId}>
                        {fact}{" "}
                        {!closed && item.area !== "lessons" && <Link className="nx-no-print" to={projectHref(id, item.area)}>{item.area === "risks" ? "Review risks and issues" : item.area === "budget" ? "Review budget" : "Open"}</Link>}
                      </div>
                    )}
                    {item.key === "finalLessons" && !closed && canEdit && <AddLesson projectId={id} onAdded={() => setFacts({ ...facts, lessons: (facts.lessons ?? 0) + 1 })} />}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="nx-stack">
          {!!quality?.length && (
            <section className="nx-card nx-card-pad" aria-labelledby="nx-close-quality">
              <h2 className="nx-settings-title" id="nx-close-quality">Required quality checks</h2>
              {blockers.length > 0 ? (
                <>
                  <p>{blockers.length} required {blockers.length === 1 ? "check still needs" : "checks still need"} a pass or an approved exception.</p>
                  <ul className="nx-close-quality-list">{blockers.map((check) => <li key={check.id}>{check.title}</li>)}</ul>
                </>
              ) : <p>{acceptedExceptions.length ? "All required checks are cleared for closure." : "All required quality checks have passed."}</p>}
              {acceptedExceptions.length > 0 && <ul className="nx-close-quality-list">
                {acceptedExceptions.map((check) => <li key={check.id}>{check.title} · Approved exception</li>)}
              </ul>}
              <Link to={projectHref(id, "quality")}>Review quality checks</Link>
            </section>
          )}
          {charter?.purpose?.trim() && (
            <section className="nx-card nx-card-pad" aria-labelledby="nx-close-charter">
              <h2 className="nx-settings-title" id="nx-close-charter">Charter check</h2>
              <p className="nx-muted">Compare what you set out to do with what the project delivered.</p>
              <p className="nx-close-label">Purpose</p>
              <p className="nx-close-text">{charter.purpose}</p>
              {success && (
                <>
                  <p className="nx-close-label">{charter?.success?.trim() ? "Success measures" : "Objectives"}</p>
                  <p className="nx-close-text">{success}</p>
                </>
              )}
            </section>
          )}

          <section className="nx-card nx-card-pad" aria-labelledby="nx-close-notes">
            <h2 className="nx-settings-title" id="nx-close-notes">Closure notes</h2>
            {closed || !canEdit ? (
              notes.trim() ? <p className="nx-close-text">{notes}</p> : <p className="nx-muted">No closure notes were written.</p>
            ) : (
              <>
                <label className="nx-field-label" htmlFor="nx-close-notes-box">How the project wrapped up</label>
                <textarea id="nx-close-notes-box" className="nx-input nx-close-notes" rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} placeholder="What was delivered, what was handed over, and anything worth remembering" />
                <p className="nx-fine">Saved when you click away.</p>
              </>
            )}
          </section>

          {canEdit && (
            <section className="nx-card nx-card-pad nx-no-print" aria-labelledby="nx-close-act">
              <h2 className="nx-settings-title" id="nx-close-act">{closed ? "Reopen" : "Ready to close?"}</h2>
              {closed ? (
                <>
                  <p className="nx-muted">Reopening puts the project back on your list. The closure record stays.</p>
                  <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => setClosed(false)}>{busy ? "Reopening..." : "Reopen project"}</button>
                </>
              ) : blockers.length > 0 ? (
                <p className="nx-muted">Resolve the required quality checks above to close the project.</p>
              ) : confirming ? (
                <div className="nx-confirm nx-close-confirm" role="group" aria-label="Close this project?">
                  <p>Close {project.name}? It moves to Closed on your Projects list. Nothing is deleted or locked, and you can reopen it any time.</p>
                  <div className="nx-confirm-actions">
                    <button type="button" className="nx-btn nx-btn-primary" disabled={busy} onClick={() => setClosed(true)}>{busy ? "Closing..." : "Close project"}</button>
                    <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(false)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="nx-muted">{done === CLOSURE_ITEMS.length ? "Every item is done." : `${done} of ${CLOSURE_ITEMS.length} items are done. You can still close.`}</p>
                  <button type="button" className="nx-btn nx-btn-primary" onClick={() => setConfirming(true)}>Close project</button>
                </>
              )}
            </section>
          )}
          {!canEdit && !closed && <p className="nx-muted">The project's managers can close it.</p>}
        </div>
      </div>
    </>
  );
}

/** Write a lesson down without leaving the page. */
function AddLesson({ projectId, onAdded }: { projectId: string; onAdded: () => void }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const summary = text.trim();
    if (!summary) return;
    setBusy(true);
    setErr(null);
    try {
      await api.createLesson(projectId, summary);
      setText("");
      onAdded();
      toast.show({ title: "Lesson saved", detail: summary });
    } catch {
      setErr("We couldn't save that lesson. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="nx-close-lesson nx-no-print" onSubmit={add}>
      <label className="nx-field-label" htmlFor="nx-close-lesson">Add a lesson</label>
      <div className="nx-close-lesson-row">
        <input id="nx-close-lesson" className="nx-input" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="For example: book the steering committee dates at kickoff" />
        <button type="submit" className="nx-btn nx-btn-outline" disabled={busy || !text.trim()}>{busy ? "Saving..." : "Save lesson"}</button>
      </div>
      {err && <p className="nx-error" role="alert">{err}</p>}
    </form>
  );
}
