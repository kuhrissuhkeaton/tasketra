// Shared project wording and links for the new app. Pure, so it is tested
// without a browser.
import type { PortfolioProjectSummary, ProjectStage, StageData } from "../lib/api";
import { HEALTH_LABEL, type HealthValue } from "../lib/healthLabels";
import { NEXT_BASE } from "./nav";

// The five steps drawn in the mockups. "Do" is the server's "execute"
// stage; "Track" is not a stage of its own but runs alongside the others.
export type RailStep = { key: ProjectStage | "track"; label: string; state: "done" | "current" | "next" | "later" | "ongoing" };

const ORDER: ProjectStage[] = ["initiate", "plan", "execute", "close"];
export { STAGE_LABEL } from "./stageLabels";

export const RAIL_STATE_LABEL: Record<RailStep["state"], string> = {
  done: "Done",
  current: "In progress",
  next: "Up next",
  later: "Later",
  ongoing: "Runs throughout",
};

export function stageRail(stage: ProjectStage, closed = false): RailStep[] {
  const at = ORDER.indexOf(stage);
  const stateFor = (i: number): RailStep["state"] => {
    if (closed || i < at) return "done";
    if (i === at) return "current";
    if (i === at + 1) return "next";
    return "later";
  };
  return [
    { key: "initiate", label: "Initiate", state: stateFor(0) },
    { key: "plan", label: "Plan", state: stateFor(1) },
    { key: "execute", label: "Do", state: stateFor(2) },
    { key: "track", label: "Track", state: closed ? "done" : "ongoing" },
    { key: "close", label: "Close", state: stateFor(3) },
  ];
}

/** The stage after this one, or null at Close. */
export function nextStage(stage: ProjectStage): ProjectStage | null {
  const i = ORDER.indexOf(stage);
  return i >= 0 && i < ORDER.length - 1 ? ORDER[i + 1] : null;
}

export function healthWords(health: HealthValue | null | undefined): { label: string; kind: "ok" | "soon" | "late" } | null {
  if (!health) return null;
  return { label: HEALTH_LABEL[health], kind: health === "on_track" ? "ok" : health === "at_risk" ? "soon" : "late" };
}

/** "18 of 62 tasks done", or a plain "No tasks yet". */
export function progressWords(p: Pick<PortfolioProjectSummary, "doneTasks" | "totalTasks">): string {
  if (!p.totalTasks) return "No tasks yet";
  return `${p.doneTasks} of ${p.totalTasks} ${p.totalTasks === 1 ? "task" : "tasks"} done`;
}

export function progressPercent(p: Pick<PortfolioProjectSummary, "doneTasks" | "totalTasks">): number {
  return p.totalTasks ? Math.round((p.doneTasks / p.totalTasks) * 100) : 0;
}

// Project areas already rebuilt in the new app. Anything else opens the
// same area of the current app until its new screen exists.
// The current app's "roadmap" tab is the new Timeline.
const NEW_AREAS: Record<string, string> = {
  home: "", tasks: "tasks", timeline: "timeline", roadmap: "timeline", report: "status",
  risks: "risks", issues: "risks?show=issues", assumptions: "risks?show=assumptions", decisions: "risks?show=decisions",
  budget: "budget", meetings: "meetings", charter: "charter",
  stakeholders: "team", dependencies: "risks?show=dependencies",
  okrs: "charter", documents: "",
  quality: "risks/quality", compliance: "older", raci: "team/raci", procurement: "older", comms: "team/communications",
  closure: "close", lessons: "older", trash: "trash", export: "decision-record",
  connections: "settings#nx-ps-webhook-card",
  templates: "settings#nx-ps-tpl-card",
  // v251: the classic "Project settings" tab. People are on Team; workload,
  // name and delete have their own new pages. Size and the change board stay
  // saved on the server but are not offered (change requests are read-only now).
  team: "team",
};

export function projectHref(projectId: string, area = "home"): string {
  const to = NEW_AREAS[area];
  if (to !== undefined) return to ? `${NEXT_BASE}/projects/${projectId}/${to}` : `${NEXT_BASE}/projects/${projectId}`;
  return `/app/projects/${projectId}?tab=${encodeURIComponent(area)}`;
}

/** Where a classic project address (`?tab=…&highlight=…`) lives in the new
 *  app, or null while that area is still classic-only. A highlighted task
 *  opens straight to it. */
export function newProjectHref(projectId: string, area = "home", highlight: string | null = null): string | null {
  if (!projectId || NEW_AREAS[area] === undefined) return null;
  if (area === "tasks" && highlight) return taskHref(projectId, highlight);
  return projectHref(projectId, area);
}

export function taskHref(projectId: string, taskId: string): string {
  return `${NEXT_BASE}/projects/${projectId}/tasks/${taskId}`;
}

/** Checklist item state in words, so the tick is never the only signal. */
export const CHECK_STATE_LABEL: Record<StageData["checklist"]["items"][number]["status"], string> = {
  done: "Done",
  partial: "Started",
  todo: "To do",
};

/** Sent when a project comes back from somewhere else (the Undo after deleting one), so the Projects page reloads. */
export const PROJECTS_CHANGED = "nx-projects-changed";
