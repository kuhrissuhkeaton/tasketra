import { createElement, type SVGProps } from "react";

/**
 * Nav icons -- the bold, lime-swatch treatment Karissa picked (Option C)
 * from the "Icons or Not" mock-up comparing the sidebar with and without
 * icons. Replaces NavDot everywhere it was used: the global Workspace
 * group in AppSidebar and every project-scoped side-tab in ProjectHome
 * (SECONDARY_NAV_GROUPS + Trash). Deliberately does NOT touch the primary
 * pill-bar tabs at the top of a project (Home/Roadmap/Tasks/RAID/Budget/
 * Meetings) -- those were never part of the no-icons discussion and stay
 * text-only pills as before.
 *
 * Each glyph is a simple original monoline shape (no external icon
 * library), drawn on a 20x20 grid to read clearly at the small size the
 * sidebar uses. Shapes are plain SVG primitives rather than raw path
 * strings so nothing here needs dangerouslySetInnerHTML.
 */

export type NavIconName =
  | "home"
  | "roadmap"
  | "tasks"
  | "budget"
  | "meetings"
  | "dashboard"
  | "today"
  | "resources"
  | "whatsnew"
  | "account"
  | "billing"
  | "waitlist"
  | "feedback"
  | "community"
  | "legal"
  | "founding"
  | "issues"
  | "risks"
  | "assumptions"
  | "dependencies"
  | "quality"
  | "compliance"
  | "okrs"
  | "charter"
  | "stakeholders"
  | "raci"
  | "decisions"
  | "team"
  | "procurement"
  | "comms"
  | "closure"
  | "documents"
  | "report"
  | "templates"
  | "export"
  | "connections"
  | "snapshot"
  | "email"
  | "sync"
  | "console"
  | "menu"
  | "trash"
  | "help"
  | "tour"
  | "signout";

type Shape = { tag: "path" | "rect" | "circle"; attrs: SVGProps<SVGElement> };

