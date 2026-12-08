import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type PortfolioProjectSummary } from "../lib/api";
import { useDocumentTitle } from "../lib/documentTitle";
import { NEXT_BASE } from "./nav";
import { LoadError, Loading } from "./states";

/**
 * A top-level menu item that lives inside a project (Timeline, Risks and
 * decisions): pick which open project to open it for.
 */
export function ProjectPicker({ title, area }: { title: string; area: string }) {
  useDocumentTitle(title);
  const [projects, setProjects] = useState<PortfolioProjectSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    api.getPortfolio().then((d) => setProjects(d.projects.filter((p) => !p.closed_at))).catch(() => setFailed(true));
  };
  useEffect(load, []);
  return (
    <>
      <div className="nx-page-head"><div><p className="nx-crumb">{title}</p><h1 className="nx-h1">{title}</h1></div></div>
      {failed && <LoadError what="your projects" onRetry={load} />}
      {!failed && !projects && <Loading label="Loading your projects" />}
      {projects && projects.length === 0 && (
        <section className="nx-card nx-empty">
          <p className="nx-empty-title">No open projects yet</p>
          <p>Start a project, then come back here.</p>
          <Link to={`${NEXT_BASE}/projects/new`} className="nx-btn nx-btn-primary">Start from a template</Link>
        </section>
      )}
      {projects && projects.length > 0 && (
        <ul className="nx-card nx-list" aria-label="Choose a project">
          {projects.map((p) => (
            <li key={p.id} className="nx-row">
              <div className="nx-row-main"><Link className="nx-row-title" to={`${NEXT_BASE}/projects/${p.id}/${area}`}>{p.name}</Link></div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
