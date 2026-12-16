import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Project, type RoadmapItem, type Task, type TaskTaskLink } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay, todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { addDays, criticalPath, dateWindow, daysFrom, slipPreview, span, type Move } from "../schedule";
import { groupByPhase } from "../tasks";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { ProjectTabs } from "../ProjectTabs";
import { ProjectPicker } from "../ProjectPicker";
import { phaseWhen, phaseProgress, planSections, pointDate, statusLabel } from "../plan";
import { TimelinePlan } from "./TimelinePlan";

type Data = { project: Project; tasks: Task[]; items: RoadmapItem[]; links: TaskTaskLink[] };
type Scale = "weeks" | "months";
const PX_PER_DAY: Record<Scale, number> = { weeks: 16, months: 5 };
const SLIPS = [
  { days: 7, label: "one week" },
  { days: 14, label: "two weeks" },
  { days: 30, label: "a month" },
];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** /timeline: pick which project's timeline to open. */
export function TimelinePicker() {
  return <ProjectPicker title="Timeline" area="timeline" />;
}

/** One project's timeline (mockup U5): bars, milestones, today, the critical path and a what-if preview. */
type ScheduleChange = {
  id: string;
  fromStart: string | null;
  fromDue: string | null;
  toStart: string | null;
  toDue: string | null;
};
type SaveSchedule = (projectId: string, changes: ScheduleChange[]) => Promise<unknown>;

