import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type PortfolioProjectSummary, type Project, type ProjectStage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { NEXT_BASE } from "../nav";
import { PROJECTS_CHANGED, STAGE_LABEL, healthWords, progressPercent, progressWords, projectHref } from "../project";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { fmtDay } from "../../lib/format";

/** Projects: every project with its stage, health and progress, and one way to start a new one. */
export default function Projects() {
  useDocumentTitle("Projects");
  const { user } = useAuth();
  const [projects, setProjects] = useState<PortfolioProjectSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [params, setParams] = useSearchParams();
  const board = params.get("view") === "board";
  const selectedHealth = params.get("health") ?? "";
  const healthFilter = HEALTH_FILTERS.find(([key]) => key === selectedHealth)?.[0] ?? "";
  const setViewParam = (key: "view" | "health", value: string) => setParams((previous) => {
    const next = new URLSearchParams(previous);
    if (value) next.set(key, value);
    else next.delete(key);
    return next;
  }, { replace: true });

  function load() {
    setFailed(false);
    setProjects(null);
    api.getPortfolio().then((d) => setProjects(d.projects)).catch(() => setFailed(true));
  }
  const [deletedKey, setDeletedKey] = useState(0);
  useEffect(load, []);
  // A project brought back from somewhere else (the Undo after deleting one).
  useEffect(() => {
    const again = () => { load(); setDeletedKey((k) => k + 1); };
    window.addEventListener(PROJECTS_CHANGED, again);
    return () => window.removeEventListener(PROJECTS_CHANGED, again);
  }, []);

  const paused = user?.plan === "paused";
  const allOpen = (projects ?? []).filter((project) => !project.closed_at);
  const open = allOpen.filter((project) => !healthFilter || project.health === healthFilter);
  const closed = healthFilter ? [] : (projects ?? []).filter((project) => project.closed_at);

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">Projects</p>
          <h1 className="nx-h1">Projects</h1>
        </div>
        {!paused && projects && (
          <div className="nx-help-actions">
            <Link to={`${NEXT_BASE}/projects/import`} className="nx-btn nx-btn-outline">Import CSV</Link>
            {projects.length > 0 && <Link to={`${NEXT_BASE}/projects/new`} className="nx-btn nx-btn-primary">New project</Link>}
          </div>
        )}
      </div>

      {failed && <LoadError what="your projects" onRetry={load} />}
      {!failed && !projects && <Loading label="Loading your projects" />}
      {projects && projects.length === 0 && <FirstProject paused={paused} />}
      {projects && projects.length > 0 && (
        <>
          <section className="nx-card nx-card-pad nx-project-health" aria-label="Portfolio health">
            <p><strong>{allOpen.length}</strong> active</p>
            {HEALTH_FILTERS.map(([key, label]) => (
              <p key={key}><strong>{allOpen.filter((project) => project.health === key).length}</strong> {label.toLowerCase()}</p>
            ))}
          </section>
          <div className="nx-project-controls">
            <div className="nx-seg" role="group" aria-label="Projects view">
              <button type="button" className="nx-seg-btn" aria-pressed={!board} onClick={() => setViewParam("view", "")}>List</button>
              <button type="button" className="nx-seg-btn" aria-pressed={board} onClick={() => setViewParam("view", "board")}>Board</button>
            </div>
            <div className="nx-daily-project">
              <label htmlFor="nx-project-health">Health</label>
              <select id="nx-project-health" className="nx-input" value={healthFilter}
                onChange={(event) => setViewParam("health", event.target.value)}>
                <option value="">All health statuses</option>
                {HEALTH_FILTERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </div>
          </div>
          {open.length + closed.length === 0 ? (
            <p className="nx-card nx-card-pad" role="status">No projects match this health filter.</p>
          ) : board ? <ProjectBoard open={open} closed={closed} /> : (
            <>
              {open.length > 0 && <ProjectList projects={open} label="Open projects" />}
              {closed.length > 0 && (
                <>
                  <h2 className="nx-section-title">Closed</h2>
                  <ProjectList projects={closed} label="Closed projects" />
                </>
              )}
            </>
          )}
        </>
      )}
      {!failed && <RecentlyDeleted key={deletedKey} paused={paused} onRestored={load} />}
    </>
  );
}

const HEALTH_FILTERS = [["on_track", "On track"], ["at_risk", "At risk"], ["off_track", "Off track"]] as const;
const BOARD_STAGES: readonly ProjectStage[] = ["initiate", "plan", "execute", "close"];

