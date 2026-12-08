// Workload (mockups R1, R10): who has room before you assign more. Two
// views of the same open tasks: hours planned against each person's weekly
// capacity (when tasks carry effort estimates), and a plain count of tasks
// due per week. Pure, zone-free.
import type { TimeOff, WorkloadCapacity, WorkloadTask } from "../lib/api";
import { fmtDay } from "../lib/format";
import { addDays } from "./schedule";

export const UNASSIGNED = "Unassigned";
export type Week = { start: string; end: string; label: string };
export type PersonRow = { owner: string; weeks: number[]; late: number; undated: number; later: number; total: number };

/** The four weeks the server's window covers, each Sunday to Saturday. */
export function workloadWeeks(windowStart: string): Week[] {
  return [0, 1, 2, 3].map((i) => {
    const start = addDays(windowStart, i * 7);
    return { start, end: addDays(start, 6), label: `Week of ${fmtDay(start, { year: false })}` };
  });
}

/** One row per owner (busiest first), and the tasks no one owns yet. */
export function workloadGrid(tasks: WorkloadTask[], windowStart: string, todayKey: string, projectId?: string) {
  const weeks = workloadWeeks(windowStart);
  const rows = new Map<string, PersonRow>();
  const unassigned = new Map<string, { projectId: string; projectName: string; count: number }>();
  for (const t of tasks) {
    if (projectId && t.projectId !== projectId) continue;
    if (t.owner === UNASSIGNED) {
      const u = unassigned.get(t.projectId) ?? { projectId: t.projectId, projectName: t.projectName, count: 0 };
      u.count++;
      unassigned.set(t.projectId, u);
      continue;
    }
    const row = rows.get(t.owner) ?? { owner: t.owner, weeks: [0, 0, 0, 0], late: 0, undated: 0, later: 0, total: 0 };
    row.total++;
    const due = t.dueDate?.slice(0, 10) ?? null;
    if (!due) row.undated++;
    else if (due < todayKey) row.late++;
    else {
      const w = weeks.findIndex((wk) => due >= wk.start && due <= wk.end);
      if (w >= 0) row.weeks[w]++;
      else row.later++;
    }
    rows.set(t.owner, row);
  }
  const people = [...rows.values()].sort((a, b) => b.late - a.late || sum(b.weeks) - sum(a.weeks) || a.owner.localeCompare(b.owner));
  const noOwner = [...unassigned.values()].sort((a, b) => b.count - a.count || a.projectName.localeCompare(b.projectName));
  return { weeks, people, noOwner, noOwnerCount: noOwner.reduce((n, u) => n + u.count, 0) };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** How full a week looks, for the shading. Words carry the same meaning. */
export function load(count: number): "none" | "light" | "busy" | "heavy" {
  if (count === 0) return "none";
  if (count <= 2) return "light";
  if (count <= 4) return "busy";
  return "heavy";
}

/** "Busiest: Week of Dec 13 (5 due)" for a person, or null when nothing is due in the window. */
export function busiest(row: PersonRow, weeks: Week[]): string | null {
  const max = Math.max(...row.weeks);
  if (max === 0) return null;
  const i = row.weeks.indexOf(max);
  return `${weeks[i].label} (${max} due)`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

// ---------------------------------------------------------------------------
// Hours against capacity (mockup R1)

const nameKey = (name: string) => name.trim().toLowerCase();

/** Each person's weekly hours, looked up by name without case or outer spaces. */
export function capacityMap(list: WorkloadCapacity[] | undefined): Map<string, number> {
  return new Map((list ?? []).map((c) => [nameKey(c.person), c.hoursPerWeek]));
}
export function capacityOf(map: Map<string, number>, owner: string): number | null {
  return map.get(nameKey(owner)) ?? null;
}

function weekday(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Monday-to-Friday days from start to end, inclusive. A task open only on a weekend counts on its due day. */
export function workdays(start: string, end: string): string[] {
  const days: string[] = [];
  for (let k = start; k <= end && days.length < 400; k = addDays(k, 1)) {
    const w = weekday(k);
    if (w !== 0 && w !== 6) days.push(k);
  }
  return days.length ? days : [end];
}

// ---------------------------------------------------------------------------
// Time off and holidays

/** Every weekday, Monday to Friday, inside a time-off range. */
export function weekdaysIn(start: string, end: string): string[] {
  const out: string[] = [];
  for (let k = start; k <= end && out.length < 400; k = addDays(k, 1)) {
    const w = weekday(k);
    if (w !== 0 && w !== 6) out.push(k);
  }
  return out;
}

/** The weekdays one person is away: their own time off plus every holiday. */
export function daysOffFor(owner: string, timeOff: TimeOff[] | undefined): Set<string> {
  const me = nameKey(owner);
  const out = new Set<string>();
  for (const t of timeOff ?? []) {
    if (t.person !== null && nameKey(t.person) !== me) continue;
    for (const d of weekdaysIn(t.startDate, t.endDate)) out.add(d);
  }
  return out;
}

/** Holiday weekdays (time off for everyone) inside a week. */
export function holidaysIn(week: { start: string; end: string }, timeOff: TimeOff[] | undefined): string[] {
  const out = new Set<string>();
  for (const t of timeOff ?? []) {
    if (t.person !== null) continue;
    for (const d of weekdaysIn(t.startDate, t.endDate)) if (d >= week.start && d <= week.end) out.add(d);
  }
  return [...out].sort();
}

export type HoursTask = { id: string; title: string; projectId: string; projectName: string; effort: number; perWeek: number[] };
export type HoursRow = {
  owner: string;
  /** Hours a week, as set. */
  capacity: number | null;
  /** Hours available each week: capacity less days off and holidays (a fifth of a week per weekday). */
  weekCapacity: (number | null)[];
  /** Weekdays off in each week, holidays included. */
  daysOff: number[];
  /** Hours planned in each of the four weeks. */
  weeks: number[];
  /** Hours on tasks already past their date. */
  late: number;
  /** Hours on tasks with no date. */
  undated: number;
  /** Open tasks nobody has estimated yet (not counted in any hours). */
  unestimated: number;
  open: number;
  tasks: HoursTask[];
};

/**
 * Hours per person per week: each estimated task's hours spread evenly over
 * the weekdays it is open (from its start, or today if that is later, to its
 * due date), skipping the owner's days off and holidays. Each week's
 * capacity drops by a fifth for every weekday off. Late and undated work is
 * totalled on its own.
 */
export function hoursGrid(tasks: WorkloadTask[], windowStart: string, todayKey: string, capacity: Map<string, number>, projectId?: string, timeOff?: TimeOff[]) {
  const weeks = workloadWeeks(windowStart);
  const rows = new Map<string, HoursRow>();
  const offBy = new Map<string, Set<string>>();
  let noOwnerHours = 0;
  for (const t of tasks) {
    if (projectId && t.projectId !== projectId) continue;
    const effort = t.effortHours ?? null;
    if (t.owner === UNASSIGNED) { noOwnerHours += effort ?? 0; continue; }
    let off = offBy.get(t.owner);
    if (!off) { off = daysOffFor(t.owner, timeOff); offBy.set(t.owner, off); }
    let row = rows.get(t.owner);
    if (!row) {
      const cap = capacityOf(capacity, t.owner);
      const daysOff = weeks.map((wk) => [...off!].filter((d) => d >= wk.start && d <= wk.end).length);
      row = {
        owner: t.owner, capacity: cap, daysOff,
        weekCapacity: daysOff.map((n) => (cap === null ? null : Math.round(cap * Math.max(0, 5 - n) / 5 * 10) / 10)),
        weeks: [0, 0, 0, 0], late: 0, undated: 0, unestimated: 0, open: 0, tasks: [],
      };
      rows.set(t.owner, row);
    }
    row.open++;
    if (effort === null) { row.unestimated++; continue; }
    const due = t.dueDate?.slice(0, 10) ?? null;
    if (!due) { row.undated += effort; continue; }
    if (due < todayKey) { row.late += effort; continue; }
    const start = t.startDate?.slice(0, 10);
    const from = start && start > todayKey ? start : todayKey;
    const open = workdays(from > due ? due : from, due);
    const working = open.filter((d) => !off.has(d));
    const days = working.length ? working : open; // all days off: the work still lands where it was due
    const per = effort / days.length;
    const perWeek = [0, 0, 0, 0];
    for (const d of days) {
      const w = weeks.findIndex((wk) => d >= wk.start && d <= wk.end);
      if (w >= 0) perWeek[w] += per;
    }
    perWeek.forEach((h, i) => { row.weeks[i] += h; });
    if (t.id) row.tasks.push({ id: t.id, title: t.title ?? "Task", projectId: t.projectId, projectName: t.projectName, effort, perWeek });
  }
  const people = [...rows.values()].sort((a, b) => worstRatio(b) - worstRatio(a) || a.owner.localeCompare(b.owner));
  return { weeks, people, noOwnerHours };
}

function worstRatio(r: HoursRow): number {
  let worst = 0;
  r.weeks.forEach((h, i) => {
    const c = r.weekCapacity[i];
    const ratio = c === null ? (h > 0 ? 0.5 : 0) : c > 0 ? h / c : h > 0 ? 2 : 0;
    worst = Math.max(worst, ratio);
  });
  return worst;
}

/** "32h", "7.5h": hours to one decimal place, never "7.0h". */
export function fmtHours(n: number): string {
  const r = Math.round(n * 10) / 10;
  return `${Number.isInteger(r) ? r : r.toFixed(1)}h`;
}

/** How a week looks for one person, in words first. The shading only repeats the words. */
export function fit(hours: number, capacity: number | null): { kind: "none" | "light" | "busy" | "over" | "open"; label: string; note: string } {
  const h = Math.round(hours * 10) / 10;
  if (capacity === null) {
    return { kind: h > 0 ? "open" : "none", label: fmtHours(h), note: h > 0 ? "planned" : "nothing planned" };
  }
  const free = Math.round((capacity - h) * 10) / 10;
  const label = `${fmtHours(h)} of ${fmtHours(capacity)}`;
  if (free < 0) return { kind: "over", label, note: `Over by ${fmtHours(-free)}` };
  const note = `${fmtHours(free)} free`;
  if (h === 0) return { kind: "none", label, note };
  return { kind: h >= capacity * 0.8 ? "busy" : "light", label, note };
}

export type Suggestion = {
  owner: string; week: Week; over: number;
  task: HoursTask; hours: number;
  to: string; toFree: number;
};

/**
 * One way to ease the first week someone is over capacity: a task of theirs
 * that sits wholly in that week, moved to the person with the most room that
 * week who can take all of it. Null when nobody is over, or nothing fits.
 */
export function suggestFix(people: HoursRow[], weeks: Week[]): Suggestion | null {
  for (let w = 0; w < weeks.length; w++) {
    for (const row of people) {
      const cap = row.weekCapacity[w];
      if (cap === null || row.weeks[w] <= cap) continue;
      const over = row.weeks[w] - cap;
      const others = people
        .filter((p) => p !== row && p.weekCapacity[w] !== null)
        .map((p) => ({ owner: p.owner, free: (p.weekCapacity[w] as number) - p.weeks[w] }))
        .filter((p) => p.free > 0)
        .sort((a, b) => b.free - a.free || a.owner.localeCompare(b.owner));
      if (!others.length) continue;
      const room = others[0];
      const movable = row.tasks
        .filter((t) => t.perWeek[w] > 0 && t.perWeek.every((h, i) => i === w || h === 0) && t.effort <= room.free)
        .sort((a, b) => b.effort - a.effort || a.title.localeCompare(b.title));
      if (movable.length) {
        return { owner: row.owner, week: weeks[w], over, task: movable[0], hours: movable[0].effort, to: room.owner, toFree: room.free };
      }
    }
  }
  return null;
}
