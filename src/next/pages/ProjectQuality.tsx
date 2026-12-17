import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Project, type QualityItem, type QualityRetest } from "../../lib/api";
import { fmtDay } from "../../lib/format";
import { useDocumentTitle } from "../../lib/documentTitle";
import { NEXT_BASE } from "../nav";
import { kindMessage } from "../people";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";

const STATUS = { failed: "Failed", open: "Open", in_progress: "In progress", passed: "Passed" };
const CATEGORY = { standard: "Standard", review: "Review", defect: "Defect" };
const PRIORITY = Object.keys(STATUS);
const EXCEPTION_STATUS = { pending: "Exception pending", approved: "Exception approved", declined: "Exception declined" };
const TONE = { failed: "late", open: "neutral", in_progress: "today", passed: "ok" };

export default function ProjectQuality() {
  const { id = "" } = useParams();
  return <QualityChecks key={id} projectId={id} />;
}

function QualityChecks({ projectId }: { projectId: string }) {
  const [data, setData] = useState<{ project: Project; items: QualityItem[]; retests: QualityRetest[]; canEdit: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [editor, setEditor] = useState<"new" | QualityItem | null>(null);
  const [viewActionId, setViewActionId] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState<{ item: QualityItem; mode: "action" | "retest"; requestId: string } | null>(null);
  const [exceptionForm, setExceptionForm] = useState<{ item: QualityItem; action: "request" | "approve" | "decline"; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const base = `${NEXT_BASE}/projects/${projectId}`;
  const toast = useToast();
  useDocumentTitle(data ? `Quality checks · ${data.project.name}` : "Quality checks");

  useEffect(() => {
    let active = true;
    setFailed(false);
    Promise.all([api.getProject(projectId), api.listQuality(projectId, true)])
      .then(([{ project }, result]) => {
        if (active) setData({ project, items: result.qualityItems, retests: result.retests ?? [], canEdit: result.canEdit === true && !project.closed_at });
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [projectId, retry]);

  if (failed) return <LoadError what="the quality checks" onRetry={() => setRetry((n) => n + 1)} />;
  if (!data) return <Loading label="Loading quality checks" />;

  const { items, project, canEdit, retests } = data;
  const rows = items.filter((item) => (!status || item.status === status) && (!category || item.category === category))
    .sort((a, b) => PRIORITY.indexOf(a.status) - PRIORITY.indexOf(b.status) || b.created_at.localeCompare(a.created_at));
  const draft = editor === "new" ? null : editor;
  const required = items.filter((item) => item.required_for_close);
  const exceptionsCleared = required.filter((item) => item.status !== "passed" && item.exception?.status === "approved").length;
  const blockers = required.filter((item) => item.status !== "passed" && item.exception?.status !== "approved");

  function open(next: "new" | QualityItem | null) {
    setError("");
    setFollowUp(null);
    setExceptionForm(null);
    setEditor(next);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    const values = new FormData(event.currentTarget);
    const field = (key: string) => String(values.get(key) ?? "").trim();
    const title = field("title");
    if (!title) {
      setError("Enter a name for the quality check.");
      return;
    }
    const description = field("description");
    const owner = field("owner");
    const type = field("category") as QualityItem["category"];
    const outcome = field("status") as QualityItem["status"];
    const requireForClose = project.can_manage === true ? values.has("requiredForClose") : undefined;
    const changedRequirement = requireForClose !== undefined && requireForClose !== Boolean(draft?.required_for_close);
    setBusy(true);
    setError("");
    try {
      const result = editor === "new"
        ? await api.createQuality(projectId, title, description, type, owner, outcome, requireForClose)
        : await api.updateQuality(editor.id, { title, description, category: type, owner_name: owner,
          ...(outcome !== editor.status ? { status: outcome } : {}),
          ...(changedRequirement ? { required_for_close: requireForClose } : {}) });
      const saved = result.qualityItem;
      setData((current) => current && { ...current, items: [...current.items.filter((item) => item.id !== saved.id), saved] });
      if (status && status !== saved.status) setStatus("");
      if (category && category !== saved.category) setCategory("");
      open(null);
      toast.show({ title: "Quality check saved" });
    } catch (e) {
      setError(kindMessage(e, "The quality check could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  function openFollowUp(item: QualityItem, mode: "action" | "retest") {
    open(null);
    setFollowUp({ item, mode, requestId: crypto.randomUUID() });
  }

  async function saveFollowUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!followUp || busy) return;
    const { item, mode, requestId } = followUp;
    const values = new FormData(event.currentTarget);
    const field = (name: string) => String(values.get(name) ?? "").trim();
    const notes = field("notes");
    if (!notes) {
      setError(mode === "action" ? "Describe the corrective action." : "Enter the retest findings.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result: { qualityItem: QualityItem; retest?: QualityRetest } = mode === "action"
        ? await api.setQualityCorrectiveAction(item.id, notes, field("owner"))
        : await api.recordQualityRetest(item.id, requestId, field("result") === "passed" ? "passed" : "failed", notes);
      const saved = result.qualityItem;
      const logged = result.retest;
      setData((current) => current && {
        ...current,
        items: current.items.map((row) => row.id === saved.id ? saved : row),
        retests: logged ? [logged, ...current.retests.filter(({ id }) => id !== logged.id)] : current.retests,
      });
      if (status && status !== saved.status) setStatus("");
      open(null);
      setViewActionId(saved.id);
      toast.show({ title: mode === "action" ? "Corrective action saved" : "Retest recorded" });
    } catch (e) {
      setError(kindMessage(e, "The follow-up could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  function openException(item: QualityItem, action: "request" | "approve" | "decline") {
    const id = action === "request" ? crypto.randomUUID() : item.exception?.id;
    if (!id) return;
    open(null);
    setExceptionForm({ item, action, id });
  }

  async function saveException(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!exceptionForm || busy) return;
    const note = String(new FormData(event.currentTarget).get("note") ?? "").trim();
    if (!note) {
      setError("Enter a reason for the request or decision.");
      return;
    }
    const { item, id, action } = exceptionForm;
    setBusy(true);
    setError("");
    try {
      const { exception } = await api.saveQualityException(item.id, id, action, note);
      setData((current) => current && { ...current,
        items: current.items.map((row) => row.id === item.id ? { ...row, exception } : row),
      });
      open(null);
      toast.show({ title: EXCEPTION_STATUS[exception.status] });
    } catch (e) {
      setError(kindMessage(e, "The quality exception could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={base}>{project.name}</Link> / <Link to={`${base}/risks`}>Risks and decisions</Link></p>
          <h1 className="nx-h1">Quality checks</h1>
          <p className="nx-lede">Track standards, reviews, and defects through to a pass or fail.</p>
        </div>
        {canEdit && <button type="button" className="nx-btn nx-btn-lime" disabled={busy} onClick={() => open("new")}>Add quality check</button>}
      </div>
      <ProjectTabs projectId={projectId} />
      <div className="nx-stack">
        {required.length > 0 && (
          <section className="nx-card nx-card-pad" aria-labelledby="nx-quality-gate">
            <h2 className="nx-card-head-title" id="nx-quality-gate">Required for project closure</h2>
            <p>{required.length - blockers.length - exceptionsCleared} of {required.length} required {required.length === 1 ? "check has" : "checks have"} passed.</p>
            {exceptionsCleared > 0 && <p>{exceptionsCleared} cleared by approved exception.</p>}
            {blockers.length > 0 && <p className="nx-muted">Each required check needs a pass or an approved exception before closure.</p>}
            <Link to={`${base}/close`}>View closure checklist</Link>
          </section>
        )}
        {items.length > 0 && (
          <div className="nx-head-tools nx-quality-summary" aria-label="Quality check totals">
            <strong>{items.length} {items.length === 1 ? "check" : "checks"}</strong>
            {PRIORITY.map((key) => <span key={key} className={`nx-pill nx-pill-${TONE[key as QualityItem["status"]]}`}>{items.filter((item) => item.status === key).length} {STATUS[key as QualityItem["status"]].toLowerCase()}</span>)}
          </div>
        )}
        {exceptionForm && (
          <form className="nx-card nx-card-pad nx-quality-editor" key={exceptionForm.action + exceptionForm.id}
            aria-labelledby="nx-quality-exception-form" onSubmit={saveException}>
            <h2 className="nx-card-head-title" id="nx-quality-exception-form">
              {exceptionForm.action === "request" ? "Request exception" : exceptionForm.action === "approve" ? "Approve exception" : "Decline exception"}
            </h2>
            <p>{exceptionForm.item.title}</p>
            {exceptionForm.action !== "request" && <p className="nx-quality-finding">{exceptionForm.item.exception?.reason}</p>}
            <label className="nx-field">
              <span className="nx-field-label">{exceptionForm.action === "request" ? "Reason for exception" : "Decision reason"}</span>
              <textarea className="nx-input" name="note" rows={3} maxLength={4000} required autoFocus disabled={busy} />
            </label>
            {error && <p className="nx-warn" role="alert">{error}</p>}
            <div className="nx-head-tools">
              <button type="submit" className="nx-btn nx-btn-lime" disabled={busy}>{exceptionForm.action === "request" ? "Submit request" : "Save decision"}</button>
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => open(null)}>Cancel</button>
            </div>
          </form>
        )}
        {followUp && (
          <form className="nx-card nx-card-pad nx-quality-editor" key={followUp.requestId} aria-labelledby="nx-quality-follow-up" onSubmit={saveFollowUp}>
            <h2 id="nx-quality-follow-up" className="nx-card-head-title">{followUp.mode === "action" ? "Corrective action" : "Record retest"}</h2>
            <p>{followUp.item.title}</p>
            <fieldset className="nx-edit-grid" disabled={busy}>
              {followUp.mode === "action" ? (
                <>
                  <label className="nx-field nx-quality-description"><span className="nx-field-label">Action to take</span><textarea name="notes" className="nx-input" required autoFocus maxLength={4000} defaultValue={followUp.item.corrective_action ?? ""} rows={3} /></label>
                  <label className="nx-field"><span className="nx-field-label">Action owner</span><input name="owner" className="nx-input" maxLength={200} defaultValue={followUp.item.corrective_owner ?? followUp.item.owner_name ?? ""} /></label>
                </>
              ) : (
                <>
                  <label className="nx-field"><span id="nx-quality-result" className="nx-field-label">Retest result</span><select name="result" className="nx-input" aria-labelledby="nx-quality-result" required autoFocus defaultValue="">
                    <option value="" disabled>Choose a result</option><option value="passed">Passed</option><option value="failed">Failed</option>
                  </select></label>
                  <label className="nx-field nx-quality-description"><span className="nx-field-label">Retest findings</span><textarea name="notes" className="nx-input" required maxLength={4000} rows={3} /></label>
                </>
              )}
            </fieldset>
            {error && <p className="nx-warn" role="alert">{error}</p>}
            <div className="nx-head-tools">
              <button type="submit" className="nx-btn nx-btn-lime" disabled={busy}>{followUp.mode === "action" ? "Save action" : "Save retest"}</button>
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => open(null)}>Cancel</button>
            </div>
          </form>
        )}
        {editor && (
          <form className="nx-card nx-card-pad nx-quality-editor" key={draft?.id ?? "new"} aria-labelledby="nx-quality-editor" onSubmit={save}>
            <h2 className="nx-card-head-title" id="nx-quality-editor">{draft ? "Edit quality check" : "Add quality check"}</h2>
            <fieldset className="nx-edit-grid" disabled={busy}>
              <label className="nx-field"><span className="nx-field-label">Name</span><input name="title" className="nx-input" required autoFocus defaultValue={draft?.title} /></label>
              <label className="nx-field"><span className="nx-field-label" id="nx-quality-category">Category</span><select name="category" className="nx-input" aria-labelledby="nx-quality-category" defaultValue={draft?.category ?? "review"}>
                {Object.entries(CATEGORY).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select></label>
              <label className="nx-field"><span className="nx-field-label" id="nx-quality-status">Status</span><select name="status" className="nx-input" aria-labelledby="nx-quality-status" defaultValue={draft?.status ?? "open"}>
                {Object.entries(STATUS).map(([key, label]) => <option key={key} value={key} disabled={draft?.status === "failed" && Boolean(draft.corrective_action) && key !== "failed"}>{label}</option>)}
              </select></label>
              <label className="nx-field"><span className="nx-field-label">Owner</span><input name="owner" className="nx-input" defaultValue={draft?.owner_name ?? ""} /></label>
              {project.can_manage === true && <label className="nx-field nx-quality-description nx-quality-required">
                <input type="checkbox" name="requiredForClose" defaultChecked={draft?.required_for_close ?? false} />
                <span>Require a pass before project closure</span>
              </label>}
              <label className="nx-field nx-quality-description"><span className="nx-field-label">Check details and findings</span><textarea name="description" className="nx-input" rows={3} defaultValue={draft?.description ?? ""} /></label>
            </fieldset>
            {error && <p className="nx-warn" role="alert">{error}</p>}
            <div className="nx-head-tools">
              <button type="submit" className="nx-btn nx-btn-lime" disabled={busy}>{busy ? "Saving…" : "Save check"}</button>
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => open(null)}>Cancel</button>
            </div>
          </form>
        )}
        {items.length > 0 && (
          <div className="nx-head-tools nx-quality-filters">
            <label className="nx-field"><span className="nx-field-label">Filter by status</span><select className="nx-input" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>{Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
            <label className="nx-field"><span className="nx-field-label">Filter by category</span><select className="nx-input" value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">All categories</option>{Object.entries(CATEGORY).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
          </div>
        )}
        {rows.length ? (
          <ul className="nx-card nx-list" aria-label="Quality register">
            {rows.map((row) => (
              <li className="nx-row nx-quality-row" key={row.id}>
                <div className="nx-row-main">
                  <h2 className="nx-row-title">{row.title}</h2>
                  <p className="nx-row-sub">{CATEGORY[row.category]} · {row.owner_name || "No owner"}</p>
                  {row.required_for_close && <span className="nx-pill nx-pill-neutral">Required to close</span>}
                  {row.exception && (
                    <section className="nx-quality-action-details" aria-label={`Quality exception for ${row.title}`}>
                      <h3>{EXCEPTION_STATUS[row.exception.status]}</h3>
                      <p className="nx-quality-finding">{row.exception.reason}</p>
                      {row.exception.decision_note && <p className="nx-quality-finding">Decision · {row.exception.decision_note}</p>}
                    </section>
                  )}
                  {row.description && <p className="nx-quality-finding">{row.description}</p>}
                  {row.corrective_action && (
                    <section className="nx-quality-action-details" id={`nx-quality-action-${row.id}`}
                      aria-label={`Corrective action for ${row.title}`} hidden={viewActionId !== row.id}>
                      <h3>Corrective action</h3>
                      <p className="nx-quality-finding">{row.corrective_action}</p>
                      {row.corrective_owner && <p className="nx-row-sub">Action owner · {row.corrective_owner}</p>}
                      <RetestHistory entries={retests.filter((entry) => entry.quality_item_id === row.id)} />
                    </section>
                  )}
                </div>
                <span className={`nx-pill nx-pill-${TONE[row.status]}`}>{STATUS[row.status]}</span>
                {(canEdit || row.corrective_action) && <div className="nx-head-tools nx-quality-actions">
                  {row.corrective_action && <button type="button" className="nx-btn nx-btn-outline nx-btn-sm"
                    aria-label={`${viewActionId === row.id ? "Hide" : "View"} action for ${row.title}`}
                    aria-expanded={viewActionId === row.id} aria-controls={`nx-quality-action-${row.id}`}
                    onClick={() => setViewActionId(viewActionId === row.id ? null : row.id)}>
                    {viewActionId === row.id ? "Hide action" : "View action"}
                  </button>}
                  {canEdit && <>
                    {row.status === "failed" && <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={busy}
                      aria-label={`${row.corrective_action ? "Edit" : "Add"} corrective action for ${row.title}`}
                      onClick={() => openFollowUp(row, "action")}>{row.corrective_action ? "Edit action" : "Add corrective action"}</button>}
                    {row.status === "failed" && row.corrective_action && <button type="button" className="nx-btn nx-btn-lime nx-btn-sm" disabled={busy}
                      aria-label={`Record retest for ${row.title}`} onClick={() => openFollowUp(row, "retest")}>Record retest</button>}
                    {row.required_for_close && row.status === "failed" && (!row.exception || row.exception.status === "declined") && (
                      <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={busy}
                        aria-label={`Request exception for ${row.title}`} onClick={() => openException(row, "request")}>Request exception</button>
                    )}
                    {row.exception?.status === "pending" && project.can_manage === true && (
                      <>
                        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={busy}
                          aria-label={`Approve exception for ${row.title}`} onClick={() => openException(row, "approve")}>Approve exception</button>
                        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={busy}
                          aria-label={`Decline exception for ${row.title}`} onClick={() => openException(row, "decline")}>Decline exception</button>
                      </>
                    )}
                    <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={busy} aria-label={`Edit ${row.title}`} onClick={() => open(row)}>Edit</button>
                  </>}
                </div>}
              </li>
            ))}
          </ul>
        ) : (
          <div className="nx-card nx-empty"><p className="nx-empty-title">{items.length ? "No checks match these filters" : "No quality checks yet"}</p></div>
        )}
      </div>
    </>
  );
}


function RetestHistory({ entries }: { entries: QualityRetest[] }) {
  if (!entries.length) return null;
  return (
    <details className="nx-quality-follow-up">
      <summary>Retest history ({entries.length})</summary>
      <ul className="nx-list">
        {entries.map((entry) => (
          <li key={entry.id} className="nx-quality-follow-up">
            <strong>{STATUS[entry.result]}</strong> · {fmtDay(entry.recorded_at)}
            <p className="nx-row-sub">Action tested · {entry.corrective_action}</p>
            <p className="nx-quality-finding">{entry.notes}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
