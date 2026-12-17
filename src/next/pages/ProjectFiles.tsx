import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, type ProjectDocument, type ProjectDocumentVersion } from "../../lib/api";
import { fmtDay } from "../../lib/format";
import { EMPTY_FILE_FILTERS, FILE_ACCEPT, FILE_KIND_OPTIONS, fileProblem, fileSub, filterProjectFiles } from "../files";
import { kindMessage } from "../people";
import { NEXT_BASE } from "../nav";
import { projectHref } from "../project";
import { useToast } from "../Toast";

/**
 * Files on the project Overview: the signed charter, contracts, specs.
 * A card, not a tab, because few projects keep files here (Dec 2026 usage).
 * Only those who can change the plan add or remove files, as on the server.
 */
export function ProjectFiles({ projectId, charterFileId, canEdit }: { projectId: string; charterFileId: string | null; canEdit: boolean }) {
  const toast = useToast();
  const [files, setFiles] = useState<ProjectDocument[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [openUsage, setOpenUsage] = useState<string | null>(null);
  const [filters, setFilters] = useState(EMPTY_FILE_FILTERS);
  const filtering = Boolean(filters.search.trim() || filters.type || filters.added);
  const visibleFiles = files && (filtering ? filterProjectFiles(files, filters) : files);

  async function load() {
    setFailed(false);
    try { setFiles((await api.listProjectFileRegister(projectId)).documents); } catch { setFailed(true); }
  }
  useEffect(() => { setFiles(null); load(); }, [projectId]);

  async function add(list: FileList | null) {
    const picked = [...(list ?? [])];
    if (input.current) input.current.value = "";
    if (picked.length === 0) return;
    setError(null);
    const problems = picked.map(fileProblem).filter(Boolean) as string[];
    if (problems.length) { setError(problems.join(" ")); return; }
    setBusy(true);
    const added: ProjectDocument[] = [];
    try {
      for (const f of picked) added.push((await api.uploadDocument(projectId, f)).document);
      toast.show({ title: added.length === 1 ? `Added "${added[0].filename}"` : `Added ${added.length} files` });
    } catch (e) {
      setError(kindMessage(e, "We could not add the file. Try again in a moment."));
    } finally {
      if (added.length) setFiles((x) => [...added.reverse(), ...(x ?? [])]);
      setBusy(false);
    }
  }

  async function remove(d: ProjectDocument) {
    const before = files ?? [];
    setFiles(before.filter((x) => x.id !== d.id));
    try {
      await api.deleteDocument(d.id);
      toast.show({
        title: `Removed "${d.filename}"`,
        undo: async () => {
          setFiles((x) => (x?.some((y) => y.id === d.id) ? x : [...(x ?? []), d].sort((a, b) => b.created_at.localeCompare(a.created_at))));
          try { await api.restoreItem("document", d.id); } catch { await load(); }
        },
      });
    } catch {
      setFiles(before);
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  return (
    <section id="nx-files" className="nx-card nx-card-pad nx-files" aria-labelledby="nx-files-title">
      <div className={`nx-files-heading${!failed && files?.length ? " nx-files-heading-filters" : ""}`}>
        <h2 className="nx-eyebrow" id="nx-files-title">Files{files && files.length > 0 ? ` (${files.length})` : ""}</h2>
        {!failed && files && files.length > 0 && (
          <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={!filters.search && !filtering} onClick={() => {
            setFilters(EMPTY_FILE_FILTERS);
            searchInput.current?.focus();
          }}>Clear filters</button>
        )}
      </div>
      {failed ? (
        <>
          <p className="nx-muted nx-people-note">We could not load the files.</p>
          <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={load}>Try again</button>
        </>
      ) : !files ? (
        <p className="nx-muted nx-people-note">Loading files...</p>
      ) : files.length === 0 ? (
        <p className="nx-muted nx-people-note">No files yet. Keep the signed charter, contracts or specs here so everyone can find them.</p>
      ) : (
        <>
          <div className="nx-files-filters">
            <label className="nx-field nx-files-search">
              <span className="nx-field-label">Search files</span>
              <input ref={searchInput} type="search" className="nx-input" placeholder="Search by filename" value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
            </label>
            <label className="nx-field">
              <span id="nx-files-type-label" className="nx-field-label">File type</span>
              <select aria-labelledby="nx-files-type-label" className="nx-input" value={filters.type}
                onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
                <option value="">All types</option>
                {FILE_KIND_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="nx-field">
              <span id="nx-files-added-label" className="nx-field-label">Date added</span>
              <select aria-labelledby="nx-files-added-label" className="nx-input" value={filters.added}
                onChange={(e) => setFilters({ ...filters, added: e.target.value })}>
                <option value="">Any time</option>
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
              </select>
            </label>
          </div>
          {filtering && <p className="nx-muted nx-files-filter-status" role="status">{visibleFiles?.length ?? 0} of {files.length} files</p>}
          {visibleFiles?.length === 0 ? (
            <p className="nx-muted nx-people-note">No files match your search and filters.</p>
          ) : (
            <ul className="nx-files-list">
              {visibleFiles?.map((d) => {
                const isCharter = d.id === charterFileId;
                const usages = d.usages ?? [];
                return (
                  <li key={d.id} className="nx-files-row">
                    <div className="nx-files-main">
                      <a href={api.documentDownloadUrl(d.id, d.version)} target={d.previewable ? "_blank" : undefined} rel="noopener"
                        download={d.previewable ? undefined : d.filename} className="nx-files-name">
                        {d.filename}<span className="nx-sr-only">{d.previewable ? " (opens in a new tab)" : " (downloads)"}</span>
                      </a>
                      <span className="nx-muted nx-files-sub">{fileSub(d, fmtDay(d.created_at, { year: false }))}{d.version && d.version > 1 ? ` · Version ${d.version}` : ""}{isCharter ? " · Charter original" : ""}</span>
                    </div>
                    <div className="nx-files-row-actions">
                      <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-expanded={openHistory === d.id}
                        aria-controls={`nx-file-versions-${d.id}`} aria-label={`Version history for ${d.filename}`}
                        onClick={() => setOpenHistory(openHistory === d.id ? null : d.id)}>Version history</button>
                      <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-expanded={openUsage === d.id}
                        aria-controls={`nx-file-used-${d.id}`} aria-label={`Where ${d.filename} is used`}
                        onClick={() => setOpenUsage(openUsage === d.id ? null : d.id)}>Used in{usages.length > 0 ? ` (${usages.length})` : ""}</button>
                      {canEdit && !isCharter && (
                        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Remove ${d.filename}`} onClick={() => remove(d)}>Remove</button>
                      )}
                    </div>
                    <div id={`nx-file-used-${d.id}`} className="nx-file-versions" hidden={openUsage !== d.id}>
                      <section aria-label={`Where ${d.filename} is used`}>
                        <h3 className="nx-card-head-title">Used in</h3>
                        {usages.length ? (
                          <ul className="nx-file-usage-list">
                            {usages.map((usage) => (
                              <li key={`${usage.kind}:${usage.record_id}`}>
                                <Link to={usage.kind === "charter" ? projectHref(projectId, "charter") : `${NEXT_BASE}/projects/${projectId}/risks/changes?change=${encodeURIComponent(usage.record_id)}`}>
                                  {usage.title}
                                </Link>
                                <span className="nx-muted nx-files-sub">
                                  {usage.kind === "charter" ? "Charter" : "Change request"} · Version {usage.version}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : <p className="nx-muted">No charter or change request links yet.</p>}
                      </section>
                    </div>
                    <div id={`nx-file-versions-${d.id}`} className="nx-file-versions" hidden={openHistory !== d.id}>
                      {openHistory === d.id && <DocumentVersions projectId={projectId} document={d} canUpload={canEdit && !isCharter} onPublished={load} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {files?.some((d) => d.id === charterFileId) && canEdit && (
        <p className="nx-hint">The charter original is changed on the <Link to={projectHref(projectId, "charter")}>Charter tab</Link>.</p>
      )}
      {error && <p className="nx-error" role="alert">{error}</p>}
      {canEdit && (
        <>
          <input ref={input} type="file" multiple accept={FILE_ACCEPT} className="nx-sr-only" tabIndex={-1} aria-label="Choose files to add to this project"
            onChange={(e) => add(e.target.files)} />
          <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Adding..." : "Add a file"}
          </button>
          <p className="nx-hint">PDF, Word, Excel or images, up to 5 MB each.</p>
        </>
      )}
    </section>
  );
}

function DocumentVersions({ projectId, document, canUpload, onPublished }: {
  projectId: string;
  document: ProjectDocument;
  canUpload: boolean;
  onPublished: () => Promise<void>;
}) {
  const [versions, setVersions] = useState<ProjectDocumentVersion[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revisionId = useRef<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    let active = true;
    setLoadFailed(false);
    api.listDocumentVersions(document.id).then(({ versions: loaded }) => {
      if (active) setVersions(loaded);
    }).catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [document.id, retry]);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const file = data.get("file");
    const notes = String(data.get("notes") ?? "").trim();
    const problem = file instanceof File && file.name ? fileProblem(file) : "Choose a file to upload.";
    if (problem || !(file instanceof File)) {
      setError(problem ?? "Choose a file to upload.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      revisionId.current ??= crypto.randomUUID();
      const { version } = await api.uploadDocumentVersion(projectId, document.id, revisionId.current, file, notes);
      setShowForm(false);
      revisionId.current = null;
      setRetry((count) => count + 1);
      await onPublished();
      toast.show({ title: `Version ${version} uploaded` });
    } catch (e) {
      setError(kindMessage(e, "The new version could not be uploaded. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={`Versions of ${document.filename}`}>
      <h3 className="nx-card-head-title">Version history</h3>
      {loadFailed ? (
        <p className="nx-muted">Could not load versions. <button type="button" className="nx-linkbtn" onClick={() => setRetry((count) => count + 1)}>Try again</button></p>
      ) : !versions ? <p className="nx-muted" role="status">Loading versions…</p> : (
        <ol className="nx-file-version-list">
          {versions.map((version, index) => (
            <li key={version.version}>
              <div className="nx-file-version-title">
                <strong>Version {version.version}</strong>
                {index === 0 && <span className="nx-pill nx-pill-ok">Current</span>}
              </div>
              <a href={api.documentDownloadUrl(document.id, version.version)} target={version.previewable ? "_blank" : undefined}
                rel="noopener" download={version.previewable ? undefined : version.filename}>
                {version.filename}<span className="nx-sr-only">, version {version.version}</span>
              </a>
              <p className="nx-muted nx-files-sub">{fileSub(version, fmtDay(version.created_at))}</p>
              {version.notes && <p className="nx-file-version-notes">{version.notes}</p>}
            </li>
          ))}
        </ol>
      )}
      {canUpload && (showForm ? (
        <form aria-label="Upload new version" className="nx-file-version-form" onSubmit={publish}>
          <label className="nx-field"><span className="nx-field-label">New version file</span>
            <input type="file" className="nx-input" required name="file" accept={FILE_ACCEPT} disabled={busy}
              onChange={() => { revisionId.current = null; }} />
          </label>
          <label className="nx-field"><span className="nx-field-label">Version notes (optional)</span>
            <textarea className="nx-input" name="notes" rows={2} maxLength={2000} disabled={busy} />
          </label>
          {error && <p className="nx-error" role="alert">{error}</p>}
          <div className="nx-files-row-actions">
            <button type="submit" className="nx-btn nx-btn-lime nx-btn-sm" disabled={busy}>{busy ? "Uploading…" : "Upload version"}</button>
            <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={busy} onClick={() => {
              revisionId.current = null;
              setError("");
              setShowForm(false);
            }}>Cancel</button>
          </div>
        </form>
      ) : <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={busy} onClick={() => setShowForm(true)}>Upload new version</button>)}
    </section>
  );
}
