// Pure logic for the Today screen: who a task is "mine" for, which bucket it
// falls in, and which one task to suggest starting with. Kept out of the page
// so it can be unit tested without rendering anything.
import { fmtDay } from "./format";

export type TodayTask = {
  id: string;
  title: string;
  status: "not_started" | "in_progress" | "blocked" | "done";
  owner_name: string | null;
  // R6: the member reference, when the owner is a real person.
  owner_user_id?: string | null;
  due_date: string | null; // YYYY-MM-DD
  start_date?: string | null; // YYYY-MM-DD (R4: payload parity with due_date)
  project_id: string;
  project_name: string;
  project_stage: string;
};

export type TodayBuckets = {
  overdue: TodayTask[];
  today: TodayTask[];
  starting: TodayTask[];
  week: TodayTask[];
  later: TodayTask[];
  waiting: TodayTask[];
};

/** YYYY-MM-DD for a Date in the viewer's own timezone. */
export function localDateKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return localDateKey(new Date(y, m - 1, d + n));
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * "Mine and unassigned": the owner field is free text, so a task counts as the
 * viewer's when it has no owner, or the owner matches their display name, their
 * full email, or the part of their email before the @.
 */
/**
 * R6 (§2.8): the shared "mine" resolver. Under the legacy resolution the
 * string-matching above is the rule. Under member_first, "mine" is exact
 * — owner_user_id IS the viewer — and the silent unassigned merge
 * retires: a task whose text names you but was never matched to you no
 * longer counts as yours, and unassigned work no longer folds into the
 * Mine view. The mapping preview in People is the remedy for the text.
 */
export function isMineResolved(
  task: Pick<TodayTask, "owner_name" | "owner_user_id">,
  user: { id?: string | null; email: string; display_name?: string | null },
  resolution: "legacy" | "member_first",
): boolean {
  if (resolution === "member_first") {
    return !!user.id && task.owner_user_id != null && task.owner_user_id === user.id;
  }
  return isMineOrUnassigned(task, user);
}

export function isMineOrUnassigned(task: Pick<TodayTask, "owner_name">, user: { email: string; display_name?: string | null }): boolean {
  const owner = (task.owner_name ?? "").trim();
  if (!owner) return true;
  const o = norm(owner);
  const names = [user.display_name ?? "", user.email, user.email.split("@")[0]].map(norm).filter(Boolean);
  if (names.includes(o)) return true;
  // First name only ("Karissa") also counts when it is the display name's first word.
  const first = norm((user.display_name ?? "").split(/\s+/)[0] ?? "");
  return first.length > 0 && o === first;
}

/**
 * Sort and bucket open tasks against the viewer's local "today" key.
 * R4 (plan §3.4 S5): one task lands in one group, by this precedence —
 * blocked → overdue → due today → starting today → this week → later.
 * "Starting today" is a start_date that IS today on a task not already
 * claimed by an earlier group; overdue is computed from due dates only
 * (S6) — a passed start date never makes a task overdue. A future-start
 * task with no due date stays in Later (its row shows "Starts Dec 12").
 */
export function bucketTasks(tasks: TodayTask[], todayKey: string): TodayBuckets {
  const weekEnd = addDays(todayKey, 7);
  const out: TodayBuckets = { overdue: [], today: [], starting: [], week: [], later: [], waiting: [] };
  for (const t of tasks) {
    if (t.status === "done") continue;
    if (t.status === "blocked") { out.waiting.push(t); continue; }
    if (t.due_date && t.due_date < todayKey) { out.overdue.push(t); continue; }
    if (t.due_date && t.due_date === todayKey) { out.today.push(t); continue; }
    if (t.start_date && t.start_date === todayKey) { out.starting.push(t); continue; }
    if (!t.due_date) { out.later.push(t); continue; }
    if (t.due_date <= weekEnd) out.week.push(t);
    else out.later.push(t);
  }
  const byDue = (a: TodayTask, b: TodayTask) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.title.localeCompare(b.title);
  out.overdue.sort(byDue); out.today.sort(byDue); out.starting.sort(byDue); out.week.sort(byDue); out.later.sort(byDue); out.waiting.sort(byDue);
  return out;
}

