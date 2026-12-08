// Me (mockups U7, R9, R10: the fourth phone tab): who you are, your week,
// what you did lately, and every other place in the app. Pure, so it can be
// tested without rendering.
import type { ActivityItem } from "../lib/api";
import { entityLabel } from "../lib/entityLabels";
import { dayKeyInZone, fmtDay } from "../lib/format";
import { addDays } from "./schedule";
import { projectHref } from "./project";

const ACTION_WORD: Record<ActivityItem["action"], string> = {
  created: "Added",
  updated: "Changed",
  deleted: "Deleted",
  restored: "Brought back",
};

/** "Added a risk", "Changed a task" */
export function activityVerb(it: Pick<ActivityItem, "action" | "entityType">): string {
  const thing = entityLabel(it.entityType).toLowerCase();
  const article = /^[aeiou]/.test(thing) ? "an" : "a";
  return `${ACTION_WORD[it.action] ?? "Changed"} ${article} ${thing}`;
}

// Where each kind of thing lives in a project. Kinds the new app does not
// show yet open the classic project page (projectHref does that).
const AREA: Record<string, string> = {
  task: "tasks", roadmap_item: "timeline", dependency: "timeline",
  risk: "risks", issue: "issues", assumption: "assumptions", decision: "decisions", decision_request: "decisions", decision_record: "decisions",
  meeting: "meetings", cost_entry: "budget", budget_line: "budget", status_update: "report", project: "home",
};

export function activityHref(it: Pick<ActivityItem, "projectId" | "entityType" | "action">): string {
  if (it.action === "deleted") return projectHref(it.projectId, "home");
  return projectHref(it.projectId, AREA[it.entityType] ?? it.entityType);
}

export type ActivityDay = { key: string; title: string; items: ActivityItem[] };

/** Your recent activity by day, newest first: Today, Yesterday, then dates. */
export function activityByDay(items: ActivityItem[], todayKey: string, days = 7, max = 25): ActivityDay[] {
  const since = addDays(todayKey, -(days - 1));
  const out: ActivityDay[] = [];
  let shown = 0;
  for (const it of items) {
    if (shown >= max) break;
    const key = dayKeyInZone(it.createdAt);
    if (key < since) continue;
    const last = out[out.length - 1];
    if (last && last.key === key) last.items.push(it);
    else out.push({ key, title: key === todayKey ? "Today" : key === addDays(todayKey, -1) ? "Yesterday" : fmtDay(key, { year: false }), items: [it] });
    shown++;
  }
  return out;
}

/** "You made 14 changes in 3 projects this week." */
export function activitySummary(days: ActivityDay[]): string {
  const all = days.flatMap((d) => d.items);
  if (all.length === 0) return "Nothing yet this week.";
  const projects = new Set(all.map((i) => i.projectId)).size;
  return `${all.length} ${all.length === 1 ? "change" : "changes"} in ${projects} ${projects === 1 ? "project" : "projects"} over the last 7 days.`;
}
