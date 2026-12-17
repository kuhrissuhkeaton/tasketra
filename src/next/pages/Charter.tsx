import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type CharterApproval, type Project, type ProjectDocument } from "../../lib/api";
import { sanitizeCharter } from "../../../netlify/lib/charter";
import { charterApprovalContext, charterApprovalTitle } from "../../../netlify/lib/charterApproval";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { cleanCharter, isCharterComplete, type Charter as CharterData, type CharterField } from "../../lib/charter";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { CharterGoals } from "./CharterGoals";
import { kindMessage } from "../people";
import { CHARTER_ESSENTIALS, CHARTER_SECTIONS, approvalView, hasCharter, visibleSections } from "../charter";

/**
 * A project's charter in the new design: one document, edited a section at
 * a time, with the sponsor's approval, the four essentials, and the
 * uploaded original beside it. Same data and server rules as the classic
 * Charter tab; nothing about a charter changes by moving it here.
 */
export default function Charter() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [project, setProject] = useState<Project | null>(null);
  const [approval, setApproval] = useState<CharterApproval | null>(null);
  const [original, setOriginal] = useState<ProjectDocument | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<"doors" | "doc" | "form">("doc");
  const [editing, setEditing] = useState<CharterField | null>(null);
  const [showAll, setShowAll] = useState(false);
  useDocumentTitle(project ? `Charter · ${project.name}` : "Charter");

  async function load() {
    setFailed(false);
    try {
      const { project: p } = await api.getProject(id);
      const [a, docs] = await Promise.all([
        api.getCharterApproval(id).then((r) => r.approval).catch(() => null),
        p.charter_original_document_id ? api.listDocuments(id).then((r) => r.documents).catch(() => []) : Promise.resolve([] as ProjectDocument[]),
      ]);
      setProject(p);
      setApproval(a);
      setOriginal(docs.find((d) => d.id === p.charter_original_document_id) ?? null);
      setView(hasCharter(p.charter, p.charter_original_document_id) ? "doc" : "doors");
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setProject(null); setEditing(null); load(); }, [id]);

  if (failed) return <LoadError what="this project's charter" onRetry={load} />;
  if (!project) return <Loading label="Loading the charter" />;

  const charter: CharterData = project.charter ?? {};
  const canEdit = project.can_manage === true && user?.plan !== "paused";

  async function saveCharter(next: CharterData, savedWhat: string): Promise<boolean> {
    try {
      const { project: p } = await api.updateProject(id, { charter: cleanCharter(next) });
      setProject((cur) => cur && { ...cur, charter: p.charter ?? cleanCharter(next) });
      toast.show({ title: `${savedWhat} saved` });
      return true;
    } catch (err) {
      toast.show({ title: "That did not save", detail: kindMessage(err, "Your text is still here. Try again in a moment.") });
      return false;
    }
  }

  async function sendForApproval() {
    try {
      const { approval: a } = await api.requestCharterApproval(id);
      setApproval(a);
      toast.show({ title: "Sponsor review link ready", detail: "Copy the link and share it with your sponsor." });
    } catch (err) {
      toast.show({ title: "The sponsor review link could not be created", detail: kindMessage(err, "Try again in a moment.") });
    }
  }

  async function attachOriginal(file: File): Promise<string | null> {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (ext !== "pdf" && ext !== "docx") return "Choose a PDF or Word (.docx) file.";
    try {
      const { document } = await api.uploadDocument(id, file);
      try {
        await api.updateProject(id, { charterOriginalDocumentId: document.id });
      } catch {
        return "Your file was uploaded and is safe in the project's documents, but it could not be attached to the charter. Try again.";
      }
      setOriginal(document);
      setProject((cur) => cur && { ...cur, charter_original_document_id: document.id });
      setView("doc");
      toast.show({ title: "Charter file attached", detail: document.filename });
      return null;
    } catch (err) {
      return kindMessage(err, "That upload did not go through. Your file was not changed. Try again.");
    }
  }

  async function deleteCharter() {
    try {
      await api.deleteCharter(id);
      setProject((cur) => cur && { ...cur, charter: {}, charter_original_document_id: null });
      setApproval(null);
      setOriginal(null);
      setEditing(null);
      setView("doors");
      toast.show({ title: "Charter moved to the Trash", detail: "You can restore it from the project's Trash." });
    } catch (err) {
      toast.show({ title: "The charter was not deleted", detail: kindMessage(err, "Try again in a moment.") });
    }
  }

  const sections = visibleSections(project.size, charter, showAll);
  const hidden = CHARTER_SECTIONS.length - sections.length;

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects/${id}`}>{project.name}</Link></p>
          <h1 className="nx-h1">Charter</h1>
          <p className="nx-lede">Why this project exists, what it will deliver, and who backs it. Your sponsor approves it from a link.</p>
        </div>
      </div>
      <ProjectTabs projectId={id} />

      {view === "doors" ? (
        <Doors canEdit={canEdit} onTemplate={() => { setView("doc"); setEditing("purpose"); }} onForm={() => setView("form")} onUpload={attachOriginal} />
      ) : view === "form" ? (
        <QuickForm charter={charter} onCancel={() => setView(hasCharter(charter, project.charter_original_document_id) ? "doc" : "doors")}
          onSave={async (next) => { if (await saveCharter(next, "Charter")) setView("doc"); }} />
      ) : (
        <div className="nx-charter">
          <article className="nx-card nx-card-pad nx-charter-doc" aria-labelledby="nx-charter-title">
            <p className="nx-print-only nx-report-print-title">Project charter</p>
            <h2 className="nx-charter-name" id="nx-charter-title">{project.name}</h2>
            <p className="nx-muted nx-charter-who">
              Sponsor: {charter.sponsor?.trim() || "not named yet"} · Project manager: {project.owner_name || "not named"}
            </p>
            {!canEdit && <p className="nx-muted nx-people-note nx-no-print">You can read the charter. The project's managers can change it.</p>}
            {sections.map((s) => (
              <Section key={s.key} field={s.key} label={s.label} help={s.help} rows={s.rows} value={charter[s.key] ?? ""}
                canEdit={canEdit} open={editing === s.key} otherOpen={editing !== null && editing !== s.key}
                onOpen={() => setEditing(s.key)} onClose={() => setEditing(null)}
                onSave={async (v) => { if (await saveCharter({ ...charter, [s.key]: v }, s.label)) setEditing(null); }} />
            ))}
            {hidden > 0 && (
              <button type="button" className="nx-more nx-no-print" onClick={() => setShowAll(true)}>
                Show {hidden} more {hidden === 1 ? "section" : "sections"} (budget, timeline, risks and more)
              </button>
            )}
          </article>

          <aside className="nx-charter-side nx-no-print">
            <ApprovalCard approval={approval} canEdit={canEdit} charter={charter} projectName={project.name}
              editing={editing !== null} onSend={sendForApproval} />
            <ReadyCard charter={charter} />
            <OriginalCard original={original} canEdit={canEdit} onUpload={attachOriginal} />
            <section className="nx-card nx-card-pad" aria-labelledby="nx-charter-more">
              <h2 className="nx-eyebrow" id="nx-charter-more">More</h2>
              <div className="nx-charter-actions">
                <button type="button" className="nx-btn nx-btn-outline" onClick={() => window.print()}>Print or save as PDF</button>
                {canEdit && <button type="button" className="nx-btn nx-btn-outline" onClick={() => setView("form")}>Use the quick form</button>}
              </div>
              {canEdit && <DeleteCharter pending={approval?.status === "pending"} onDelete={deleteCharter} />}
            </section>
          </aside>
        </div>
      )}
      {view !== "form" && <CharterGoals projectId={id} canEdit={canEdit} />}
    </>
  );
}

function Section({ field, label, help, rows, value, canEdit, open, otherOpen, onOpen, onClose, onSave }: {
  field: CharterField; label: string; help: string; rows: number; value: string; canEdit: boolean;
  open: boolean; otherOpen: boolean; onOpen: () => void; onClose: () => void; onSave: (v: string) => Promise<void>;
}) {
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (open) { setText(value); ref.current?.focus(); } }, [open]);
  const id = `nx-charter-${field}`;
  if (open) {
    return (
      <form className="nx-charter-section nx-charter-editing" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave(text); setBusy(false); }}>
        <label htmlFor={id} className="nx-charter-label">{label}</label>
        <p id={`${id}-help`} className="nx-muted nx-people-note">{help}</p>
        <textarea ref={ref} id={id} className="nx-input" rows={Math.max(rows, 2)} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-help`} />
        <div className="nx-confirm-actions">
          <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || text.trim() === value.trim()}>{busy ? "Saving..." : `Save ${label.toLowerCase()}`}</button>
          <button type="button" className="nx-btn nx-btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    );
  }
  return (
    <section className="nx-charter-section" aria-labelledby={`${id}-h`}>
      <div className="nx-charter-section-head">
        <h3 className="nx-charter-label" id={`${id}-h`}>{label}</h3>
        {canEdit && !otherOpen && (
          <button type="button" className="nx-more nx-no-print" onClick={onOpen} aria-label={`${value.trim() ? "Edit" : "Add"} ${label.toLowerCase()}`}>
            {value.trim() ? "Edit" : "Add"}
          </button>
        )}
      </div>
      {value.trim() ? <p className="nx-charter-text">{value}</p> : <p className="nx-muted nx-charter-text">Not written yet.</p>}
    </section>
  );
}