/** The one task to suggest: oldest overdue, else first due today, else first blocked. */
export function startHere(b: TodayBuckets): { task: TodayTask; reason: "overdue" | "today" | "blocked" } | null {
  if (b.overdue[0]) return { task: b.overdue[0], reason: "overdue" };
  if (b.today[0]) return { task: b.today[0], reason: "today" };
  if (b.waiting[0]) return { task: b.waiting[0], reason: "blocked" };
  return null;
}

/** How many days past due (1 = yesterday). */
export function daysLate(dueKey: string, todayKey: string): number {
  const [y1, m1, d1] = dueKey.split("-").map(Number);
  const [y2, m2, d2] = todayKey.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function greeting(hour: number): string {
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/**
 * v174: which project the Today "Jump back in" card points at -- the most
 * recently active open project. When no open project has recorded activity
 * yet, the fallback is the member's FIRST project (earliest created), not
 * the newest: the card is a way back to where work started, and a brand-new
 * empty project must not outrank one with real activity just because it was
 * created later. Returns null when there are no open projects.
 */
export function pickJumpProject<T extends { created_at: string; last_activity_at?: string | null; closed_at?: string | null }>(projects: T[]): T | null {
  const open = projects.filter((p) => !p.closed_at);
  if (!open.length) return null;
  const active = open.filter((p) => p.last_activity_at);
  if (active.length) {
    return [...active].sort((a, b) => (a.last_activity_at! < b.last_activity_at! ? 1 : a.last_activity_at! > b.last_activity_at! ? -1 : 0))[0];
  }
  return [...open].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0))[0];
}

/** Count tasks finished on the viewer's local calendar day. */
export function closedToday(done: { updated_at: string }[], todayKey: string): number {
  return done.filter((d) => localDateKey(new Date(d.updated_at)) === todayKey).length;
}

export function wrapUpNote(closed: number, movingTomorrow: number, blocked: number): string {
  const parts = [`Closed ${closed} ${closed === 1 ? "item" : "items"} today.`];
  if (movingTomorrow > 0) parts.push(`${movingTomorrow} moving to tomorrow.`);
  if (blocked > 0) parts.push(`${blocked} waiting on others.`);
  return parts.join(" ");
}

/** v163, Egg 5: working after 10 PM local earns the wrap-up note a line. */
export function isAfterHours(now: Date): boolean {
  return now.getHours() >= 22;
}

/**
 * v163, Egg 4 (Weekend mode): Friday at or after 3 PM local, with nothing
 * still open that is due before Monday -- overdue work counts as due, and
 * so does anything dated over the weekend; undated work has no due date
 * to break the line. The page additionally requires some sign of a week
 * actually worked (tasks on the list, or something closed today) so an
 * empty account doesn't get told its weekend started.
 */
export function weekendMode(now: Date, tasks: TodayTask[]): boolean {
  if (now.getDay() !== 5 || now.getHours() < 15) return false;
  const mondayKey = addDays(localDateKey(now), 3);
  return !tasks.some((t) => t.status !== "done" && !!t.due_date && t.due_date < mondayKey);
}

// --- v185 (redesign Phase 2): Waiting on you + the honest headline ------

/** The shape of one open decision request in the portfolio payload
 *  (mirrors api.ts's PortfolioDecision, kept local so this module stays
 *  dependency-light and unit-testable). */
export type WaitingDecision = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  deadline: string | null;
  createdAt: string;
  recipients: string[];
};

/** Soonest needed-by first; undated decisions last; ties go to the one
 *  that has waited longest (oldest first). */
