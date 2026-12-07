import { useEffect, useRef, useState } from "react";
import { api, type CharterApproval, type ProjectDocument } from "../lib/api";
import { HowItWorks } from "./Layered";
import { useConfirm } from "./ConfirmDialog";
import { PencilIcon } from "./PencilIcon";
import { HelpCircle } from "./HelpCircle";
import { fmtMoment } from "../lib/format";
import {
  CHARTER_LIGHT_FIELDS, cleanCharter, isCharterComplete, objectiveLines, sameCharter,
  type Charter, type CharterField,
} from "../lib/charter";
import type { ProjectSize } from "../lib/projectView";

const FIELD_ROWS: { key: CharterField; label: string; rows?: number; hint?: string }[] = [
  { key: "purpose", label: "Purpose. Why does this project exist?", rows: 2 },
  { key: "objectives", label: "Objectives", rows: 3, hint: "One per line." },
  { key: "scope_in", label: "In scope", rows: 3 },
  { key: "scope_out", label: "Out of scope", rows: 3 },
  { key: "sponsor", label: "Sponsor" },
  { key: "budget", label: "Summary budget" },
  { key: "timeline", label: "Summary timeline" },
  { key: "success", label: "Success measures", rows: 2 },
  // v228: the PMBOK additions. Authority sits in the document header beside
  // the sponsor; risks and exit criteria are document sections (and form
  // fields here, so the quick form can write them too).
  { key: "pm_authority", label: "PM authority level", hint: "What the project manager can approve without asking — spend, scope changes, dates." },
  { key: "risks", label: "High-level risks", rows: 3 },
  { key: "exit_criteria", label: "Exit criteria", rows: 3 },
];

// v228: the document's body sections, in template order. The header fields
// (sponsor, budget, timeline, success, PM authority) are NOT body sections —
// they live in the header block at the top of the document.
const BODY_KEYS: CharterField[] = ["purpose", "objectives", "scope_in", "scope_out", "risks", "exit_criteria"];

/**
 * The project charter (v228, three doors). A project with no charter yet
 * gets three doors — template document, upload your own, quick form — and
 * every door lands on ONE charter: a document with a structured header
 * (the fields the app reads) over headed sections, feeding the same
 * consumers (Overview, status report, Closure) through the same approval
 * flow as the old form did.
 */
