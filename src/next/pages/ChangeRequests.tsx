import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type ChangeRequest, type ChangeRequestReview, type ProjectDocument } from "../../lib/api";
import { fmtDay } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";

const STATUSES: Record<ChangeRequest["status"], string> = {
  proposed: "Proposed", approved: "Approved", rejected: "Rejected", implemented: "Implemented",
};

const budgetFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function impact(request: ChangeRequest) {
  const days = request.schedule_impact_days;
  const budget = request.budget_impact;
  return [
    days == null ? null : `${days > 0 ? "+" : ""}${days} ${Math.abs(days) === 1 ? "day" : "days"}`,
    budget == null ? null : `${Number(budget) > 0 ? "+" : ""}${budgetFormat.format(Number(budget))}`,
  ].filter(Boolean).join(" · ");
}

export function ChangeRequests({ projectId, canEdit, canReview }: { projectId: string; canEdit: boolean; canReview: boolean }) {
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const [requests, setRequests] = useState<ChangeRequest[] | null>(null);
  const [review, setReview] = useState<ChangeRequestReview | null>(null);
  const [files, setFiles] = useState<ProjectDocument[] | null>(null);
  const [filesLoading, setFilesLoading] = useState(true);
  const [filesFailed, setFilesFailed] = useState(false);
  const [filesRetry, setFilesRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [form, setForm] = useState<"new" | "edit" | null>(null);
  const selected = requests?.find((request) => request.id === params.get("change"));

  useEffect(() => {
    let active = true;
    setFailed(false);
    api.listChangeRequestsForReview(projectId).then(({ changeRequests, review }) => {
      if (active) {
        setRequests(changeRequests);
        setReview(review);
      }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [projectId, retry]);

  useEffect(() => {
    let active = true;
    setFilesFailed(false);
    setFilesLoading(true);
    api.listChangeRequestFiles(projectId).then(({ documents }) => {
      if (active) setFiles(documents);
    }).catch(() => { if (active) setFilesFailed(true); })
      .finally(() => { if (active) setFilesLoading(false); });
    return () => { active = false; };
  }, [projectId, filesRetry]);
  const retryFiles = () => setFilesRetry((count) => count + 1);

  function onSaved(request: ChangeRequest, created: boolean) {
    setRequests((current) => current && (created ? [request, ...current] : current.map((row) => row.id === request.id ? request : row)));
    setForm(null);
    setParams({ change: request.id });
    toast.show({
      title: created ? "Change request submitted" : "Change request saved",
      detail: created ? "It’s listed as Proposed in this project." : undefined,
    });
  }

  if (failed) return <LoadError what="the change requests" onRetry={() => setRetry((count) => count + 1)} />;
  if (!requests) return <Loading label="Loading change requests" />;

  return (
    <div className="nx-change-register">
      <div className="nx-page-head nx-change-head">
        <h2 className="nx-card-head-title">Register</h2>
        {canEdit && !form && <button type="button" className="nx-btn nx-btn-primary" onClick={() => setForm("new")}>New change request</button>}
      </div>
      <div className="nx-split nx-change-layout">
        {requests.length ? (
          <ul className="nx-list nx-change-list" aria-label="Change requests">
            {requests.map((request) => (
              <li className={`nx-row${request.id === selected?.id ? " nx-row-on" : ""}`} key={request.id}>
                <div className="nx-row-main">
                  {form ? <span className="nx-row-title">{request.title}</span> : (
                    <Link className="nx-row-title" aria-current={request.id === selected?.id ? "true" : undefined}
                      to={`${NEXT_BASE}/projects/${projectId}/risks/changes?change=${request.id}`}>{request.title}</Link>
                  )}
                  {impact(request) && <p className="nx-row-sub">{impact(request)}</p>}
                </div>
                <span className="nx-pill nx-pill-neutral">{STATUSES[request.status]}</span>
              </li>
            ))}
          </ul>
        ) : <p className="nx-muted">No change requests yet.</p>}
        {canEdit && (form === "new" || (form === "edit" && selected?.status === "proposed")) ? (
          <ChangeForm key={form === "new" ? "new" : selected?.id} projectId={projectId}
            request={form === "edit" ? selected : undefined} files={files} filesFailed={filesFailed} filesLoading={filesLoading} retryFiles={retryFiles} onCancel={() => setForm(null)} onSaved={onSaved} />
        ) : selected && (
          <section className="nx-card nx-card-pad nx-change-detail" aria-labelledby="nx-change-detail-title">
            <h3 className="nx-card-head-title" id="nx-change-detail-title">{selected.title}</h3>
            <p className="nx-hint">{STATUSES[selected.status]} · Submitted {fmtDay(selected.created_at)}</p>
            {selected.description && <p className="nx-change-copy">{selected.description}</p>}
            {selected.reason && <><h4 className="nx-field-label">Reason</h4><p className="nx-change-copy">{selected.reason}</p></>}
            <dl className="nx-change-facts">
              <div><dt>Schedule impact</dt><dd>{selected.schedule_impact_days == null ? "Unspecified" : `${selected.schedule_impact_days} days`}</dd></div>
              <div><dt>Budget impact</dt><dd>{selected.budget_impact == null ? "Unspecified" : budgetFormat.format(Number(selected.budget_impact))}</dd></div>
              <div><dt>Requested by</dt><dd>{selected.requested_by || "Unassigned"}</dd></div>
              {selected.decided_by && <div><dt>Decided by</dt><dd>{selected.decided_by}</dd></div>}
              {selected.decided_at && <div><dt>Decision date</dt><dd>{fmtDay(selected.decided_at)}</dd></div>}
              {selected.ccb_approvals?.length > 0 && <div><dt>Sign-offs</dt><dd>{selected.ccb_approvals.length}</dd></div>}
            </dl>
            <SupportingFiles projectId={projectId} files={files} failed={filesFailed} onRetry={retryFiles}
              ids={selected.supporting_document_ids ?? []} />
            {canEdit && selected.status === "proposed" &&
              <button type="button" className="nx-btn nx-btn-outline" onClick={() => setForm("edit")}>Edit proposed change</button>}
            {canReview && review?.canDecide && selected.status === "proposed" && (
              <ChangeReview key={selected.id} request={selected} review={review} onRefresh={() => setRetry((count) => count + 1)}
                onReviewed={(updated, notice) => {
                  setRequests((current) => current?.map((row) => row.id === updated.id ? updated : row) ?? null);
                  toast.show({ title: notice });
                }} />
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function SupportingFiles({ projectId, files, ids, failed, onRetry }: {
  projectId: string;
  files: ProjectDocument[] | null;
  ids: string[];
  failed: boolean;
  onRetry: () => void;
}) {
  const documents = files?.filter((file) => ids.includes(file.id)) ?? [];
  return (
    <section className="nx-change-files" aria-labelledby="nx-change-files-title">
      <h4 className="nx-field-label" id="nx-change-files-title">Supporting files</h4>
      {ids.length === 0 ? <p className="nx-hint">No files linked.</p>
        : failed ? <p className="nx-hint">Files could not be loaded. <button className="nx-link-btn" type="button" onClick={onRetry}>Retry files</button></p>
        : !files ? <p className="nx-hint">Loading files…</p>
        : (
          <>
            <ul className="nx-plain-list">
              {documents.map((file) => <li key={file.id}>
                <a href={api.documentDownloadUrl(file.id)} target={file.previewable ? "_blank" : undefined}
                  rel="noopener" download={file.previewable ? undefined : file.filename}>{file.filename}</a>
              </li>)}
            </ul>
            {documents.length < ids.length && <p className="nx-hint">Some linked files are no longer available.</p>}
          </>
        )}
      <Link to={`${NEXT_BASE}/projects/${projectId}#nx-files`}>Open project files</Link>
    </section>
  );
}

type ReviewAction = "approved" | "rejected" | "sign-off";

function ChangeReview({ request, review, onRefresh, onReviewed }: {
  request: ChangeRequest;
  review: ChangeRequestReview;
  onRefresh: () => void;
  onReviewed: (request: ChangeRequest, notice: string) => void;
}) {
  const [action, setAction] = useState<ReviewAction | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const signed = new Set(request.ccb_approvals?.map(({ email }) => email));
  const pending = review.reviewerEmails.filter((email) => !signed.has(email));
  const canApprove = !review.ccbEnabled || (review.reviewerEmails.length > 0 && pending.length === 0);

  async function confirm() {
    if (!action || saving) return;
    setSaving(true);
    setError("");
    try {
      const { changeRequest } = await api.reviewChangeRequest(request.id, request.updated_at, action);
      setAction(null);
      onReviewed(changeRequest, action === "sign-off" ? "Sign-off recorded" : action === "approved" ? "Change approved" : "Change rejected");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The review could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function choose(next: ReviewAction) {
    setError("");
    setAction(next);
  }

  return (
    <section className="nx-change-review" aria-labelledby="nx-change-review-title">
      <h4 className="nx-field-label" id="nx-change-review-title">Review proposal</h4>
      {review.ccbEnabled && (
        <div className="nx-change-review-status">
          <p>Change Control Board sign-offs · {review.reviewerEmails.length - pending.length} of {review.reviewerEmails.length}</p>
          {review.reviewerEmails.length === 0 ? <p className="nx-hint">Assign at least one CCB reviewer before approving.</p>
            : <ul className="nx-plain-list">
              {review.reviewerEmails.map((email) => <li key={email}>{email} · {signed.has(email) ? "Signed off" : "Pending"}</li>)}
            </ul>}
        </div>
      )}
      {action === null ? (
        <div className="nx-confirm-actions">
          {review.canSignOff && review.viewerEmail && !signed.has(review.viewerEmail) &&
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => choose("sign-off")}>Sign off</button>}
          <button type="button" className="nx-btn nx-btn-primary" disabled={!canApprove} onClick={() => choose("approved")}>Approve</button>
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => choose("rejected")}>Reject</button>
        </div>
      ) : (
        <div className="nx-change-review-confirm" role="group" aria-label="Confirm review">
          <p>{action === "sign-off" ? "Record your sign-off for this proposal?" : action === "approved" ? "Approve this proposed change?" : "Reject this proposed change?"}</p>
          <div className="nx-confirm-actions">
            <button type="button" className="nx-btn nx-btn-outline" disabled={saving} onClick={() => { setAction(null); setError(""); }}>Cancel</button>
            <button type="button" className={`nx-btn ${action === "rejected" ? "nx-btn-danger" : "nx-btn-primary"}`}
              disabled={saving} onClick={confirm}>{saving ? "Saving…" : action === "sign-off" ? "Confirm sign-off" : action === "approved" ? "Confirm approval" : "Confirm rejection"}</button>
          </div>
        </div>
      )}
      {error && <p className="nx-error" role="alert">{error} <button type="button" className="nx-link-btn" onClick={() => {
        setAction(null);
        setError("");
        onRefresh();
      }}>Refresh requests</button></p>}
    </section>
  );
}

function ChangeForm({ request, projectId, files, filesFailed, filesLoading, retryFiles, onCancel, onSaved }: {
  request?: ChangeRequest;
  projectId: string;
  files: ProjectDocument[] | null;
  filesFailed: boolean;
  filesLoading: boolean;
  retryFiles: () => void;
  onCancel: () => void;
  onSaved: (request: ChangeRequest, created: boolean) => void;
}) {
  const [title, setTitle] = useState(request?.title ?? "");
  const [description, setDescription] = useState(request?.description ?? "");
  const [reason, setReason] = useState(request?.reason ?? "");
  const [days, setDays] = useState(request?.schedule_impact_days?.toString() ?? "");
  const [budget, setBudget] = useState(request?.budget_impact?.toString() ?? "");
  const [fileIds, setFileIds] = useState(request?.supporting_document_ids ?? []);
  const [filesChanged, setFilesChanged] = useState(false);
  const [requestedBy, setRequestedBy] = useState(request?.requested_by ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    const scheduleImpact = days === "" ? null : Number(days);
    const budgetImpact = budget === "" ? null : Number(budget);
    if (scheduleImpact !== null && (!Number.isInteger(scheduleImpact) || scheduleImpact < -2147483648 || scheduleImpact > 2147483647)) {
      setError("Enter a whole number of days.");
      return;
    }
    if (budgetImpact !== null && !Number.isFinite(budgetImpact)) {
      setError("Enter a valid budget amount.");
      return;
    }
    const documentIds = filesChanged && files ? fileIds.filter((id) => files.some((file) => file.id === id)) : undefined;
    setBusy(true);
    setError("");
    try {
      const result = request ? await api.updateChangeRequest(request.id, {
        title: title.trim(), description: description.trim() || null, reason: reason.trim() || null,
        schedule_impact_days: scheduleImpact, budget_impact: budgetImpact, requested_by: requestedBy.trim() || null,
        onlyIfProposed: true, supportingDocumentIds: documentIds,
      }) : await api.createChangeRequest(projectId, title.trim(), description.trim(), reason.trim(),
        scheduleImpact ?? undefined, budgetImpact ?? undefined, requestedBy.trim(), documentIds);
      onSaved(result.changeRequest, !request);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The change request could not be saved. Try again.");
      setBusy(false);
    }
  }

  return (
    <form className="nx-card nx-card-pad nx-change-detail" onSubmit={save} aria-labelledby="nx-change-form-title">
      <h3 className="nx-card-head-title" id="nx-change-form-title">{request ? "Edit proposed change" : "New change request"}</h3>
      <label className="nx-field"><span className="nx-field-label">Change title</span>
        <input className="nx-input" autoFocus required maxLength={250} value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="nx-field"><span className="nx-field-label">What should change?</span>
        <textarea className="nx-input" rows={3} maxLength={5000} value={description} disabled={busy} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="nx-field"><span className="nx-field-label">Reason</span>
        <textarea className="nx-input" rows={2} maxLength={3000} value={reason} disabled={busy} onChange={(e) => setReason(e.target.value)} />
      </label>
      <label className="nx-field"><span className="nx-field-label">Requested by</span>
        <input className="nx-input" maxLength={200} value={requestedBy} disabled={busy} onChange={(e) => setRequestedBy(e.target.value)} />
      </label>
      <div className="nx-edit-grid">
        <label className="nx-field"><span className="nx-field-label">Schedule impact (days)</span>
          <input className="nx-input" type="number" step={1} value={days} disabled={busy} onChange={(e) => setDays(e.target.value)} />
        </label>
        <label className="nx-field"><span className="nx-field-label">Budget impact (USD)</span>
          <input className="nx-input" type="number" step="0.01" value={budget} disabled={busy} onChange={(e) => setBudget(e.target.value)} />
        </label>
      </div>
      <p className="nx-hint">Use a negative number for savings or days saved.</p>
      <fieldset className="nx-change-file-picker" disabled={busy}>
        <legend className="nx-field-label">Supporting files</legend>
        {filesFailed && <p className="nx-error" role="status">Couldn’t refresh project files. Your proposal and file selections are still here.</p>}
        {files?.length ? (
            <details>
              <summary>{files.filter((file) => fileIds.includes(file.id)).length} selected · Choose project files</summary>
              {files.map((file) => (
                <label className="nx-check-row" key={file.id}>
                  <input type="checkbox" checked={fileIds.includes(file.id)} onChange={(event) => {
                    setFilesChanged(true);
                    setFileIds(event.target.checked ? [...fileIds, file.id] : fileIds.filter((id) => id !== file.id));
                  }} />
                  {file.filename}
                </label>
              ))}
            </details>
          ) : !filesLoading && !filesFailed && <p className="nx-hint">This project has no files to link.</p>}
        <div className="nx-change-file-actions">
          <Link className="nx-btn nx-btn-outline nx-btn-sm" to={`${NEXT_BASE}/projects/${projectId}#nx-files`} target="_blank" rel="noopener">Project files <span className="nx-sr-only">(opens in a new tab)</span></Link>
          <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={retryFiles} disabled={filesLoading}>
            {filesLoading ? "Refreshing…" : "Refresh files"}
          </button>
        </div>
      </fieldset>
      {Boolean(request?.ccb_approvals?.length) && <p className="nx-hint">Saving changes clears the prior sign-offs.</p>}
      {error && <p className="nx-error" role="alert">{error}</p>}
      <div className="nx-confirm-actions">
        <button type="button" className="nx-btn nx-btn-outline" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || !title.trim()}>
          {busy ? "Saving…" : request ? "Save changes" : "Submit proposal"}
        </button>
      </div>
    </form>
  );
}
