import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, type ProjectDocument } from "../../lib/api";
import { fmtDay } from "../../lib/format";
import { FILE_ACCEPT, fileProblem, fileSub } from "../files";
import { kindMessage } from "../people";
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

  async function load() {
    setFailed(false);
    try { setFiles((await api.listDocuments(projectId)).documents); } catch { setFailed(true); }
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
      <h2 className="nx-eyebrow" id="nx-files-title">Files{files && files.length > 0 ? ` (${files.length})` : ""}</h2>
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
        <ul className="nx-files-list">
          {files.map((d) => {
            const isCharter = d.id === charterFileId;
            return (
              <li key={d.id} className="nx-files-row">
                <div className="nx-files-main">
                  <a href={api.documentDownloadUrl(d.id)} target={d.previewable ? "_blank" : undefined} rel="noopener"
                    download={d.previewable ? undefined : d.filename} className="nx-files-name">
                    {d.filename}<span className="nx-sr-only">{d.previewable ? " (opens in a new tab)" : " (downloads)"}</span>
                  </a>
                  <span className="nx-muted nx-files-sub">{fileSub(d, fmtDay(d.created_at, { year: false }))}{isCharter ? " · Charter original" : ""}</span>
                </div>
                {canEdit && !isCharter && (
                  <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Remove ${d.filename}`} onClick={() => remove(d)}>Remove</button>
                )}
              </li>
            );
          })}
        </ul>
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