function ProjectBoard({ open, closed }: { open: PortfolioProjectSummary[]; closed: PortfolioProjectSummary[] }) {
  return (
    <div className="nx-project-board" aria-label="Project board">
      {BOARD_STAGES.map((stage) => {
        const items = open.filter((project) => project.stage === stage);
        return (
          <section className="nx-project-lane" key={stage} aria-labelledby={`nx-project-lane-${stage}`}>
            <h2 id={`nx-project-lane-${stage}`}>{STAGE_LABEL[stage]} <span className="nx-count">{items.length}</span></h2>
            {items.length > 0 ? <ProjectList projects={items} label={`${STAGE_LABEL[stage]} projects`} /> : <p className="nx-muted">No projects</p>}
          </section>
        );
      })}
      {closed.length > 0 && (
        <section className="nx-project-lane" aria-labelledby="nx-project-lane-closed">
          <h2 id="nx-project-lane-closed">Closed <span className="nx-count">{closed.length}</span></h2>
          <ProjectList projects={closed} label="Closed projects" />
        </section>
      )}
    </div>
  );
}

function ProjectList({ projects, label }: { projects: PortfolioProjectSummary[]; label: string }) {
  return (
    <ul className="nx-card nx-list" aria-label={label}>
      {projects.map((p) => {
        const health = p.closed_at ? null : healthWords(p.health);
        const pct = progressPercent(p);
        return (
          <li key={p.id} className="nx-row nx-row-project">
            <div className="nx-row-main">
              <Link className="nx-row-title" to={projectHref(p.id)} title={p.name}>{p.name}</Link>
              <div className="nx-row-sub">
                {p.closed_at ? "Closed" : `Stage: ${STAGE_LABEL[p.stage] ?? "Initiate"}`} · {progressWords(p)}
                {p.overdueTasks > 0 && ` · ${p.overdueTasks} late`}
              </div>
            </div>
            <div className="nx-mini-progress" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
            {health && <span className={`nx-pill nx-pill-${health.kind}`}>{health.label}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** R5: a first visit offers one clear way in. */
function FirstProject({ paused }: { paused: boolean }) {
  return (
    <section className="nx-card nx-empty">
      <p className="nx-empty-title">Let us get your first project going</p>
      {paused ? (
        <p>Your account is paused, so new projects cannot be added until you subscribe.</p>
      ) : (
        <>
          <p>Start from a template: the stages and tasks for your kind of work are drawn for you. Takes about 5 minutes. No training needed.</p>
          <Link to={`${NEXT_BASE}/projects/new`} className="nx-btn nx-btn-primary">Start from a template</Link>
        </>
      )}
    </section>
  );
}

/** Deleted projects, with a way back. Shown only when there are some. */
function RecentlyDeleted({ paused, onRestored }: { paused: boolean; onRestored: () => void }) {
  const toast = useToast();
  const [deleted, setDeleted] = useState<Project[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.resolve().then(() => api.listDeletedProjects()).then((r) => setDeleted(r.projects)).catch(() => setDeleted([]));
  }, []);
  if (deleted.length === 0) return null;

  async function restore(p: Project) {
    setBusyId(p.id);
    setError(null);
    try {
      await api.restoreProject(p.id);
      setDeleted((list) => list.filter((x) => x.id !== p.id));
      toast.show({ title: "Project restored", detail: `${p.name} is back with everything in it.` });
      onRestored();
    } catch {
      setError(`We couldn't restore ${p.name}. Try again in a moment.`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <h2 className="nx-section-title">Recently deleted</h2>
      <p className="nx-muted nx-deleted-note">Deleted projects keep everything in them. Restore one to bring it all back.</p>
      {error && <p className="nx-error" role="alert">{error}</p>}
      <ul className="nx-card nx-list" aria-label="Recently deleted projects">
        {deleted.map((p) => (
          <li key={p.id} className="nx-row nx-trash-row">
            <div className="nx-row-main">
              <span className="nx-row-title nx-trash-title">{p.name}</span>
              {p.deleted_at && <div className="nx-row-sub">Deleted {fmtDay(p.deleted_at.slice(0, 10))}</div>}
            </div>
            {!paused && (
              <button type="button" className="nx-btn nx-btn-outline" disabled={busyId === p.id} onClick={() => restore(p)} aria-label={`Restore project ${p.name}`}>
                {busyId === p.id ? "Restoring..." : "Restore"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