function ApprovalCard({ approval, canEdit, charter, projectName, editing, onSend }: {
  approval: CharterApproval | null;
  canEdit: boolean;
  charter: CharterData;
  projectName: string;
  editing: boolean;
  onSend: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const v = approvalView(approval);
  const saved = sanitizeCharter(charter) ?? {};
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-charter-approval">
      <h2 className="nx-eyebrow" id="nx-charter-approval">Sponsor approval</h2>
      <p><span className={`nx-pill nx-pill-${v.tone}`}>{v.label}</span></p>
      <p className="nx-muted nx-people-note">{v.detail}</p>
      {canEdit && v.canSend && (saved.purpose ? (
        <>
          <details className="nx-charter-review">
            <summary>Preview sponsor review</summary>
            <div className="nx-preview-text">
              <h3 className="nx-charter-label">{charterApprovalTitle(projectName)}</h3>
              <p className="nx-charter-text">{charterApprovalContext(saved)}</p>
            </div>
          </details>
          {editing && <p className="nx-hint">Save or cancel your edit before creating the link.</p>}
          <button type="button" className="nx-btn nx-btn-primary" disabled={busy || editing}
            onClick={async () => { setBusy(true); await onSend(); setBusy(false); }}>
            {busy ? "Creating link..." : v.sendLabel}
          </button>
        </>
      ) : (
        <p className="nx-muted nx-people-note">Write the purpose first, then you can send it.</p>
      ))}
      {canEdit && approval?.status === "pending" && !approval.outdated && (
        <button type="button" className="nx-more" onClick={() => {
          navigator.clipboard?.writeText(`${window.location.origin}/d/${approval.publicToken}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {});
        }}>{copied ? "Link copied" : "Copy the sponsor's link"}</button>
      )}
    </section>
  );
}

function ReadyCard({ charter }: { charter: CharterData }) {
  const done = CHARTER_ESSENTIALS.filter((e) => !!charter[e.key]?.trim()).length;
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-charter-ready">
      <h2 className="nx-eyebrow" id="nx-charter-ready">Charter essentials</h2>
      <p className="nx-muted nx-people-note">
        {isCharterComplete(charter) ? "All four essentials are written." : `${done} of 4 essentials written.`}
      </p>
      <ul className="nx-charter-check">
        {CHARTER_ESSENTIALS.map((e) => {
          const ok = !!charter[e.key]?.trim();
          return (
            <li key={e.key} className={ok ? "nx-charter-ok" : "nx-charter-missing"}>
              <span aria-hidden="true">{ok ? "✓" : "○"}</span> {e.label}: <strong>{ok ? "Done" : "Missing"}</strong>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function OriginalCard({ original, canEdit, onUpload }: { original: ProjectDocument | null; canEdit: boolean; onUpload: (f: File) => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (!original && !canEdit) return null;
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-charter-original">
      <h2 className="nx-eyebrow" id="nx-charter-original">Original document</h2>
      {original ? (
        <p className="nx-charter-file">
          <span>{original.filename}</span>
          <a className="nx-more" href={api.documentDownloadUrl(original.id)}>Download</a>
        </p>
      ) : (
        <p className="nx-muted nx-people-note">Keep a signed or official copy here, as a PDF or Word file.</p>
      )}
      {canEdit && (
        <UploadButton label={original ? "Replace the file" : "Upload a file"} busy={busy} onFile={async (f) => {
          setBusy(true); setProblem("");
          setProblem((await onUpload(f)) ?? "");
          setBusy(false);
        }} />
      )}
      {problem && <p className="nx-error" role="alert">{problem}</p>}
    </section>
  );
}

function UploadButton({ label, busy, onFile }: { label: string; busy: boolean; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept=".pdf,.docx" className="nx-sr-only" tabIndex={-1} aria-label="Choose a PDF or Word file for the charter"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
      <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => ref.current?.click()}>
        {busy ? "Uploading..." : label}
      </button>
    </>
  );
}

function DeleteCharter({ pending, onDelete }: { pending: boolean; onDelete: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="nx-more nx-charter-delete" onClick={() => setAsking(true)}>Delete the charter</button>;
  }
  return (
    <div className="nx-confirm" role="group" aria-label="Delete the charter?">
      <p>
        Delete this charter? It goes to the project's Trash with its original file, and you can restore it.
        {pending ? " The approval request waiting with your sponsor is withdrawn." : ""}
      </p>
      <div className="nx-confirm-actions">
        <button type="button" className="nx-btn nx-btn-danger" onClick={async () => { setAsking(false); await onDelete(); }}>Delete the charter</button>
        <button type="button" className="nx-btn nx-btn-outline" onClick={() => setAsking(false)}>Cancel</button>
      </div>
    </div>
  );
}

function Doors({ canEdit, onTemplate, onForm, onUpload }: { canEdit: boolean; onTemplate: () => void; onForm: () => void; onUpload: (f: File) => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (!canEdit) {
    return (
      <section className="nx-card nx-empty">
        <p className="nx-empty-title">No charter yet</p>
        <p>The project's managers write the charter. It will show here once they start.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="nx-charter-start">
      <h2 className="nx-eyebrow" id="nx-charter-start">No charter yet. Choose how to start</h2>
      <div className="nx-charter-doors">
        <div className="nx-card nx-card-pad">
          <h3 className="nx-charter-door-title">Write it here</h3>
          <p className="nx-muted nx-people-note">Section by section, with a short hint for each. Best for a new project.</p>
          <button type="button" className="nx-btn nx-btn-primary" onClick={onTemplate}>Start the charter</button>
        </div>
        <div className="nx-card nx-card-pad">
          <h3 className="nx-charter-door-title">Upload your charter</h3>
          <p className="nx-muted nx-people-note">Already have one? Attach the PDF or Word file. You can add the key points later.</p>
          <UploadButton label="Upload a file" busy={busy} onFile={async (f) => { setBusy(true); setProblem((await onUpload(f)) ?? ""); setBusy(false); }} />
          {problem && <p className="nx-error" role="alert">{problem}</p>}
        </div>
        <div className="nx-card nx-card-pad">
          <h3 className="nx-charter-door-title">Quick form</h3>
          <p className="nx-muted nx-people-note">Just the five essentials on one screen. Takes a few minutes.</p>
          <button type="button" className="nx-btn nx-btn-outline" onClick={onForm}>Use the quick form</button>
        </div>
      </div>
    </section>
  );
}

const QUICK_FIELDS: CharterField[] = ["purpose", "objectives", "scope_in", "scope_out", "sponsor"];

function QuickForm({ charter, onSave, onCancel }: { charter: CharterData; onSave: (c: CharterData) => Promise<void>; onCancel: () => void }) {
  const [draft, setDraft] = useState<CharterData>(charter);
  const [busy, setBusy] = useState(false);
  return (
    <form className="nx-card nx-card-pad nx-charter-form" aria-labelledby="nx-charter-quick"
      onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave(draft); setBusy(false); }}>
      <h2 className="nx-eyebrow" id="nx-charter-quick">Quick form: the five essentials</h2>
      {QUICK_FIELDS.map((k) => {
        const s = CHARTER_SECTIONS.find((x) => x.key === k)!;
        const fid = `nx-quick-${k}`;
        return (
          <div className="nx-field" key={k}>
            <label htmlFor={fid} className="nx-field-label">{s.label}</label>
            <textarea id={fid} className="nx-input" rows={Math.max(s.rows, 2)} value={draft[k] ?? ""} aria-describedby={`${fid}-help`}
              onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} />
            <p id={`${fid}-help`} className="nx-muted nx-people-note">{s.help}</p>
          </div>
        );
      })}
      <div className="nx-confirm-actions">
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || !draft.purpose?.trim()}>{busy ? "Saving..." : "Save the charter"}</button>
        <button type="button" className="nx-btn nx-btn-outline" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
      {!draft.purpose?.trim() && <p className="nx-muted nx-people-note">Write the purpose to save. The rest can come later.</p>}
    </form>
  );
}
