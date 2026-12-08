import type { MyTodayData } from "../lib/api";

export type MyTask = MyTodayData["tasks"][number];
export type DueState = { kind: "late" | "today" | "soon"; label: string };

/** YYYY-MM-DD for a date in the viewer's own clock. */
export function localISODate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.UTC(+fromISO.slice(0, 4), +fromISO.slice(5, 7) - 1, +fromISO.slice(8, 10));
  const b = Date.UTC(+toISO.slice(0, 4), +toISO.slice(5, 7) - 1, +toISO.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** "2 days late", "Today", "Tomorrow", "In 3 days". Null for undated tasks. */
export function dueState(dueDate: string | null, todayISO: string): DueState | null {
  if (!dueDate) return null;
  const diff = daysBetween(todayISO, dueDate.slice(0, 10));
  if (diff < 0) {
    const n = -diff;
    return { kind: "late", label: `${n} ${n === 1 ? "day" : "days"} late` };
  }
  if (diff === 0) return { kind: "today", label: "Today" };
  if (diff === 1) return { kind: "soon", label: "Tomorrow" };
  return { kind: "soon", label: `In ${diff} days` };
}

/**
 * Home's "Today" list: open tasks that are late or due today, latest-first
 * lateness at the top, then the rest of today's. Done tasks never show.
 */
export function todayList(tasks: MyTask[], todayISO: string): MyTask[] {
  return tasks
    .filter((t) => t.status !== "done" && t.due_date && t.due_date.slice(0, 10) <= todayISO)
    .sort((a, b) => (a.due_date! < b.due_date! ? -1 : a.due_date! > b.due_date! ? 1 : a.title.localeCompare(b.title)));
}

/** Open tasks due in the next `days` days after today, for the all-caught-up state. */
export function comingUpCount(tasks: MyTask[], todayISO: string, days = 7): number {
  return tasks.filter((t) => {
    if (t.status === "done" || !t.due_date) return false;
    const diff = daysBetween(todayISO, t.due_date.slice(0, 10));
    return diff > 0 && diff <= days;
  }).length;
}

/** First word of the display name, else nothing (we never guess from an email). */
export function firstName(displayName: string | null | undefined): string | null {
  const first = displayName?.trim().split(/\s+/)[0];
  return first || null;
}