export default function Timeline({ saveSchedule }: { saveSchedule?: SaveSchedule } = {}) {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  // Phones open on Months, where more of the plan fits on screen.
  const [scale, setScale] = useState<Scale>(() => (typeof window !== "undefined" && window.matchMedia?.("(max-width: 560px)").matches ? "months" : "weeks"));
  const [showCritical, setShowCritical] = useState(true);
  const [whatIfTask, setWhatIfTask] = useState("");
  const [whatIfDays, setWhatIfDays] = useState(14);
  const [applying, setApplying] = useState(false);
  const readOnly = user?.plan === "paused" || Boolean(saveSchedule && data?.project.closed_at);
  useDocumentTitle(data ? `Timeline · ${data.project.name}` : "Timeline");

  async function load() {
    setFailed(false);
    try {
      const [{ project }, { tasks }, { items }, { links }] = await Promise.all([
        api.getProject(id),
        api.listTasks(id),
        api.listRoadmapItems(id).catch(() => ({ items: [] as RoadmapItem[] })),
        api.listTaskDependencies(id).catch(() => ({ links: [] as TaskTaskLink[] })),
      ]);
      setData({ project, tasks, items, links });
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setData(null); load(); }, [id]);

  const todayISO = todayKeyInZone();
  const milestones = useMemo(
    () => (data ? planSections(data.items).dates.filter((i) => pointDate(i)) : []),
    [data],
  );
  const cp = useMemo(() => (data ? criticalPath(data.tasks, data.links) : null), [data]);
  const moves: Move[] = useMemo(
    () => (data && whatIfTask ? slipPreview(data.tasks, data.links, whatIfTask, whatIfDays) : []),
    [data, whatIfTask, whatIfDays],
  );

  async function applyMoves() {
    if (!data || moves.length === 0) return;
    setApplying(true);
    if (saveSchedule) {
      try {
        const changes = moves.map((m) => {
          const task = data.tasks.find((t) => t.id === m.id);
          return {
            id: m.id,
            fromStart: task?.start_date?.slice(0, 10) ?? null,
            fromDue: task?.due_date?.slice(0, 10) ?? null,
            toStart: m.toStart,
            toDue: m.toEnd,
          };
        });
        await saveSchedule(id, changes);
        setWhatIfTask("");
        await load();
        toast.show({
          title: `Dates updated for ${changes.length} ${changes.length === 1 ? "task" : "tasks"}`,
          detail: "The timeline now shows the new plan.",
          undo: async () => {
            try {
              await saveSchedule(id, changes.map((m) => ({
                id: m.id, fromStart: m.toStart, fromDue: m.toDue, toStart: m.fromStart, toDue: m.fromDue,
              })));
              await load();
              toast.show({ title: "Original dates restored" });
            } catch {
              await load();
              toast.show({ title: "Could not undo the change", detail: "Review the current dates on the timeline." });
            }
          },
        });
      } catch {
        await load();
        toast.show({ title: "The dates did not update", detail: "Review the refreshed timeline and try again." });
      } finally {
        setApplying(false);
      }
      return;
    }
    const saved: Move[] = [];
    try {
      for (const m of moves) {
        await api.updateTask(m.id, { start_date: m.toStart, due_date: m.toEnd });
        saved.push(m);
      }
      const count = moves.length;
      setWhatIfTask("");
      await load();
      toast.show({
        title: `${count} ${count === 1 ? "date" : "dates"} moved`,
        detail: "The timeline now shows the new plan.",
        undo: async () => {
          for (const m of saved) await api.updateTask(m.id, { start_date: m.fromStart, due_date: m.fromEnd });
          await load();
        },
      });
    } catch {
      // Put back whatever already moved, so the plan is never half-changed.
      for (const m of saved) { try { await api.updateTask(m.id, { start_date: m.fromStart, due_date: m.fromEnd }); } catch { /* reload shows the truth */ } }
      await load();
      toast.show({ title: "The change did not save", detail: "Nothing moved. Try again in a moment." });
    } finally {
      setApplying(false);
    }
  }

  if (failed) return <LoadError what="the timeline" onRetry={load} />;
  if (!data || !cp) return <Loading label="Loading the timeline" />;

  const base = `${NEXT_BASE}/projects/${id}`;
  const groups = groupByPhase(data.tasks, data.items);
  const phases = planSections(data.items).phases;
  const phaseDays = phases.flatMap((p) => [p.start_date, p.end_date].filter((d): d is string => !!d));
  const undated = data.tasks.filter((t) => !t.parent_task_id && !t.due_date).length;
  const extra = [todayISO, ...milestones.map((m) => pointDate(m)!), ...phaseDays, ...moves.map((m) => m.toEnd)];
  const win = dateWindow(data.tasks, extra);
  const dated = data.tasks.filter((t) => !t.parent_task_id && t.due_date && t.status !== "done");
  const whatIf = data.tasks.find((t) => t.id === whatIfTask);
  const slipLabel = SLIPS.find((s) => s.days === whatIfDays)?.label ?? `${whatIfDays} days`;
  const lastNow = win ? dateWindow(data.tasks)?.end : null;
  const movedById = new Map(moves.map((m) => [m.id, m]));
  const lastAfter = moves.length ? [lastNow ?? "", ...moves.map((m) => m.toEnd)].sort().at(-1) : null;

  return (
    <>
      <div className="nx-page-head">
        <div style={{ minWidth: 0 }}>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects`}>Projects</Link> / <Link to={base}>{data.project.name}</Link> / Timeline</p>
          <h1 className="nx-h1">Timeline</h1>
        </div>
        <div className="nx-toolbar">
          <div className="nx-seg" role="radiogroup" aria-label="Scale">
            {(["weeks", "months"] as Scale[]).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={scale === s} className="nx-seg-btn" onClick={() => setScale(s)}>{s === "weeks" ? "Weeks" : "Months"}</button>
            ))}
          </div>
          <label className="nx-check-row">
            <input type="checkbox" checked={showCritical} onChange={(e) => setShowCritical(e.target.checked)} />
            Show critical path
          </label>
        </div>
      </div>
      <ProjectTabs projectId={id} />

      {!win || (dated.length === 0 && milestones.length === 0 && phaseDays.length === 0) ? (
        <section className="nx-card nx-empty">
          <p className="nx-empty-title">Add dates to see your timeline</p>
          <p>{undated > 0 ? `${undated} ${undated === 1 ? "task has" : "tasks have"} no dates yet.` : "There are no open tasks with dates yet."} Give each task one date and it appears here.</p>
          <Link to={`${base}/tasks`} className="nx-btn nx-btn-primary">Add dates</Link>
        </section>
      ) : (
        <>
          {!readOnly && dated.length > 0 && (
            <section className="nx-card nx-card-pad nx-whatif" aria-labelledby="nx-whatif-title">
              <h2 className="nx-eyebrow" id="nx-whatif-title">What if something slips?</h2>
              <div className="nx-whatif-controls">
                <label className="nx-field" style={{ margin: 0, flex: "1 1 260px" }}>
                  <span className="nx-field-label">Task</span>
                  <select className="nx-input" disabled={applying} value={whatIfTask} onChange={(e) => setWhatIfTask(e.target.value)}>
                    <option value="">Choose a task</option>
                    {dated.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                  </select>
                </label>
                <label className="nx-field" style={{ margin: 0, flex: "0 1 180px" }}>
                  <span className="nx-field-label">Slips by</span>
                  <select className="nx-input" disabled={applying} value={whatIfDays} onChange={(e) => setWhatIfDays(Number(e.target.value))}>
                    {SLIPS.map((s) => <option key={s.days} value={s.days}>{s.label}</option>)}
                  </select>
                </label>
              </div>
              {whatIf && (
                <div className="nx-whatif-result" role="status">
                  <p><strong>What if "{whatIf.title}" slips {slipLabel}?</strong></p>
                  <p>
                    {moves.length <= 1
                      ? "No other task needs to move for this delay."
                      : `${moves.length - 1} other ${moves.length - 1 === 1 ? "task moves" : "tasks move"}.`}
                    {lastNow && lastAfter && lastAfter > lastNow ? ` The last date moves from ${fmtDay(lastNow)} to ${fmtDay(lastAfter)}.` : " The last date does not move."}
                  </p>
                  {saveSchedule && moves.length > 0 && (
                    <ul aria-label="Due date changes">
                      {moves.map((move) => (
                        <li key={move.id}>
                          <strong>{data.tasks.find((task) => task.id === move.id)?.title}</strong>
                          {" · "}{fmtDay(move.fromEnd, { year: false })} to {fmtDay(move.toEnd, { year: false })}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="nx-detail-actions">
                    <button type="button" className="nx-btn nx-btn-primary" disabled={applying} onClick={applyMoves}>{applying ? "Applying..." : "Apply change"}</button>
                    <button type="button" className="nx-btn nx-btn-outline" disabled={applying} onClick={() => setWhatIfTask("")}>Cancel</button>
                  </div>
                </div>
              )}
            </section>
          )}

          <Gantt
            win={win}
            scale={scale}
            todayISO={todayISO}
            groups={groups}
            phases={phases}
            milestones={milestones}
            critical={showCritical ? cp.critical : new Set()}
            slack={cp.slack}
            moved={movedById}
            base={base}
          />

          <ul className="nx-legend" aria-label="Legend">
            <li><span className="nx-key nx-key-critical" aria-hidden="true" /> On the critical path</li>
            <li><span className="nx-key nx-key-slack" aria-hidden="true" /> Has slack</li>
            <li><span className="nx-key nx-key-phase" aria-hidden="true" /> Phase</li>
            <li><span className="nx-key nx-key-gate" aria-hidden="true" /> Gate or milestone</li>
            <li><span className="nx-key nx-key-ghost" aria-hidden="true" /> What-if preview</li>
          </ul>
          {undated > 0 && <p className="nx-hint">{undated} {undated === 1 ? "task has" : "tasks have"} no date and {undated === 1 ? "is" : "are"} not shown. <Link to={`${base}/tasks`}>Add dates</Link></p>}
        </>
      )}

      <TimelinePlan project={data.project} items={data.items} preview={Boolean(saveSchedule)}
        canEdit={(Boolean(saveSchedule) || data.project.can_manage === true) && !readOnly} onChanged={load} />
    </>
  );
}

function Gantt({ win, scale, todayISO, groups, phases, milestones, critical, slack, moved, base }: {
  win: { start: string; end: string };
  scale: Scale;
  todayISO: string;
  groups: ReturnType<typeof groupByPhase>;
  phases: RoadmapItem[];
  milestones: RoadmapItem[];
  critical: Set<string>;
  slack: Map<string, number>;
  moved: Map<string, Move>;
  base: string;
}) {
  // Pad to whole months so the header reads cleanly.
  const start = `${win.start.slice(0, 7)}-01`;
  const endMonth = new Date(`${win.end.slice(0, 7)}-01T00:00:00Z`);
  endMonth.setUTCMonth(endMonth.getUTCMonth() + 1);
  const end = endMonth.toISOString().slice(0, 10);
  const px = PX_PER_DAY[scale];
  const width = daysFrom(start, end) * px;
  const x = (key: string) => daysFrom(start, key) * px;

  const months: { key: string; label: string; left: number; width: number }[] = [];
  for (let m = start; m < end; ) {
    const d = new Date(`${m}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    const next = d.toISOString().slice(0, 10);
    const dm = new Date(`${m}T00:00:00Z`);
    months.push({ key: m, label: `${MONTH[dm.getUTCMonth()]}${dm.getUTCMonth() === 0 ? ` ${dm.getUTCFullYear()}` : ""}`, left: x(m), width: x(next) - x(m) });
    m = next;
  }

  // Each phase as a band, with its dated tasks under it; then tasks in no phase.
  type Row = { kind: "phase"; p: RoadmapItem } | { kind: "loose" } | { kind: "task"; t: Task };
  const datedOf = (id: string) => groups.find((g) => g.id === id)?.tasks.filter((t) => t.due_date) ?? [];
  const rows: Row[] = [];
  for (const p of phases) {
    const tasks = datedOf(p.id);
    if (!p.start_date && !p.end_date && tasks.length === 0) continue;
    rows.push({ kind: "phase", p }, ...tasks.map((t) => ({ kind: "task" as const, t })));
  }
  const loose = datedOf("none");
  if (loose.length) {
    if (rows.length) rows.push({ kind: "loose" });
    rows.push(...loose.map((t) => ({ kind: "task" as const, t })));
  }

  // Open on what is happening now: today near the left, up to two weeks of lead.
  const scroller = useRef<HTMLDivElement>(null);
  const todayX = x(todayISO);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const label = el.querySelector<HTMLElement>(".nx-gantt-label")?.offsetWidth ?? 260;
    const lead = Math.min(14 * px, Math.max(0, el.clientWidth - label) / 3);
    el.scrollLeft = Math.max(0, todayX - lead);
  }, [todayX, px]);

  return (
    <div ref={scroller} className="nx-card nx-gantt" role="region" aria-label="Project timeline" tabIndex={0}>
      <div className="nx-gantt-inner" style={{ width: `calc(var(--nx-gantt-label) + ${width}px)` }}>
        <div className="nx-gantt-head">
          <div className="nx-gantt-label nx-gantt-corner">Task</div>
          <div className="nx-gantt-scale" style={{ width }}>
            {months.map((m) => <div key={m.key} className="nx-gantt-month" style={{ left: m.left, width: m.width }}>{m.label}</div>)}
          </div>
        </div>

        <div className="nx-gantt-body">
          <div className="nx-gantt-today" style={{ left: `calc(var(--nx-gantt-label) + ${x(todayISO)}px)` }} aria-hidden="true"><span>Today</span></div>

          {milestones.length > 0 && (
            <div className="nx-gantt-row">
              <div className="nx-gantt-label"><span className="nx-row-title">Gates and milestones</span></div>
              <div className="nx-gantt-track" style={{ width }}>
                {milestones.map((m) => {
                  const day = pointDate(m)!;
                  return (
                    <span key={m.id} className="nx-gantt-gate" style={{ left: x(day) - 7 }} title={`${m.title}, ${fmtDay(day)}`}>
                      <span className="nx-sr-only">{m.title}, {fmtDay(day)}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {rows.map((r, n) => {
            if (r.kind === "loose") {
              return (
                <div key={`loose-${n}`} className="nx-gantt-row nx-gantt-row-phase">
                  <div className="nx-gantt-label"><span className="nx-row-title">Not in a phase</span></div>
                  <div className="nx-gantt-track" style={{ width }} />
                </div>
              );
            }
            if (r.kind === "phase") {
              const p = r.p;
              const from = (p.start_date ?? p.end_date)!.slice(0, 10);
              const to = (p.end_date ?? p.start_date)!.slice(0, 10);
              const words = [phaseWhen(p), statusLabel(p.status), phaseProgress(p)].filter(Boolean).join(", ");
              return (
                <div key={`phase-${p.id}`} className="nx-gantt-row nx-gantt-row-phase">
                  <div className="nx-gantt-label">
                    <span className="nx-row-title" title={p.title}><span className="nx-gantt-phase-word">Phase</span> {p.title}</span>
                    <span className="nx-sr-only">{words}</span>
                  </div>
                  <div className="nx-gantt-track" style={{ width }}>
                    {p.start_date || p.end_date ? (
                      <span
                        className={`nx-gantt-band${p.status === "done" ? " nx-band-done" : ""}`}
                        style={{ left: x(from), width: Math.max(px, x(addDays(to, 1)) - x(from)) }}
                        title={`${p.title}: ${words}`}
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                </div>
              );
            }
            const t = r.t;
            const s = span(t)!;
            const isCritical = critical.has(t.id);
            const days = slack.get(t.id);
            const ghost = moved.get(t.id);
            const words = `${fmtDay(s.start, { year: false })} to ${fmtDay(s.end, { year: false })}${t.status === "done" ? ", done" : isCritical ? ", on the critical path" : days ? `, ${days} ${days === 1 ? "day" : "days"} of slack` : ""}`;
            return (
              <div key={t.id} className="nx-gantt-row">
                <div className="nx-gantt-label">
                  <Link className="nx-row-title" to={`${base}/tasks/${t.id}`} title={t.title}>{t.title}</Link>
                  <span className="nx-sr-only">{words}</span>
                  {isCritical && <span className="nx-tag" aria-hidden="true">Critical</span>}
                </div>
                <div className="nx-gantt-track" style={{ width }}>
                  <span
                    className={`nx-gantt-bar ${t.status === "done" ? "nx-bar-done" : isCritical ? "nx-bar-critical" : "nx-bar-slack"}`}
                    style={{ left: x(s.start), width: Math.max(px, x(addDays(s.end, 1)) - x(s.start)) }}
                    title={`${t.title}: ${words}`}
                    aria-hidden="true"
                  />
                  {ghost && (
                    <span className="nx-gantt-bar nx-bar-ghost" style={{ left: x(ghost.toStart), width: Math.max(px, x(addDays(ghost.toEnd, 1)) - x(ghost.toStart)) }} aria-hidden="true" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
