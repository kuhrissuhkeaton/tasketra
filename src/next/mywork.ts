// My work (mockups OptionB_Today, U7_Mobile): your own open tasks, grouped
// by when they need you, and how your week looks. Pure, so it can be tested
// without rendering.
import { bucketTasks, closedToday, isMineResolved } from "../lib/today";
import { addDays, daysFrom } from "./schedule";
import { fmtHours, weekdaysIn, workdays } from "./workload";
import type { TimeOff } from "../lib/api";
import type { MyTask } from "./today";

type Viewer = { id?: string | null; email: string; display_name?: string | null };
type Resolution = "legacy" | "member_first";

/**
 * Yours: the owner is you. Unlike the old Today screen, tasks with no owner
 * are NOT folded in. They are counted separately so nothing hides.
 */
export function isMyTask(t: Pick<MyTask, "owner_name" | "owner_user_id">, viewer: Viewer, resolution: Resolution): boolean {
  if (!(t.owner_name ?? "").trim() && !t.owner_user_id) return false;
  return isMineResolved(t, viewer, resolution);
}

export type MyWorkGroups = {
  late: MyTask[];
  today: MyTask[];
  week: MyTask[];
  waiting: MyTask[];
  later: MyTask[];
  /** Open tasks in your projects that nobody owns yet. */
  unowned: number;
};

export function myWork(tasks: MyTask[], viewer: Viewer, resolution: Resolution, todayKey: string): MyWorkGroups {
  const open = tasks.filter((t) => t.status !== "done");
  const mine = open.filter((t) => isMyTask(t, viewer, resolution));
  const b = bucketTasks(mine as any, todayKey) as unknown as Record<string, MyTask[]>;
  return {
    late: b.overdue,
    // A task that starts today belongs with today's work.
    today: [...b.today, ...b.starting],
    week: b.week,
    waiting: b.waiting,
    later: b.later,
    unowned: open.filter((t) => !(t.owner_name ?? "").trim() && !t.owner_user_id).length,
  };
}

/** Tasks finished today across your projects (the server does not say who). */
export function doneToday(recentlyDone: { updated_at: string }[], todayKey: string): number {
  return closedToday(recentlyDone, todayKey);
}

const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const DAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export type WeekDay = { key: string; short: string; long: string; count: number; hours: number; isToday: boolean; isPast: boolean; off: boolean };

/** Monday to Friday of this week; on a weekend, of the week ahead. */
export function workWeek(todayKey: string): string[] {
  const dow = new Date(`${todayKey}T00:00:00Z`).getUTCDay(); // 0 Sun .. 6 Sat
  const monday = dow === 0 ? addDays(todayKey, 1) : dow === 6 ? addDays(todayKey, 2) : addDays(todayKey, 1 - dow);
  return [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
}

const norm = (v: string) => v.trim().toLowerCase();

/** The names your account may have recorded you under: display name, first name, email, or its first part. */
function myNames(viewer: Viewer): Set<string> {
  const out = new Set<string>();
  const add = (v: string | null | undefined) => { if (v && v.trim()) out.add(norm(v)); };
  add(viewer.display_name);
  add(viewer.display_name?.trim().split(/\s+/)[0]);
  add(viewer.email);
  add(viewer.email.split("@")[0]);
  return out;
}

/**
 * Your weekdays off: holidays (time off for everyone) and the entries your
 * account recorded under your own name on Workload.
 */
export function myDaysOff(timeOff: TimeOff[] | null | undefined, viewer: Viewer): Set<string> {
  const names = myNames(viewer);
  const out = new Set<string>();
  for (const t of timeOff ?? []) {
    if (t.person !== null && !names.has(norm(t.person))) continue;
    for (const d of weekdaysIn(t.startDate, t.endDate)) out.add(d);
  }
  return out;
}

/**
 * Hours of work per day, the way Workload counts them: a task's hours are
 * split evenly over its weekdays from its start (or today) to its due day.
 * Late work needs you now, so its hours land on today (on a weekend, on
 * Monday), or your next working day if that is a day off. Days off get no
 * hours unless every day of a task is off. Tasks with no hours or no due
 * date add nothing.
 */
export function hoursByDay(mine: MyTask[], todayKey: string, off: Set<string> = new Set()): Map<string, number> {
  const week = workWeek(todayKey);
  const start = week.includes(todayKey) ? todayKey : week[0];
  const first = week.find((d) => d >= start && !off.has(d)) ?? start;
  const out = new Map<string, number>();
  const add = (d: string, h: number) => out.set(d, (out.get(d) ?? 0) + h);
  for (const t of mine) {
    const effort = t.effort_hours ?? null;
    const due = t.due_date?.slice(0, 10) ?? null;
    if (t.status === "done" || effort === null || !due) continue;
    if (due < first) { add(first, effort); continue; }
    const start = t.start_date?.slice(0, 10);
    const from = start && start > first ? start : first;
    const open = workdays(from > due ? due : from, due);
    const working = open.filter((d) => !off.has(d));
    const days = working.length ? working : open; // every day off: the work still lands where it was due
    for (const d of days) add(d, effort / days.length);
  }
  return out;
}

/** How many of your open tasks fall due on each workday this week, and the hours of work on it. */
export function weekStrip(mine: MyTask[], todayKey: string, off: Set<string> = new Set()): WeekDay[] {
  const hours = hoursByDay(mine, todayKey, off);
  return workWeek(todayKey).map((key, i) => ({
    key,
    short: DAY_SHORT[i],
    long: DAY_LONG[i],
    count: mine.filter((t) => t.status !== "done" && t.due_date?.slice(0, 10) === key).length,
    hours: Math.round((hours.get(key) ?? 0) * 10) / 10,
    isToday: key === todayKey,
    isPast: daysFrom(todayKey, key) < 0,
    off: off.has(key),
  }));
}

/** Open tasks of yours with no hours recorded yet. */
export function unestimated(mine: MyTask[]): number {
  return mine.filter((t) => t.status !== "done" && (t.effort_hours ?? null) === null).length;
}

/**
 * "Thursday is your heaviest day this week: 2 tasks due, about 6h of work."
 * With hours recorded, the heaviest day is the one with the most hours;
 * without, the one with the most tasks due. Only days still ahead count.
 */
/** "You are off on Thursday and Friday. Your hours are spread over your other days." */
export function offNote(days: WeekDay[]): string | null {
  const off = days.filter((d) => d.off && !d.isPast).map((d) => d.long);
  if (off.length === 0) return null;
  const list = off.length === 1 ? off[0] : `${off.slice(0, -1).join(", ")} and ${off[off.length - 1]}`;
  return `You are off on ${list}. Your hours are spread over your other days.`;
}

export function busiestNote(days: WeekDay[]): string | null {
  const ahead = days.filter((d) => !d.isPast);
  const byHours = ahead.some((d) => d.hours > 0);
  let best: WeekDay | null = null;
  for (const d of ahead) {
    const v = byHours ? d.hours : d.count;
    if (v > 0 && (!best || v > (byHours ? best.hours : best.count))) best = d;
  }
  if (!best) return null;
  const parts = [best.count > 0 ? `${best.count} ${best.count === 1 ? "task" : "tasks"} due` : null, best.hours > 0 ? `about ${fmtHours(best.hours)} of work` : null].filter(Boolean);
  return `${best.isToday ? "Today" : best.long} is your heaviest day this week: ${parts.join(", ")}.`;
}
