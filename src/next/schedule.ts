// Schedule maths for the timeline (mockup U5): day arithmetic, the critical
// path, and the "what if this slips?" preview. Pure, zone-free (works on
// YYYY-MM-DD day keys only), and finish-to-start links only, which is the
// one kind of dependency the app records.

export type SchedTask = { id: string; title: string; start_date: string | null; due_date: string | null; status: string };
export type SchedLink = { task_id: string; depends_on_task_id: string };

const DAY = 86_400_000;
const toN = (key: string) => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / DAY;
const toKey = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

export function addDays(key: string, days: number): string {
  return toKey(toN(key.slice(0, 10)) + days);
}
export function daysFrom(a: string, b: string): number {
  return toN(b.slice(0, 10)) - toN(a.slice(0, 10));
}

/** A task's span, or null when it has no due date. A missing start means a one-day task. */
export function span(t: SchedTask): { start: string; end: string } | null {
  if (!t.due_date) return null;
  const end = t.due_date.slice(0, 10);
  const start = t.start_date && t.start_date.slice(0, 10) <= end ? t.start_date.slice(0, 10) : end;
  return { start, end };
}

/** Earliest start and latest end across dated tasks (and extra dates), or null when nothing is dated. */
export function dateWindow(tasks: SchedTask[], extra: string[] = []): { start: string; end: string } | null {
  const keys: string[] = [...extra.map((k) => k.slice(0, 10))];
  for (const t of tasks) { const s = span(t); if (s) keys.push(s.start, s.end); }
  if (keys.length === 0) return null;
  keys.sort();
  return { start: keys[0], end: keys[keys.length - 1] };
}

/**
 * Critical path: dated, unfinished tasks with no slack. Slack is how many
 * days a task's end could slip before it pushes the project's last date,
 * through the finish-to-start chain of tasks that depend on it.
 */
export function criticalPath(tasks: SchedTask[], links: SchedLink[]): { critical: Set<string>; slack: Map<string, number> } {
  const dated = new Map<string, { start: number; end: number }>();
  for (const t of tasks) {
    if (t.status === "done") continue;
    const s = span(t);
    if (s) dated.set(t.id, { start: toN(s.start), end: toN(s.end) });
  }
  const slack = new Map<string, number>();
  if (dated.size === 0) return { critical: new Set(), slack };
  const projectEnd = Math.max(...[...dated.values()].map((d) => d.end));

  const successors = new Map<string, string[]>();
  for (const l of links) {
    if (!dated.has(l.task_id) || !dated.has(l.depends_on_task_id)) continue;
    const list = successors.get(l.depends_on_task_id) ?? [];
    list.push(l.task_id);
    successors.set(l.depends_on_task_id, list);
  }

  // Latest finish = min over successors of (their latest start - 1), else project end.
  const latestFinish = new Map<string, number>();
  const visiting = new Set<string>();
  const lf = (id: string): number => {
    const known = latestFinish.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return projectEnd; // a loop in the data: treat as unconstrained
    visiting.add(id);
    let value = projectEnd;
    for (const s of successors.get(id) ?? []) {
      const d = dated.get(s)!;
      const latestStart = lf(s) - (d.end - d.start);
      value = Math.min(value, latestStart - 1);
    }
    visiting.delete(id);
    latestFinish.set(id, value);
    return value;
  };

  const critical = new Set<string>();
  for (const [id, d] of dated) {
    const s = Math.max(0, lf(id) - d.end);
    slack.set(id, s);
    if (s === 0) critical.add(id);
  }
  return { critical, slack };
}

export type Move = { id: string; title: string; fromStart: string; fromEnd: string; toStart: string; toEnd: string };

/**
 * What moves if `taskId` slips by `days`: the task itself, then every task
 * downstream whose start would now come on or before something it waits on.
 * Each moved task keeps its length. Nothing is saved; this is a preview.
 */
export function slipPreview(tasks: SchedTask[], links: SchedLink[], taskId: string, days: number): Move[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const first = byId.get(taskId);
  const firstSpan = first && span(first);
  if (!first || !firstSpan || days === 0) return [];

  const next = new Map<string, { start: string; end: string }>();
  next.set(taskId, { start: addDays(firstSpan.start, days), end: addDays(firstSpan.end, days) });

  const successors = new Map<string, string[]>();
  for (const l of links) {
    const list = successors.get(l.depends_on_task_id) ?? [];
    list.push(l.task_id);
    successors.set(l.depends_on_task_id, list);
  }
  const predecessors = new Map<string, string[]>();
  for (const l of links) {
    const list = predecessors.get(l.task_id) ?? [];
    list.push(l.depends_on_task_id);
    predecessors.set(l.task_id, list);
  }

  const queue = [...(successors.get(taskId) ?? [])];
  let guard = 0;
  while (queue.length && guard++ < 10_000) {
    const id = queue.shift()!;
    const t = byId.get(id);
    const s = t && span(t);
    if (!t || !s || t.status === "done") continue;
    const current = next.get(id) ?? s;
    let mustStartAfter: string | null = null;
    for (const p of predecessors.get(id) ?? []) {
      const pt = byId.get(p);
      const pEnd = next.get(p)?.end ?? (pt && span(pt)?.end);
      if (pEnd && (!mustStartAfter || pEnd > mustStartAfter)) mustStartAfter = pEnd;
    }
    if (mustStartAfter && current.start <= mustStartAfter) {
      const shift = daysFrom(current.start, mustStartAfter) + 1;
      next.set(id, { start: addDays(current.start, shift), end: addDays(current.end, shift) });
      queue.push(...(successors.get(id) ?? []));
    }
  }

  const moves: Move[] = [];
  for (const [id, to] of next) {
    const t = byId.get(id)!;
    const from = span(t)!;
    if (from.start === to.start && from.end === to.end) continue;
    moves.push({ id, title: t.title, fromStart: from.start, fromEnd: from.end, toStart: to.start, toEnd: to.end });
  }
  return moves;
}