export function CharterTab({
  projectId, projectName, charter, isOwner, size, showAll, okrsVisible, onSaved, onOpenTab,
  pmName, charterOriginalDocumentId, onOriginalChange,
}: {
  projectId: string;
  projectName: string;
  charter: Charter;
  isOwner: boolean;
  size: ProjectSize;
  showAll: boolean;
  okrsVisible: boolean;
  onSaved: (charter: Charter) => void;
  onOpenTab: (tab: string) => void;
  pmName?: string | null;
  charterOriginalDocumentId?: string | null;
  onOriginalChange?: (documentId: string | null) => void;
}) {
  const [draft, setDraft] = useState<Charter>(charter);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(false);
  const [error, setError] = useState("");
  const [goalsMsg, setGoalsMsg] = useState("");
  const [makingGoals, setMakingGoals] = useState(false);
  const [approval, setApproval] = useState<CharterApproval | null>(null);
  const [asking, setAsking] = useState(false);
  const [approvalError, setApprovalError] = useState("");
  const [copied, setCopied] = useState(false);
  // v172: the charter reads as a document; one section at a time can be
  // open for editing.
  const [editingKey, setEditingKey] = useState<CharterField | null>(null);
  // v228: which of the three doors' surfaces is showing. A charter with
  // anything in it (or an original file attached) opens on the document.
  const [view, setView] = useState<"doors" | "document" | "form">(() =>
    Object.keys(cleanCharter(charter)).length > 0 || charterOriginalDocumentId ? "document" : "doors",
  );
  const [originalDoc, setOriginalDoc] = useState<ProjectDocument | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  // v228.1: deleting the charter (to the Trash, restorable).
  const confirmDialog = useConfirm();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.getCharterApproval(projectId).then(({ approval }) => setApproval(approval)).catch(() => {});
  }, [projectId]);

  // The original file is a normal Documents row; resolve it so the chip can
  // name it and a PDF original can be read in place.
  useEffect(() => {
    if (!charterOriginalDocumentId) {
      setOriginalDoc(null);
      return;
    }
    let live = true;
    api.listDocuments(projectId)
      .then(({ documents }) => {
        if (live) setOriginalDoc(documents.find((d) => d.id === charterOriginalDocumentId) ?? null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [projectId, charterOriginalDocumentId]);

  async function askForApproval() {
    setAsking(true);
    setApprovalError("");
    try {
      const { approval } = await api.requestCharterApproval(projectId);
      setApproval(approval);
    } catch (err: any) {
      setApprovalError(err.message || "Couldn't send the charter for approval.");
    } finally {
      setAsking(false);
    }
  }

  function copyLink(token: string) {
    navigator.clipboard.writeText(`${window.location.origin}/d/${token}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  // Follow the saved charter when it changes underneath us (another tab of
  // the same project), but never clobber unsaved typing.
  useEffect(() => {
    setDraft((d) => (sameCharter(d, charter) ? d : sameCharter(d, {}) ? charter : d));
  }, [charter]);

  const dirty = !sameCharter(draft, charter);
  const complete = isCharterComplete(dirty ? draft : charter);
  const shown = FIELD_ROWS.filter(
    (f) => showAll || size !== "light" || CHARTER_LIGHT_FIELDS.includes(f.key) || f.key === "pm_authority" || !!charter[f.key]?.trim(),
  );
  const isShown = (k: CharterField) => shown.some((f) => f.key === k);
  const set = (k: CharterField, v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setSavedAt(false);
  };

  const hasContent = Object.keys(cleanCharter(charter)).length > 0;
  // If a charter appears while the doors are up (written in another tab),
  // the doors give way to the document.
  useEffect(() => {
    if (view === "doors" && (hasContent || charterOriginalDocumentId)) setView("document");
  }, [view, hasContent, charterOriginalDocumentId]);

  async function save(): Promise<boolean> {
    setSaving(true);
    setError("");
    try {
      const clean = cleanCharter(draft);
      const { project } = await api.updateProject(projectId, { charter: clean });
      onSaved(project.charter ?? clean);
      setSavedAt(true);
      return true;
    } catch (err: any) {
      setError(err.message || "Couldn't save the charter.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  // Saving from the quick form lands on the document: the form is a door,
  // the document is the charter's home.
  async function saveFromForm() {
    if (await save()) setView("document");
  }

  // The upload door (v228): the file becomes the charter's copy of record —
  // a normal Documents upload, then the project points at it. Conversion of
  // a DOCX into editable sections is a later step; here the header stays
  // editable and a PDF reads in place. A failed upload changes nothing, and
  // if the attach step fails after the upload, the file is still safe in
  // Documents and we say so plainly.
  async function onUploadFile(file: File) {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (ext !== "docx" && ext !== "pdf") {
      setUploadError("That file type can't be a charter original — bring a Word (.docx) or PDF file.");
      return;
    }
    setUploading(true);
    setUploadError("");
    try {
      const { document } = await api.uploadDocument(projectId, file);
      try {
        await api.updateProject(projectId, { charterOriginalDocumentId: document.id });
      } catch {
        setUploadError("Your file was uploaded and is safe in Documents, but it couldn't be attached as the charter's copy of record. Nothing was lost — you can try the upload again.");
        return;
      }
      onOriginalChange?.(document.id);
      setOriginalDoc(document);
      setView("document");
    } catch (err: any) {
      setUploadError(err.message || "That upload didn't go through. Your file wasn't changed — try again.");
    } finally {
      setUploading(false);
    }
  }

  // v228.1: the charter's own delete. It goes to the project's Trash —
  // the whole charter, with its original file — and can be restored from
  // the Trash tab. A sponsor request still waiting is withdrawn by the
  // delete (the server soft-deletes it, so the link stops working); the
  // confirm says so before it happens.
  async function deleteCharter() {
    const pending = approval?.status === "pending";
    const message = pending
      ? "Delete this project's charter? It goes to the Trash, with its attached original file, and you can restore it from the Trash tab. The sponsor's pending approval request is withdrawn — if you restore the charter, you'll need to ask again."
      : "Delete this project's charter? It goes to the Trash, with its attached original file, and you can restore it from the Trash tab any time.";
    if (!(await confirmDialog(message, "Delete charter"))) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await api.deleteCharter(projectId);
      onSaved({});
      onOriginalChange?.(null);
      setDraft({});
      setApproval(null);
      setOriginalDoc(null);
      setEditingKey(null);
      setSavedAt(false);
      setView("doors");
    } catch (err: any) {
      setDeleteError(err.message || "Couldn't delete the charter.");
    } finally {
      setDeleting(false);
    }
  }

  async function turnIntoGoals() {
    const lines = objectiveLines(draft.objectives);
    if (lines.length === 0) return;
    setMakingGoals(true);
    setGoalsMsg("");
    try {
      const { objectives } = await api.listObjectives(projectId);
      const have = new Set(objectives.map((o) => o.title.trim().toLowerCase()));
      const fresh = lines.filter((l, i) => !have.has(l.toLowerCase()) && lines.findIndex((x) => x.toLowerCase() === l.toLowerCase()) === i);
      for (const title of fresh) await api.createObjective(projectId, title);
      const skipped = lines.length - fresh.length;
      setGoalsMsg(
        fresh.length === 0
          ? "Those are all in OKRs already."
          : `Added ${fresh.length} ${fresh.length === 1 ? "goal" : "goals"} to OKRs.${skipped > 0 ? ` ${skipped} already there.` : ""}`,
      );
    } catch (err: any) {
      setGoalsMsg(err.message || "Couldn't add those goals.");
    } finally {
      setMakingGoals(false);
    }
  }

  const fieldEl = (f: (typeof FIELD_ROWS)[number], id: string) => (
    <div key={f.key} className="charter-field">
      <label htmlFor={id}>{f.label}</label>
      {f.rows ? (
        <textarea id={id} rows={f.rows} value={draft[f.key] ?? ""} disabled={!isOwner} onChange={(e) => set(f.key, e.target.value)} />
      ) : (
        <input id={id} type="text" value={draft[f.key] ?? ""} disabled={!isOwner} onChange={(e) => set(f.key, e.target.value)} />
      )}
    </div>
  );
  const byKey = (k: CharterField) => FIELD_ROWS.find((f) => f.key === k)!;

  // v172 (Plan A): document headings are short; the guiding questions
  // stay on the form labels shown while editing.
  const DOC_LABEL: Record<CharterField, string> = {
    purpose: "Purpose",
    objectives: "Objectives",
    scope_in: "In scope",
    scope_out: "Out of scope",
    sponsor: "Sponsor",
    budget: "Summary budget",
    timeline: "Summary timeline",
    success: "Success measures",
    pm_authority: "Authority level",
    risks: "High-level risks",
    exit_criteria: "Exit criteria",
  };
  const FIELD_ID: Record<CharterField, string> = {
    purpose: "charter-purpose",
    objectives: "charter-objectives",
    scope_in: "charter-scope-in",
    scope_out: "charter-scope-out",
    sponsor: "charter-sponsor",
    budget: "charter-budget",
    timeline: "charter-timeline",
    success: "charter-success",
    pm_authority: "charter-pm-authority",
    risks: "charter-risks",
    exit_criteria: "charter-exit-criteria",
  };

  async function saveSection() {
    await save();
    setEditingKey(null);
  }

  function cancelSection(k: CharterField) {
    setDraft((d) => ({ ...d, [k]: charter[k] ?? "" }));
    setEditingKey(null);
  }

  // The in-place editor one field at a time, shared by the body sections
  // and the header items: the field, its hint, Save / Cancel.
  const fieldEditor = (f: (typeof FIELD_ROWS)[number]) => (
    <div key={f.key} className="charter-field">
      {fieldEl(f, FIELD_ID[f.key])}
      {f.hint && <p className="charter-hint">{f.hint}</p>}
      <div className="charter-section-actions no-print">
        <button type="button" className="btn btn-primary" disabled={saving} onClick={saveSection}>
          {saving ? "Saving..." : "Save"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => cancelSection(f.key)}>
          Cancel
        </button>
      </div>
    </div>
  );

  const sectionEl = (f: (typeof FIELD_ROWS)[number]) => {
    const value = (charter[f.key] ?? "").trim();
    if (editingKey === f.key) return fieldEditor(f);
    return (
      <section key={f.key} className="charter-section">
        <div className="charter-section-head">
          <h3>{DOC_LABEL[f.key]}</h3>
          {isOwner && (
            <button type="button" className="btn-link no-print pencil-btn" aria-label={value ? `Edit ${DOC_LABEL[f.key]}` : `Add ${DOC_LABEL[f.key]}`} title={value ? `Edit ${DOC_LABEL[f.key]}` : `Add ${DOC_LABEL[f.key]}`} onClick={() => setEditingKey(f.key)}>
              <PencilIcon />
            </button>
          )}
        </div>
        {value ? (
          f.key === "objectives" ? (
            <ul className="charter-objectives-list">
              {objectiveLines(charter[f.key]).map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          ) : (
            <p className="charter-prose">{charter[f.key]}</p>
          )
        ) : (
          <p className="muted charter-unwritten">Not written yet.</p>
        )}
        {f.key === "objectives" && value && isOwner && okrsVisible && (
          <div className="charter-goals no-print">
            <button type="button" className="btn btn-primary" disabled={makingGoals} onClick={turnIntoGoals}>
              {makingGoals ? "Adding..." : "Turn these into goals"}
            </button>
            {goalsMsg && (
              <span className="muted" role="status">
                {goalsMsg}{" "}
                <button type="button" className="view-banner-link" onClick={() => onOpenTab("okrs")}>Open OKRs</button>
              </span>
            )}
          </div>
        )}
      </section>
    );
  };

  // One header item: label, the saved value, and the same pencil-to-edit
  // pattern as the sections. `display` overrides the plain field value
  // (the PM item pairs the owner's name with the authority text).
  const headerItem = (key: CharterField, label: string, display?: React.ReactNode) => {
    const f = byKey(key);
    const value = (charter[key] ?? "").trim();
    if (editingKey === key) {
      return (
        <div key={key} className="charter-hdr-item">
          {fieldEditor(f)}
        </div>
      );
    }
    return (
      <div key={key} className="charter-hdr-item">
        <span className="charter-hdr-label">
          {label}
          {isOwner && (
            <button type="button" className="btn-link no-print pencil-btn" aria-label={value ? `Edit ${label}` : `Add ${label}`} title={value ? `Edit ${label}` : `Add ${label}`} onClick={() => setEditingKey(key)}>
              <PencilIcon />
            </button>
          )}
        </span>
        {display ?? (value ? <span className="charter-hdr-value">{value}</span> : <span className="muted charter-unwritten">Not written yet.</span>)}
      </div>
    );
  };

  const approvalShort = !approval
    ? "Not requested yet"
    : approval.status === "pending"
      ? "Waiting on sponsor"
      : approval.status === "approved"
        ? "Approved"
        : "Changes requested";

  const hasBodyText = BODY_KEYS.some((k) => (charter[k] ?? "").trim());
  const isPdfOriginal = !!originalDoc && originalDoc.previewable && originalDoc.mime_type === "application/pdf";
  const pdfIsTheBody = isPdfOriginal && !hasBodyText;

  const covered = (k: CharterField) => !!(charter[k] ?? "").trim();
  const CHECKLIST: { label: string; done: boolean }[] = [
    { label: "Purpose and objectives", done: covered("purpose") && covered("objectives") },
    { label: "Scope, in and out", done: covered("scope_in") && covered("scope_out") },
    { label: "Sponsor and PM authority", done: covered("sponsor") && covered("pm_authority") },
    { label: "High-level risks", done: covered("risks") },
    { label: "Exit criteria", done: covered("exit_criteria") },
  ];

  const saveBar = (
    <>
      {isOwner && !editingKey && dirty && (
        <div className="charter-save no-print">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={view === "form" ? saveFromForm : save}>
            {saving ? "Saving..." : "Save charter"}
          </button>
          <span className="muted">Unsaved changes</span>
        </div>
      )}
      {savedAt && !dirty && (
        <p className="muted" role="status" style={{ marginBottom: 0 }}>Saved</p>
      )}
      {error && <p className="form-error">{error}</p>}
    </>
  );

  const approvalPanel = (
    <div className="settings-card charter-approval no-print">
      <p className="settings-card-label">Approval <HelpCircle label="Help: Charter approval" what="Your sponsor's formal yes to the charter. They get a link and answer on it, no account needed." tip="Send it once the charter reads final. Their answer shows here and on the Overview." /></p>
      <p className="muted">Optional. Turns the charter into a Decision your sponsor can approve or ask to change, from a link. Nothing is blocked either way.</p>
      <p className="charter-approval-status">
        <span className={`charter-dot charter-dot-${approval?.status ?? "none"}`} />
        {!approval && "Not requested yet"}
        {approval?.status === "pending" && "Waiting on your sponsor"}
        {approval?.status === "approved" && `Approved by ${approval.responderName} on ${fmtMoment(approval.respondedAt, null, { dayOnly: true })}`}
        {approval?.status === "changes_requested" && `${approval.responderName} asked for changes on ${fmtMoment(approval.respondedAt, null, { dayOnly: true })}`}
      </p>
      {approval?.outdated && <p className="muted">The charter has changed since this was sent.</p>}
      {approval && approval.status === "pending" && (
        <p className="charter-link">
          <code>{window.location.origin}/d/{approval.publicToken}</code>{" "}
          <button type="button" className="btn btn-ghost" onClick={() => copyLink(approval.publicToken)}>{copied ? "Copied" : "Copy link"}</button>
        </p>
      )}
      {isOwner && (!approval || approval.status !== "pending" || approval.outdated) && (
        <div>
          <button type="button" className="btn btn-ghost" disabled={asking || dirty || !charter.purpose} onClick={askForApproval}>
            {asking ? "Sending..." : approval ? "Send updated version" : "Ask for approval"}
          </button>
          {dirty && <span className="muted"> Save your changes first.</span>}
          {!dirty && !charter.purpose && <span className="muted"> Write the purpose first.</span>}
        </div>
      )}
      {approvalError && <p className="form-error">{approvalError}</p>}
    </div>
  );

  const checklistPanel = (
    <div className="settings-card charter-checklist-card no-print">
      <p className="settings-card-label">Charter checklist</p>
      <ul className="charter-checklist">
        {CHECKLIST.map((item) => (
          <li key={item.label} className={item.done ? undefined : "charter-checklist-todo"}>{item.label}</li>
        ))}
      </ul>
      <p className="muted" style={{ marginBottom: 0 }}>The PMI sections, ticked as the document covers them. Guidance, never a gate.</p>
    </div>
  );

  const originalChip = originalDoc && (
    <div className="charter-attach">
      <span>
        <strong>Original file kept:</strong>{" "}
        <a href={api.documentDownloadUrl(originalDoc.id)} target="_blank" rel="noreferrer">{originalDoc.filename}</a>
        {" "}— the copy of record, attached when this charter was uploaded.{" "}
        <a className="btn-link" href={api.documentDownloadUrl(originalDoc.id)} target="_blank" rel="noreferrer">
          {originalDoc.previewable ? "Preview" : "Download"}
        </a>
      </span>
    </div>
  );

  const pdfBlock = isPdfOriginal && originalDoc && (
    <div className="charter-pdf">
      {hasBodyText && <h3 className="charter-pdf-title">Original document</h3>}
      <iframe title={`Charter document — ${originalDoc.filename}`} src={api.documentDownloadUrl(originalDoc.id)} />
    </div>
  );

  return (
    <div className={view === "form" ? "charter" : "charter charter-wide"}>
      <div className="charter-head">
        <h2>Charter</h2>
        <div className="charter-head-actions no-print">
          <span className={complete ? "pill pill-green" : "pill pill-gold"}>{complete ? "Complete" : "Draft"}</span>
          <button type="button" className="btn btn-ghost" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      <p className="charter-print-title">{projectName}</p>

      {!isOwner && <p className="muted">Only the project owner can edit the charter.</p>}

      {view === "doors" && (
        <div>
          <h3 className="charter-doors-title">No charter yet</h3>
          <p className="charter-lede">A short one settles the scope questions before they become arguments — why this project exists, who it&apos;s for, what done looks like. Start it whichever way suits what you already have.</p>
          {isOwner ? (
            <>
              <div className="charter-doors">
                <div className="charter-door">
                  <div className="charter-door-ic" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 2.5h8L16 6.5v11H4z" /><path d="M12 2.5v4H16" /><path d="M6.5 10h7M6.5 13h7" /></svg>
                  </div>
                  <h3>Start from the template</h3>
                  <p>Write it as a document, in headed sections — purpose, scope, risks, exit criteria — with the few fields the app needs kept in a header at the top.</p>
                  <div className="charter-door-who">Best if you&apos;re writing it fresh, or for the first time.</div>
                  <button type="button" className="btn btn-primary" onClick={() => setView("document")}>Start the charter</button>
                </div>
                <div className="charter-door">
                  <div className="charter-door-ic" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M10 13V3.5M6 6.5 10 2.5l4 4" /><path d="M3.5 13.5v3.5h13v-3.5" /></svg>
                  </div>
                  <h3>Upload your charter</h3>
                  <p>Already have one? Bring the Word or PDF file. Your original stays attached as the copy of record, and the fields the app needs sit in an editable header at the top.</p>
                  <div className="charter-door-who">Best if the charter already exists somewhere else.</div>
                  <button type="button" className="btn btn-ghost" disabled={uploading} onClick={() => fileRef.current?.click()}>
                    {uploading ? "Uploading..." : "Upload a file"}
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".docx,.pdf"
                    className="sr-only"
                    aria-label="Upload your charter file"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void onUploadFile(file);
                    }}
                  />
                </div>
                <div className="charter-door">
                  <div className="charter-door-ic" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M6.5 5h10M6.5 10h10M6.5 15h10" /><circle cx="3.2" cy="5" r="1" fill="currentColor" stroke="none" /><circle cx="3.2" cy="10" r="1" fill="currentColor" stroke="none" /><circle cx="3.2" cy="15" r="1" fill="currentColor" stroke="none" /></svg>
                  </div>
                  <h3>Quick form</h3>
                  <p>The short form: a few minutes, no document. Everything you enter feeds the overview, reports, and closure exactly as today.</p>
                  <div className="charter-door-who">Best if you want it done fast and structured.</div>
                  <button type="button" className="btn btn-ghost" onClick={() => setView("form")}>Use the form</button>
                </div>
              </div>
              {uploadError && <p className="form-error">{uploadError}</p>}
              <p className="charter-orline">Whichever door you choose, you can switch later — the charter is one thing, not three.</p>
            </>
          ) : (
            <p className="muted">The project owner can start it three ways: from the template, by uploading an existing charter, or with the quick form.</p>
          )}
        </div>
      )}

      {view === "document" && (
        <>
          <p className="charter-lede">Written as a document. The header at the top of the page is the part the app reads — everything below it is yours to write the way charters are actually written.</p>
          {isOwner && (
            <p className="charter-switch no-print">
              <button type="button" className="btn-link" onClick={() => setView("form")}>Use the quick form instead</button>
            </p>
          )}
          <div className="charter-docwrap">
            <div className="settings-card charter-card charter-doc">
              <p className="charter-docttl">Project charter — {projectName}</p>
              <div className="charter-hdr">
                {headerItem("sponsor", "Sponsor")}
                <div className="charter-hdr-item">
                  <span className="charter-hdr-label">Approval</span>
                  <span className="charter-hdr-value">
                    <span className={`charter-dot charter-dot-${approval?.status ?? "none"}`} /> {approvalShort}
                  </span>
                </div>
                {isShown("budget") && headerItem("budget", "Summary budget")}
                {isShown("timeline") && headerItem("timeline", "Summary timeline")}
                {headerItem(
                  "pm_authority",
                  "Project manager",
                  (pmName || (charter.pm_authority ?? "").trim()) ? (
                    <span className="charter-hdr-value">
                      {pmName}
                      {pmName && (charter.pm_authority ?? "").trim() ? " — " : ""}
                      {(charter.pm_authority ?? "").trim()}
                    </span>
                  ) : undefined,
                )}
                {isShown("success") && headerItem("success", "Success looks like")}
              </div>

              {pdfIsTheBody ? (
                <>
                  <p className="muted">This charter lives in the uploaded file below. The header above stays editable here.</p>
                  {pdfBlock}
                </>
              ) : (
                <>
                  {sectionEl(byKey("purpose"))}
                  {sectionEl(byKey("objectives"))}
                  <div className="charter-row">
                    {sectionEl(byKey("scope_in"))}
                    {sectionEl(byKey("scope_out"))}
                  </div>
                  {isShown("risks") && sectionEl(byKey("risks"))}
                  {isShown("exit_criteria") && sectionEl(byKey("exit_criteria"))}
                  {pdfBlock}
                </>
              )}

              <p className="muted charter-doc-foot">
                Assumptions and constraints live in the{" "}
                <button type="button" className="view-banner-link no-print" onClick={() => onOpenTab("assumptions")}>
                  Assumptions register
                </button>
                , so they stay checkable while the project runs.
              </p>

              {originalChip}
              {saveBar}
            </div>

            <div className="charter-side">
              {approvalPanel}
              {checklistPanel}
            </div>
          </div>
        </>
      )}

      {view === "form" && (
        <>
          <p className="charter-switch no-print">
            <button type="button" className="btn-link" onClick={() => setView("document")}>Read it as a document</button>
          </p>
          <div className="settings-card charter-card">
            {shown.map((f) => (
              <div key={f.key}>
                {fieldEl(f, FIELD_ID[f.key])}
                {f.hint && <p className="charter-hint">{f.hint}</p>}
              </div>
            ))}
            {saveBar}
          </div>
          <div style={{ marginTop: 16 }}>{approvalPanel}</div>
        </>
      )}

      {view !== "doors" && (
        <>
          <div className="no-print" style={{ marginTop: 16 }}>
            <HowItWorks label="How the charter is used">
              The purpose shows at the top of Home. While the project is in Initiate, writing the charter
              sits in the Next up list. Objectives can become OKRs in one click, from the Objectives
              section above.
            </HowItWorks>
          </div>

          {size === "light" && !showAll && (
            <p className="muted charter-note no-print">
              Light projects show Purpose, Objectives, Scope and Sponsor. Budget, timeline and success measures appear when the project grows to Standard.
            </p>
          )}
        </>
      )}

      {isOwner && view !== "doors" && (hasContent || charterOriginalDocumentId) && (
        <div className="settings-card danger-zone no-print" style={{ marginTop: 16 }}>
          <p className="settings-card-label">Danger zone</p>
          <p className="muted" style={{ marginBottom: 12 }}>
            Deleting the charter moves it to this project&apos;s Trash, along with its attached original
            file. You can restore it from the Trash tab any time.
            {approval?.status === "pending" && " The sponsor's pending approval request is withdrawn."}
          </p>
          <button className="btn btn-danger" type="button" disabled={deleting} onClick={deleteCharter}>
            {deleting ? "Deleting..." : "Delete charter"}
          </button>
          {deleteError && <p className="form-error">{deleteError}</p>}
        </div>
      )}
    </div>
  );
}
