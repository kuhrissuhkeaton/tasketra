import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Project } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { csvName, olderSections, toCsv, type OlderData, type OlderSection } from "../older";

const AREA_NAMES: Record<keyof OlderData, string> = {
  raci: "roles", quality: "quality checks", procurement: "vendors", changes: "change requests",
  compliance: "compliance", comms: "communication plan", lessons: "lessons learned",
};

/** Every older list for a project. An area that fails to load is named, not hidden. */
export async function loadOlder(projectId: string): Promise<{ data: OlderData; missing: string[] }> {
  const missing: string[] = [];
  const soft = <T,>(key: keyof OlderData, get: () => Promise<T>, empty: T) =>
    Promise.resolve().then(get).catch(() => { missing.push(AREA_NAMES[key]); return empty; });
  const [changes, lessons, quality, procurement, compliance, comms, raci] = await Promise.all([
    soft("changes", () => api.listChangeRequests(projectId).then((r) => r.changeRequests), []),
    soft("lessons", () => api.listLessons(projectId).then((r) => r.lessons), []),
    soft("quality", () => api.listQuality(projectId).then((r) => r.qualityItems), []),
    soft("procurement", () => api.listProcurement(projectId).then((r) => r.procurementItems), []),
    soft("compliance", () => api.listCompliance(projectId).then((r) => r.complianceItems), []),
    soft("comms", () => api.listCommPlan(projectId).then((r) => r.commPlanItems), []),
    soft("raci", () => api.getRaci(projectId), null),
  ]);
  return { data: { changes, lessons, quality, procurement, compliance, comms, raci }, missing };
}

/**
 * Older records: read-only tables for parts of Tasketra the new design
 * retired, so nothing anyone entered is lost. Each area downloads as CSV.
 */
export default function OlderRecords() {
  const { id = "" } = useParams();
  const [project, setProject] = useState<Project | null>(null);
  const [sections, setSections] = useState<OlderSection[] | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  useDocumentTitle(project ? `Older records · ${project.name}` : "Older records");

  async function load() {
    setFailed(false);
    try {
      const [{ project: p }, older] = await Promise.all([api.getProject(id), loadOlder(id)]);
      setProject(p);
      setSections(olderSections(older.data));
      setMissing(older.missing);
      rememberOlder(id, olderSections(older.data).length > 0);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setProject(null); setSections(null); load(); }, [id]);

  if (failed) return <LoadError what="this project's older records" onRetry={load} />;
  if (!project || !sections) return <Loading label="Loading older records" />;

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects/${id}`}>{project.name}</Link></p>
          <h1 className="nx-h1">Older records</h1>
          <p className="nx-lede">Read or download historical project records here.</p>
        </div>
      </div>
      <ProjectTabs projectId={id} />

      {missing.length > 0 && (
        <p className="nx-warn nx-older-missing" role="status">
          We could not load {listWords(missing)} just now. <button type="button" className="nx-linkbtn" onClick={load}>Try again</button>
        </p>
      )}

      {sections.length === 0 ? (
        <div className="nx-card nx-card-pad nx-older-empty">
          <p>This project has no older records.</p>
          <p><Link to={`${NEXT_BASE}/projects/${id}`}>Back to the project</Link></p>
        </div>
      ) : (
        sections.map((s) => <OlderTable key={s.key} section={s} projectName={project.name} projectId={id} />)
      )}
    </>
  );
}

function OlderTable({ section, projectName, projectId }: { section: OlderSection; projectName: string; projectId: string }) {
  const titleId = `nx-older-${section.key}`;
  function download() {
    const blob = new Blob(["﻿" + toCsv(section)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = csvName(projectName, section.file);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const count = section.rows.length;
  return (
    <section className="nx-card nx-older" aria-labelledby={titleId}>
      <div className="nx-older-head">
        <div>
          <h2 className="nx-card-head-title" id={titleId}>{section.title}</h2>
          <p className="nx-muted nx-older-what">{section.what} {count} {count === 1 ? "row" : "rows"}.</p>
          {section.key === "quality" && <Link to={`${NEXT_BASE}/projects/${projectId}/risks/quality`}>Open quality checks</Link>}
          {section.key === "comms" && <Link to={`${NEXT_BASE}/projects/${projectId}/team/communications`}>Open the communication plan</Link>}
          {section.key === "raci" && <Link to={`${NEXT_BASE}/projects/${projectId}/team/raci`}>Open the responsibility matrix</Link>}
          {section.key === "changes" && <Link to={`${NEXT_BASE}/projects/${projectId}/risks/changes`}>Open the change request register</Link>}
        </div>
        <button type="button" className="nx-btn" onClick={download} aria-label={`Download ${section.title} (CSV)`}>Download (CSV)</button>
      </div>
      <div className="nx-table-wrap" role="region" aria-labelledby={titleId} tabIndex={0}>
        <table className="nx-older-table">
          <caption className="nx-sr-only">{section.title}</caption>
          <thead>
            <tr>{section.columns.map((c) => <th key={c.label} scope="col">{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {section.rows.map((r, i) => (
              <tr key={r.id ?? i}>
                {section.columns.map((c, j) => (j === 0
                  ? <th key={c.label} scope="row">{c.get(r)}</th>
                  : <td key={c.label}>{c.get(r)}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function listWords(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

// The Overview link appears only when a project has older records. Checking
// costs seven calls, so the answer is kept for the browser session.
const KEY = (projectId: string) => `nx-older:${projectId}`;
function rememberOlder(projectId: string, has: boolean) {
  try { sessionStorage.setItem(KEY(projectId), has ? "1" : "0"); } catch { /* private mode */ }
}
function recalledOlder(projectId: string): boolean | null {
  try {
    const v = sessionStorage.getItem(KEY(projectId));
    return v === null ? null : v === "1";
  } catch { return null; }
}

/** A quiet link on the Overview, shown only when there is something to see. */
export function OlderRecordsLink({ projectId }: { projectId: string }) {
  const [has, setHas] = useState<boolean | null>(() => recalledOlder(projectId));
  useEffect(() => {
    const known = recalledOlder(projectId);
    setHas(known);
    if (known !== null) return;
    let live = true;
    loadOlder(projectId).then(({ data, missing }) => {
      const found = olderSections(data).length > 0;
      if (missing.length === 0 || found) rememberOlder(projectId, found);
      if (live) setHas(found);
    }).catch(() => { /* the link just stays hidden */ });
    return () => { live = false; };
  }, [projectId]);
  if (!has) return null;
  return (
    <p className="nx-older-link">
      <Link to={`${NEXT_BASE}/projects/${projectId}/older`}>Older records</Link>
      <span className="nx-muted">Read or download records from retired parts of Tasketra.</span>
    </p>
  );
}
