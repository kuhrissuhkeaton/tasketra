// The plan's big steps on the Timeline: phases, milestones and other dates
// (the project's roadmap items). Pure helpers, tested alone.
import type { RoadmapItem, RoadmapItemType } from "../lib/api";
import { fmtDay } from "../lib/format";

export const ITEM_TYPES: { key: RoadmapItemType; label: string; help: string }[] = [
  { key: "phase", label: "Phase", help: "A stretch of the project, with a start and an end. Tasks can belong to it." },
  { key: "milestone", label: "Milestone", help: "A day that matters, like a sign-off or a hand-over." },
  { key: "release", label: "Release", help: "The day something goes out to people." },
  { key: "event", label: "Event", help: "A meeting, launch or training day." },
  { key: "note", label: "Note", help: "Something to remember on the plan, with or without a date." },
];

export const ITEM_STATUSES: { key: RoadmapItem["status"]; label: string }[] = [
  { key: "not_started", label: "Not started" },
  { key: "in_progress", label: "In progress" },
  { key: "blocked", label: "Blocked" },
  { key: "done", label: "Done" },
];

export const typeLabel = (t: RoadmapItemType) => ITEM_TYPES.find((x) => x.key === t)?.label ?? "Item";
export const statusLabel = (s: RoadmapItem["status"]) => ITEM_STATUSES.find((x) => x.key === s)?.label ?? "Not started";

const day = (v: string | null) => (v ? v.slice(0, 10) : null);
const byDate = (a: RoadmapItem, b: RoadmapItem) =>
  (pointDate(a) ?? "9999").localeCompare(pointDate(b) ?? "9999") || a.title.localeCompare(b.title);

/** The one day a milestone, release or event is on: start_date, or end_date on older items. */
export function pointDate(i: Pick<RoadmapItem, "start_date" | "end_date">): string | null {
  return day(i.start_date) ?? day(i.end_date);
}

/** Phases by start, dated items by day, notes last. */
export function planSections(items: RoadmapItem[]) {
  const phases = items
    .filter((i) => i.type === "phase")
    .sort((a, b) => (day(a.start_date) ?? "9999").localeCompare(day(b.start_date) ?? "9999") || a.title.localeCompare(b.title));
  const dates = items.filter((i) => i.type === "milestone" || i.type === "release" || i.type === "event").sort(byDate);
  const notes = items.filter((i) => i.type === "note").sort(byDate);
  return { phases, dates, notes };
}

/** "Jan 5 to Feb 20, 2027", "From Jan 5, 2027", "Until Feb 20, 2027" or "No dates yet". */
export function phaseWhen(i: Pick<RoadmapItem, "start_date" | "end_date">): string {
  const s = day(i.start_date);
  const e = day(i.end_date);
  if (s && e) return s.slice(0, 4) === e.slice(0, 4) ? `${fmtDay(s, { year: false })} to ${fmtDay(e)}` : `${fmtDay(s)} to ${fmtDay(e)}`;
  if (s) return `From ${fmtDay(s)}`;
  if (e) return `Until ${fmtDay(e)}`;
  return "No dates yet";
}

export function itemWhen(i: RoadmapItem): string {
  if (i.type === "phase") return phaseWhen(i);
  const d = pointDate(i);
  return d ? fmtDay(d) : i.type === "note" ? "No date" : "No date yet";
}

/** "3 of 8 tasks done", or null for a phase with no tasks. */
export function phaseProgress(i: Pick<RoadmapItem, "task_total" | "task_done">): string | null {
  const total = Number(i.task_total ?? 0);
  if (!total) return null;
  return `${Number(i.task_done ?? 0)} of ${total} task${total === 1 ? "" : "s"} done`;
}

/** The row's second line, in words: when, status, progress, and the lane if it has its own. */
export function itemSub(i: RoadmapItem): string {
  return [
    itemWhen(i),
    i.type === "note" ? null : statusLabel(i.status),
    i.type === "phase" ? phaseProgress(i) : null,
    i.swimlane && i.swimlane !== "General" ? `Lane: ${i.swimlane}` : null,
  ].filter(Boolean).join(" · ");
}

/** A plain reason the dates can't be saved, or null when they can. */
export function datesProblem(type: RoadmapItemType, start: string, end: string): string | null {
  if (type === "phase" && start && end && end < start) return "The end date is before the start date. Choose an end on or after the start.";
  return null;
}

/** What to send for the dates: a phase keeps a range; anything else keeps one day, in start_date. */
export function datesToSend(type: RoadmapItemType, start: string, end: string): { startDate: string | null; endDate: string | null } {
  if (type === "phase") return { startDate: start || null, endDate: end || null };
  return { startDate: start || null, endDate: null };
}
