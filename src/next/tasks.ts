// Task wording and grouping for the new app. Pure.
import type { RoadmapItem, Task } from "../lib/api";

export const STATUS_ORDER: Task["status"][] = ["not_started", "in_progress", "blocked", "done"];
export const STATUS_LABEL: Record<Task["status"], string> = {
  not_started: "To do",
  in_progress: "Doing",
  blocked: "Blocked",
  done: "Done",
};
export const STATUS_PILL: Record<Task["status"], string> = {
  not_started: "neutral",
  in_progress: "today",
  blocked: "late",
  done: "ok",
};

export type TaskGroup = { id: string; title: string; tasks: Task[] };

/**
 * Top-level tasks grouped by the phase they belong to, phases in date
 * order, then anything with no phase. Subtasks (steps) stay with their
 * parent and are not listed at the top level.
 */
export function groupByPhase(tasks: Task[], items: RoadmapItem[]): TaskGroup[] {
  const phases = items
    .filter((i) => i.type === "phase")
    .sort((a, b) => (a.start_date ?? "9999").localeCompare(b.start_date ?? "9999") || a.title.localeCompare(b.title));
  const top = tasks.filter((t) => !t.parent_task_id);
  const byDue = (a: Task, b: Task) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.title.localeCompare(b.title);
  const groups: TaskGroup[] = phases
    .map((p) => ({ id: p.id, title: p.title, tasks: top.filter((t) => t.roadmap_item_id === p.id).sort(byDue) }))
    .filter((g) => g.tasks.length > 0);
  const known = new Set(phases.map((p) => p.id));
  const loose = top.filter((t) => !t.roadmap_item_id || !known.has(t.roadmap_item_id)).sort(byDue);
  if (loose.length) groups.push({ id: "none", title: phases.length ? "Not in a phase" : "Tasks", tasks: loose });
  return groups;
}

export function stepsOf(tasks: Task[], parentId: string): Task[] {
  return tasks.filter((t) => t.parent_task_id === parentId).sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
}

/** "Monday, Dec 14, 2026" for a day key, zone-free. */
export function longDay(key: string | null): string | null {
  if (!key) return null;
  const k = key.slice(0, 10);
  const d = new Date(`${k}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getUTCDay()];
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return `${weekday}, ${month} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/**
 * Tasks this one could wait on: other main tasks, not already linked, and
 * not one that already waits on this task, directly or down a chain (that
 * would make a loop where neither can start). Sorted by title.
 */
export function waitCandidates(
  tasks: Pick<Task, "id" | "title" | "parent_task_id">[],
  links: { task_id: string; depends_on_task_id: string }[],
  taskId: string,
): Pick<Task, "id" | "title" | "parent_task_id">[] {
  const already = new Set(links.filter((l) => l.task_id === taskId).map((l) => l.depends_on_task_id));
  // Everything that waits on taskId, however far down the chain.
  const downstream = new Set<string>();
  const queue = [taskId];
  while (queue.length) {
    const cur = queue.pop()!;
    for (const l of links) {
      if (l.depends_on_task_id === cur && !downstream.has(l.task_id)) { downstream.add(l.task_id); queue.push(l.task_id); }
    }
  }
  return tasks
    .filter((t) => !t.parent_task_id && t.id !== taskId && !already.has(t.id) && !downstream.has(t.id))
    .sort((a, b) => a.title.localeCompare(b.title));
}
