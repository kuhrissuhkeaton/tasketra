import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type PortfolioProjectSummary } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { NEXT_BASE } from "../nav";
import { STAGE_LABEL, healthWords, progressPercent, progressWords, projectHref } from "../project";
import { LoadError, Loading } from "../states";

/** Projects: every project with its stage, health and progress, and one way to start a new one. */
export default function Projects() {
  useDocumentTitle("Projects");
  const { user } = useAuth();
  const [projects, setProjects] = useState<PortfolioProjectSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    setProjects(null);
    api.getPortfolio().then((d) => setProjects(d.projects)).catch(() => setFailed(true));
  }
  useEffect(load, []);

  const paused = user?.plan === "paused";
  const open = (projects ?? []).filter((p) => !p.closed_at);
  const closed = (projects ?? []).filter((p) => p.closed_at);

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">Projects</p>
          <h1 className="nx-h1">Projects</h1>
        </div>
        {!paused && projects && projects.length > 0 && (
          <Link to={`${NEXT_BASE}/projects/new`} className="nx-btn nx-btn-primary">New project</Link>
        )}
      </div>

      {failed && <LoadError what="your projects" onRetry={load} />}
      {!failed && !projects && <Loading label="Loading your projects" />}
      {projects && projects.length === 0 && <FirstProject paused={paused} />}
      {open.length > 0 && <ProjectList projects={open} label="Open projects" />}
      {closed.length > 0 && (
        <>
          <h2 className="nx-section-title">Closed</h2>
          <ProjectList projects={closed} label="Closed projects" />
        </>
      )}
    </>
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