const SHAPES: Record<NavIconName, Shape[]> = {
  home: [
    { tag: "path", attrs: { d: "M3.5 9.8 10 3.8l6.5 6" } },
    { tag: "path", attrs: { d: "M5.6 8.6v7.6h8.8V8.6" } },
  ],
  roadmap: [
    { tag: "path", attrs: { d: "M3.2 16.8c4.5-9.5 9.3-4.2 13.6-10.3" } },
    { tag: "circle", attrs: { cx: 3.2, cy: 16.8, r: 1.4 } },
    { tag: "circle", attrs: { cx: 10, cy: 10.4, r: 1.4 } },
    { tag: "circle", attrs: { cx: 16.8, cy: 6.5, r: 1.4 } },
  ],
  tasks: [
    { tag: "path", attrs: { d: "M2.8 5.2 3.9 6.3 6 3.9" } },
    { tag: "path", attrs: { d: "M8.2 5.2h9" } },
    { tag: "path", attrs: { d: "M2.8 10.4l1.1 1.1L6 9.1" } },
    { tag: "path", attrs: { d: "M8.2 10.4h9" } },
    { tag: "path", attrs: { d: "M2.8 15.6l1.1 1.1L6 14.3" } },
    { tag: "path", attrs: { d: "M8.2 15.6h9" } },
  ],
  budget: [
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 7 } },
    { tag: "path", attrs: { d: "M10 5.8v8.4" } },
    { tag: "path", attrs: { d: "M12.4 7.4c-.6-.6-1.4-.9-2.4-.9-1.3 0-2.3.8-2.3 1.8 0 2.4 4.7 1.3 4.7 3.5 0 1-1 1.8-2.4 1.8-1 0-1.9-.4-2.5-1" } },
  ],
  meetings: [
    { tag: "rect", attrs: { x: 3, y: 4.8, width: 14, height: 12, rx: 1.6 } },
    { tag: "path", attrs: { d: "M3 8.6h14" } },
    { tag: "path", attrs: { d: "M6.8 3v3.2" } },
    { tag: "path", attrs: { d: "M13.2 3v3.2" } },
  ],
  dashboard: [
    { tag: "rect", attrs: { x: 3, y: 3, width: 6, height: 6, rx: 1.5 } },
    { tag: "rect", attrs: { x: 11, y: 3, width: 6, height: 6, rx: 1.5 } },
    { tag: "rect", attrs: { x: 3, y: 11, width: 6, height: 6, rx: 1.5 } },
    { tag: "rect", attrs: { x: 11, y: 11, width: 6, height: 6, rx: 1.5 } },
  ],
  today: [
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 7 } },
    { tag: "path", attrs: { d: "M6.8 10.2l2.2 2.2 4.2-4.6" } },
  ],
  resources: [
    { tag: "path", attrs: { d: "M10 6c-1.4-1-3.4-1.5-5.5-1.5-.6 0-1 .4-1 1v9c0 .6.4 1 1 1 2.1 0 4.1.5 5.5 1.5m0-11c1.4-1 3.4-1.5 5.5-1.5.6 0 1 .4 1 1v9c0 .6-.4 1-1 1-2.1 0-4.1.5-5.5 1.5m0-11v11" } },
  ],
  whatsnew: [
    { tag: "path", attrs: { d: "M6 8.5a4 4 0 0 1 8 0c0 3 1 4 1 4H5s1-1 1-4Z" } },
    { tag: "path", attrs: { d: "M8.5 15.3a1.5 1.5 0 0 0 3 0" } },
  ],
  account: [
    { tag: "circle", attrs: { cx: 10, cy: 7.3, r: 3 } },
    { tag: "path", attrs: { d: "M4 17c0-3 2.7-5 6-5s6 2 6 5" } },
  ],
  billing: [
    { tag: "rect", attrs: { x: 3, y: 5.5, width: 14, height: 9.5, rx: 1.5 } },
    { tag: "path", attrs: { d: "M3 8.8h14" } },
    { tag: "path", attrs: { d: "M6 12h3" } },
  ],
  waitlist: [
    { tag: "path", attrs: { d: "M4 5.5h8M4 10h8M4 14.5h5" } },
    { tag: "path", attrs: { d: "M14.5 13l1.4 1.4L19 11" } },
  ],
  feedback: [
    { tag: "path", attrs: { d: "M4 5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-3.5 3v-3H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" } },
  ],
  community: [
    { tag: "circle", attrs: { cx: 7.5, cy: 7.5, r: 2.5 } },
    { tag: "path", attrs: { d: "M2.8 16c0-2.6 2-4.2 4.7-4.2s4.7 1.6 4.7 4.2" } },
    { tag: "circle", attrs: { cx: 14, cy: 8.5, r: 2 } },
    { tag: "path", attrs: { d: "M13.5 12.3c2.4 0 3.9 1.3 3.9 3.5" } },
  ],
  legal: [
    { tag: "path", attrs: { d: "M6 3h6l3.5 3.5V16.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" } },
    { tag: "path", attrs: { d: "M7.5 10h5M7.5 13h5" } },
  ],
  founding: [
    { tag: "path", attrs: { d: "M10 3.5l1.9 4 4.4.6-3.2 3.1.8 4.3L10 13.4l-3.9 2.1.8-4.3-3.2-3.1 4.4-.6Z" } },
  ],
  issues: [
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 7 } },
    { tag: "path", attrs: { d: "M10 6.5v4.3" } },
    { tag: "path", attrs: { d: "M10 13.6v.01" } },
  ],
  risks: [
    { tag: "path", attrs: { d: "M10 3.3 17.3 15.8H2.7Z" } },
    { tag: "path", attrs: { d: "M10 8.2v3.2" } },
    { tag: "path", attrs: { d: "M10 13.7v.01" } },
  ],
  assumptions: [
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 7 } },
    { tag: "path", attrs: { d: "M7.8 7.8a2.2 2.2 0 1 1 3.7 1.6c-.9.8-1.5 1.3-1.5 2.4" } },
    { tag: "path", attrs: { d: "M10 14.3v.01" } },
  ],
  dependencies: [
    { tag: "circle", attrs: { cx: 4.8, cy: 10, r: 2.6 } },
    { tag: "circle", attrs: { cx: 15.2, cy: 10, r: 2.6 } },
    { tag: "path", attrs: { d: "M7.7 10h4.6" } },
    { tag: "path", attrs: { d: "M10.6 7.6 13 10 10.6 12.4" } },
  ],
  quality: [
    { tag: "path", attrs: { d: "M16.5 10 13.25 15.63 6.75 15.63 3.5 10 6.75 4.37 13.25 4.37Z" } },
    { tag: "path", attrs: { d: "M7 10.3 9.2 12.5 13.3 8" } },
  ],
  compliance: [
    { tag: "path", attrs: { d: "M10 3.2 15.5 5.1v4.3c0 4-2.3 6.6-5.5 7.7-3.2-1.1-5.5-3.7-5.5-7.7V5.1Z" } },
    { tag: "path", attrs: { d: "M7.2 10.3 9.3 12.4 13 8.2" } },
  ],
  charter: [
    { tag: "path", attrs: { d: "M5.5 3h6.2L15 6.3V16a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" } },
    { tag: "path", attrs: { d: "M11.5 3v3.5H15" } },
    { tag: "path", attrs: { d: "M7 10h6M7 12.8h4" } },
  ],
  okrs: [
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 6.5 } },
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 3.8 } },
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 1 } },
  ],
  stakeholders: [
    { tag: "circle", attrs: { cx: 7, cy: 7.2, r: 2.5 } },
    { tag: "circle", attrs: { cx: 14, cy: 8.7, r: 2.1 } },
    { tag: "path", attrs: { d: "M2.5 17c0-2.7 2-4.4 4.5-4.4s4.5 1.7 4.5 4.4" } },
    { tag: "path", attrs: { d: "M11.7 17c.2-1.9 1.6-3.2 3.5-3.2 1.6 0 3 .8 3.4 2.3" } },
  ],
  raci: [
    { tag: "rect", attrs: { x: 3, y: 3.5, width: 14, height: 13, rx: 1.5 } },
    { tag: "path", attrs: { d: "M3 8h14" } },
    { tag: "path", attrs: { d: "M8 3.5v13" } },
    { tag: "path", attrs: { d: "M13 8v8.5" } },
  ],
  decisions: [
    { tag: "circle", attrs: { cx: 10, cy: 4.5, r: 1.3 } },
    { tag: "path", attrs: { d: "M10 6.2v2.8" } },
    { tag: "path", attrs: { d: "M10 9l-4.3 6.7" } },
    { tag: "path", attrs: { d: "M10 9l4.3 6.7" } },
  ],
  team: [
    { tag: "circle", attrs: { cx: 7, cy: 8, r: 2.3 } },
    { tag: "circle", attrs: { cx: 13, cy: 8, r: 2.3 } },
    { tag: "circle", attrs: { cx: 10, cy: 13.3, r: 2.3 } },
  ],
  procurement: [
    { tag: "path", attrs: { d: "M4 7.2 10 4l6 3.2v7a1 1 0 0 1-.6.9l-5 2.3a1 1 0 0 1-.8 0l-5-2.3A1 1 0 0 1 4 14.2Z" } },
    { tag: "path", attrs: { d: "M4 7.2 10 10l6-2.8" } },
    { tag: "path", attrs: { d: "M10 10v7.4" } },
  ],
  comms: [
    { tag: "path", attrs: { d: "M4 8 4 12 11 15 11 5Z" } },
    { tag: "path", attrs: { d: "M13.5 7 15.5 5.5" } },
    { tag: "path", attrs: { d: "M13.5 13 15.5 14.5" } },
  ],
  closure: [
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 7 } },
    { tag: "path", attrs: { d: "M6.5 10 9 12.5 13.5 7.5" } },
  ],
  documents: [
    { tag: "path", attrs: { d: "M6 3h6l3 3v11a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" } },
    { tag: "path", attrs: { d: "M12 3v3h3" } },
    { tag: "path", attrs: { d: "M7.5 11h5M7.5 14h5" } },
  ],
  report: [
    { tag: "path", attrs: { d: "M3 17h14" } },
    { tag: "path", attrs: { d: "M5.5 16V10.5" } },
    { tag: "path", attrs: { d: "M10 16V6" } },
    { tag: "path", attrs: { d: "M14.5 16V9" } },
  ],
  templates: [
    { tag: "path", attrs: { d: "M10 3l7 3.5-7 3.5-7-3.5Z" } },
    { tag: "path", attrs: { d: "M3 11l7 3.5 7-3.5" } },
    { tag: "path", attrs: { d: "M3 14.5l7 3.5 7-3.5" } },
  ],
  export: [
    { tag: "path", attrs: { d: "M10 3v9" } },
    { tag: "path", attrs: { d: "M6.5 6.5 10 3l3.5 3.5" } },
    { tag: "path", attrs: { d: "M4 12.5v3.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-3.5" } },
  ],
  connections: [
    { tag: "rect", attrs: { x: 3, y: 8.3, width: 8, height: 4.2, rx: 2.1, transform: "rotate(-35 7 10.4)" } },
    { tag: "rect", attrs: { x: 9, y: 6.3, width: 8, height: 4.2, rx: 2.1, transform: "rotate(-35 13 8.4)" } },
  ],
  snapshot: [
    { tag: "rect", attrs: { x: 3, y: 4.5, width: 14, height: 11.5, rx: 1.5 } },
    { tag: "circle", attrs: { cx: 7.3, cy: 8.3, r: 1.3 } },
    { tag: "path", attrs: { d: "M3.5 14.5 8 10.8l2.8 2.3 2.4-1.9 3.3 2.7" } },
  ],
  email: [
    { tag: "rect", attrs: { x: 2.8, y: 5, width: 14.4, height: 10.5, rx: 1.5 } },
    { tag: "path", attrs: { d: "M3.5 6.5 10 11l6.5-4.5" } },
  ],
  // v210: Weekly Sync gets its own glyph -- it was wearing the Decisions
  // icon (a copy-paste slip in AppSidebar), so the two rail entries read
  // as the same item. Two arcs with arrowheads: the refresh/sync read.
  sync: [
    { tag: "path", attrs: { d: "M10 3a7 7 0 0 1 6.9 5.8" } },
    { tag: "path", attrs: { d: "M13.3 8.8h3.6V5.2" } },
    { tag: "path", attrs: { d: "M10 17a7 7 0 0 1-6.9-5.8" } },
    { tag: "path", attrs: { d: "M6.7 11.2H3.1v3.6" } },
  ],
  // v210: Founder console gets its own glyph -- it was sharing the
  // Founding star with Founding members. A terminal window: prompt
  // chevron + cursor line.
  console: [
    { tag: "rect", attrs: { x: 3, y: 4, width: 14, height: 12, rx: 1.6 } },
    { tag: "path", attrs: { d: "M6.6 8.4 9 10l-2.4 1.6" } },
    { tag: "path", attrs: { d: "M11.4 13.4h2.8" } },
  ],
  menu: [
    { tag: "path", attrs: { d: "M3.5 5.8h13" } },
    { tag: "path", attrs: { d: "M3.5 10h13" } },
    { tag: "path", attrs: { d: "M3.5 14.2h13" } },
  ],
  trash: [
    { tag: "path", attrs: { d: "M4 6h12" } },
    { tag: "path", attrs: { d: "M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6" } },
    { tag: "path", attrs: { d: "M6 6l.8 10a1 1 0 0 0 1 .9h4.4a1 1 0 0 0 1-.9L14 6" } },
    { tag: "path", attrs: { d: "M9 9v5M11 9v5" } },
  ],
  help: [
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 7 } },
    { tag: "path", attrs: { d: "M7.6 7.4a2.5 2.5 0 1 1 3.3 2.4c-.7.3-.9.7-.9 1.5" } },
    { tag: "path", attrs: { d: "M10 14.6v.01" } },
  ],
  tour: [
    { tag: "circle", attrs: { cx: 10, cy: 10, r: 7 } },
    { tag: "path", attrs: { d: "M13.2 6.8l-1.7 4.5-4.5 1.7 1.7-4.5Z" } },
  ],
  signout: [
    { tag: "path", attrs: { d: "M8.5 4H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3.5" } },
    { tag: "path", attrs: { d: "M9.5 10H17" } },
    { tag: "path", attrs: { d: "M14.2 6.8 17.4 10l-3.2 3.2" } },
  ],
};

export function NavIcon({ name, active }: { name: NavIconName; active: boolean }) {
  return (
    <span className={active ? "nav-icon-wrap active" : "nav-icon-wrap"} aria-hidden="true">
      <svg viewBox="0 0 20 20" className="nav-icon-glyph">
        {(SHAPES[name] ?? []).map((shape, i) => createElement(shape.tag, { key: i, ...shape.attrs }))}
      </svg>
    </span>
  );
}
