import { NavLink } from "react-router-dom";
import { NEXT_BASE } from "./nav";

/** The few places inside a project that the new app has so far. */
export function ProjectTabs({ projectId }: { projectId: string }) {
  const base = `${NEXT_BASE}/projects/${projectId}`;
  const cls = ({ isActive }: { isActive: boolean }) => `nx-subnav-link${isActive ? " nx-subnav-on" : ""}`;
  return (
    <nav className="nx-subnav" aria-label="Project">
      <NavLink to={base} end className={cls}>Overview</NavLink>
      <NavLink to={`${base}/charter`} className={cls}>Charter</NavLink>
      <NavLink to={`${base}/tasks`} className={cls}>Tasks</NavLink>
      <NavLink to={`${base}/timeline`} className={cls}>Timeline</NavLink>
      <NavLink to={`${base}/risks`} className={cls}>Risks</NavLink>
      <NavLink to={`${base}/budget`} className={cls}>Budget</NavLink>
      <NavLink to={`${base}/meetings`} className={cls}>Meetings</NavLink>
      <NavLink to={`${base}/status`} className={cls}>Status</NavLink>
      <NavLink to={`${base}/team`} className={cls}>Team</NavLink>
      <NavLink to={`${base}/close`} className={cls}>Close</NavLink>
    </nav>
  );
}
