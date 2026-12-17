import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Project, type RaciData, type RaciRow } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { cellMap, RACI_ROLE_LABEL, ROW_WARNING_TEXT, rowHeadLabel, rowWarnings, type RaciRole } from "../../lib/raci";
import { NEXT_BASE } from "../nav";
import { csvName, toCsv } from "../older";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { kindMessage } from "../people";

const ROLES: RaciRole[] = ["R", "A", "AR", "C", "I"];

export default function ProjectRaci() {
  const { id = "" } = useParams();
  return <ResponsibilityMatrix key={id} projectId={id} />;
}

function ResponsibilityMatrix({ projectId }: { projectId: string }) {
  const [data, setData] = useState<{ project: Project; matrix: RaciData & { canEdit?: boolean } } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [fullScreen, setFullScreen] = useState(false);
  const [editing, setEditing] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const base = `${NEXT_BASE}/projects/${projectId}`;
  useDocumentTitle(data ? `Responsibilities · ${data.project.name}` : "Responsibilities");

  useEffect(() => {
    let active = true;
    setFailed(false);
    Promise.all([api.getProject(projectId), api.getRaci(projectId)])
      .then(([{ project }, matrix]) => { if (active) setData({ project, matrix }); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [projectId, retry]);

  useEffect(() => {
    const sync = () => setFullScreen(document.fullscreenElement === panel.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  if (failed) return <LoadError what="the responsibility matrix" onRetry={() => setRetry((value) => value + 1)} />;
  if (!data) return <Loading label="Loading responsibilities" />;

  const { project, matrix } = data;
  const { rows, people, assignments } = matrix;
  const canEdit = matrix.canEdit === true && !project.closed_at;
  const cells = cellMap(assignments);

  async function change(itemId: string, personKey: string, role: RaciRole | null) {
    if (pending || !canEdit || !editing) return;
    setPending(`${itemId}|${personKey}`);
    setMessage("");
    setError("");
    try {
      await api.setRaciCell(projectId, itemId, personKey, role);
      setData((current) => {
        if (!current) return current;
        const next = current.matrix.assignments.filter((cell) => cell.itemId !== itemId || cell.personKey !== personKey);
        if (role) next.push({ itemId, personKey, role });
        return { ...current, matrix: { ...current.matrix, assignments: next } };
      });
      setMessage(role ? "Assignment saved." : "Assignment cleared.");
    } catch (e) {
      setError(kindMessage(e, "The assignment could not be saved. Try again."));
    } finally {
      setPending(null);
    }
  }

  async function toggleFullScreen() {
    try {
      if (document.fullscreenElement && document.fullscreenElement === panel.current) await document.exitFullscreen();
      else await panel.current?.requestFullscreen();
    } catch {
      setError("Full screen is unavailable in this browser.");
    }
  }

  function exportMatrix() {
    const csv = toCsv({
      rows,
      columns: [
        { label: rowHeadLabel(rows), get: (row: RaciRow) => row.title },
        ...people.map((person) => ({
          label: person.role ? `${person.name} (${person.role})` : person.name,
          get: (row: RaciRow) => {
            const role = cells.get(`${row.id}|${person.key}`);
            return role ? RACI_ROLE_LABEL[role] : "";
          },
        })),
      ],
    });
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = csvName(project.name, "responsibilities-raci");
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={base}>{project.name}</Link> / <Link to={`${base}/team`}>Team</Link></p>
          <h1 className="nx-h1">Responsibilities (RACI)</h1>
          <p className="nx-lede">See who does the work, owns the outcome, gives input, and stays informed.</p>
        </div>
      </div>
      <ProjectTabs projectId={projectId} />
      <section className="nx-card nx-raci" ref={panel} aria-labelledby="nx-raci-title">
        <div className="nx-raci-head">
          <h2 id="nx-raci-title" className="nx-card-head-title">Responsibility matrix</h2>
          <div className="nx-head-tools">
            {canEdit && rows.length > 0 && (
              <button type="button" className="nx-btn nx-btn-lime" disabled={pending !== null} onClick={() => {
                setEditing(!editing);
                setMessage("");
                setError("");
              }}>{editing ? "View chart" : "Edit assignments"}</button>
            )}
            {typeof document !== "undefined" && document.fullscreenEnabled &&
              <button type="button" className="nx-btn" onClick={toggleFullScreen}>{fullScreen ? "Exit full screen" : "Full screen"}</button>}
            <button type="button" className="nx-btn" onClick={exportMatrix} disabled={!rows.length || pending !== null}>Export CSV</button>
          </div>
        </div>
        <ul className="nx-raci-legend" aria-label="Role key">
          {ROLES.map((role) => <li key={role}><span className="nx-pill nx-pill-neutral">{role}</span> {RACI_ROLE_LABEL[role]}</li>)}
        </ul>
        {editing && <p className="nx-raci-save nx-muted" role="status">{pending ? "Saving assignment…" : message || "Assignments save as you change them."}</p>}
        {error && <p className="nx-warn" role="alert">{error}</p>}
        {rows.length === 0 ? (
          <p className="nx-muted">Add a phase or milestone in <Link to={`${base}/timeline`}>Timeline</Link> to start assigning responsibilities.</p>
        ) : (
          <div className="nx-table-wrap nx-raci-scroll" role="region" aria-label="Scrollable responsibility matrix" tabIndex={0}>
            <table className="nx-raci-table">
              <caption className="nx-sr-only">Project responsibilities by work item and person</caption>
              <thead>
                <tr>
                  <th scope="col">{rowHeadLabel(rows)}</th>
                  {people.map((person) => (
                    <th scope="col" key={person.key}>
                      {person.name}
                      {(person.role || person.kind === "stakeholder") && <span className="nx-muted">{[person.role, person.kind === "stakeholder" && "Stakeholder"].filter(Boolean).join(" · ")}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const warnings = editing ? rowWarnings(
                    people.map((person) => cells.get(`${row.id}|${person.key}`)).filter((role): role is RaciRole => role !== undefined),
                  ) : [];
                  return (
                    <tr key={row.id}>
                      <th scope="row">
                        {row.title}
                        <span className="nx-muted">{row.type}</span>
                        {warnings.length > 0 && <span className="nx-raci-warning">{warnings.map((warning) => ROW_WARNING_TEXT[warning]).join(" · ")}</span>}
                      </th>
                      {people.map((person) => {
                        const key = `${row.id}|${person.key}`;
                        const role = cells.get(key);
                        return (
                          <td key={person.key}>
                            {canEdit && editing ? (
                              <select className="nx-input nx-raci-role" data-role={role} value={role ?? ""}
                                aria-label={`${row.title}: ${person.name}`} aria-busy={pending === key}
                                aria-disabled={pending !== null}
                                onChange={(event) => change(row.id, person.key, (event.target.value || null) as RaciRole | null)}>
                                <option value="">Unassigned</option>
                                {ROLES.map((value) => <option key={value} value={value}>{value} · {RACI_ROLE_LABEL[value]}</option>)}
                              </select>
                            ) : role ? <span className="nx-raci-badge" data-role={role}>{role}<span className="nx-sr-only"> {RACI_ROLE_LABEL[role]}</span></span> : <span className="nx-muted"><span aria-hidden="true">—</span><span className="nx-sr-only">Unassigned</span></span>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