export function sortWaitingDecisions<T extends { deadline: string | null; createdAt: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const da = a.deadline ?? "9999-12-31";
    const db = b.deadline ?? "9999-12-31";
    if (da !== db) return da < db ? -1 : 1;
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  });
}

export type TodayHeadline = {
  headline: string;
  evidence: string;
  action: { label: string; href: string } | null;
};

/**
 * The honest headline (Phase 0 T-F2/T-F3): the greeting's slot, filled
 * with the most pressing true thing, one muted evidence line under it,
 * and the screen's one lime action pointing at that thing. Priority:
 * waiting decisions (soonest needed-by) → overdue tasks → due today →
 * blocked → a clear day. Every clause is computed from the same counts
 * the panels show, so the headline can never disagree with the page.
 */
export function todayHeadline(input: {
  waiting: WaitingDecision[];
  overdueCount: number;
  dueTodayCount: number;
  blockedCount: number;
  nextTaskDue: string | null;
  weekend: boolean;
}): TodayHeadline {
  const { waiting, overdueCount, dueTodayCount, blockedCount, nextTaskDue, weekend } = input;
  const overdueClause = overdueCount > 0 ? `${overdueCount} ${overdueCount === 1 ? "task is" : "tasks are"} overdue` : "Nothing is overdue";
  const weekendClause = weekend ? " Weekend mode: nothing due until Monday." : "";
  const top = waiting[0];
  if (top) {
    const needed = top.deadline
      ? `${top.projectName}'s decision is needed by ${fmtDay(top.deadline)}. `
      : `${top.projectName}'s decision has no date set. `;
    const dueClause = dueTodayCount > 0
      ? `${dueTodayCount} ${dueTodayCount === 1 ? "task is" : "tasks are"} due today.`
      : nextTaskDue
        ? `No task is due before ${fmtDay(nextTaskDue)}.`
        : "No dated tasks are coming up.";
    return {
      headline: `${waiting.length} ${waiting.length === 1 ? "decision is" : "decisions are"} waiting on you`,
      evidence: `${needed}${overdueClause === "Nothing is overdue" ? "Nothing is overdue" : overdueClause}, and ${dueClause.charAt(0).toLowerCase()}${dueClause.slice(1)}${weekendClause}`,
      action: {
        label: /charter/i.test(top.title) ? "Review the charter decision" : "Review the decision",
        href: `/app/projects/${top.projectId}?tab=decisions`,
      },
    };
  }
  if (overdueCount > 0) {
    return {
      headline: `${overdueCount} ${overdueCount === 1 ? "task is" : "tasks are"} overdue`,
      evidence: `${dueTodayCount > 0 ? `${dueTodayCount} more due today. ` : ""}${blockedCount > 0 ? `${blockedCount} waiting on others. ` : ""}Start with the oldest below.${weekendClause}`,
      action: { label: "See the overdue tasks", href: "#today-tasks" },
    };
  }
  if (dueTodayCount > 0) {
    return {
      headline: `${dueTodayCount} ${dueTodayCount === 1 ? "task is" : "tasks are"} due today`,
      evidence: `Nothing is overdue.${blockedCount > 0 ? ` ${blockedCount} waiting on others.` : ""}${weekendClause}`,
      action: { label: "See today's tasks", href: "#today-tasks" },
    };
  }
  if (blockedCount > 0) {
    return {
      headline: `${blockedCount} ${blockedCount === 1 ? "task is" : "tasks are"} waiting on others`,
      evidence: `Nothing is overdue, and nothing is due today.${weekendClause}`,
      action: { label: "See the blocked tasks", href: "#today-tasks" },
    };
  }
  return {
    headline: "Your day is clear",
    evidence: `Nothing is overdue, nothing is due today, and nothing is waiting on you.${nextTaskDue ? ` Next task due ${fmtDay(nextTaskDue)}.` : ""}${weekendClause}`,
    action: { label: "See what's coming up", href: "#today-tasks" },
  };
}
