import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type MyTodayData, type TimeOff } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay, fmtDayWithWeekday, todayKeyInZone } from "../../lib/format";
import { taskHref } from "../project";
import { LoadError, Loading } from "../states";
import { dueState, type MyTask } from "../today";
import { useToast } from "../Toast";
import { busiestNote, doneToday, myDaysOff, myWork, offNote, unestimated, weekStrip, workWeek } from "../mywork";
import { fmtHours } from "../workload";

/** My work (mockups OptionB_Today, U7_Mobile): your own tasks, by when they need you. */
export default function MyWork() {
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<MyTodayData | null>(null);
  const [failed, setFailed] = useState(false);
  const [showLater, setShowLater] = useState(false);
  // Your days off, if any are recorded. Optional: if they cannot load, the
  // hours are simply counted without them.
  const [timeOff, setTimeOff] = useState<TimeOff[] | null>(null);
  const readOnly = user?.plan === "paused";
  useDocumentTitle("My work");

  async function load() {
    setFailed(false);
    try {
      setData(await api.getMyToday());
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => {
    api.listTimeOff(workWeek(todayKeyInZone())[0]).then((r) => setTimeOff(r.timeOff)).catch(() => setTimeOff(null));
  }, []);

  const todayKey = todayKeyInZone();
  const viewer = useMemo(
    () => ({ id: user?.id ?? null, email: user?.email ?? "", display_name: user?.display_name ?? null }),
    [user?.id, user?.email, user?.display_name],
  );
  const groups = useMemo(
    () => (data ? myWork(data.tasks, viewer, data.owner_resolution ?? "legacy", todayKey) : null),
    [data, viewer, todayKey],
  );

  if (failed) return <LoadError what="your work" onRetry={load} />;
  if (!data || !groups) return <Loading label="Loading your work" />;

  const mine = [...groups.late, ...groups.today, ...groups.week, ...groups.waiting, ...groups.later];
  const off = myDaysOff(timeOff, viewer);
  const days = weekStrip(mine, todayKey, off);
  const awayNote = offNote(days);
  const note = busiestNote(days);
  const showHours = days.some((d) => d.hours > 0);
  const noHours = unestimated(mine);
  const closed = doneToday(data.recentlyDone, todayKey);
  const dueNow = groups.late.length + groups.today.length;

  function setStatus(t: MyTask, status: MyTask["status"], doneAt?: string) {
    setData((d) => d && {
      ...d,
      tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, status } : x)),
      recentlyDone: status === "done" ? [...d.recentlyDone, { id: t.id, updated_at: doneAt ?? new Date().toISOString() }] : d.recentlyDone.filter((r) => r.id !== t.id),
    });
  }

  async function markDone(t: MyTask) {
    setStatus(t, "done");
    try {
      await api.updateTask(t.id, { status: "done" });
      toast.show({
        title: "Marked done",
        detail: t.title,
        undo: async () => {
          setStatus(t, t.status);
          try { await api.updateTask(t.id, { status: t.status }); } catch { await load(); }
        },
      });
    } catch {
      setStatus(t, t.status);
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  const sections: { key: string; title: string; tasks: MyTask[]; hint?: string }[] = [
    { key: "late", title: "Late", tasks: groups.late, hint: "Finish these, or move the date so the plan stays honest." },
    { key: "today", title: "Today", tasks: groups.today },
    { key: "week", title: "Next 7 days", tasks: groups.week },
    { key: "waiting", title: "Blocked", tasks: groups.waiting, hint: "Waiting on someone else. Open one to say what is in the way." },
  ].filter((s) => s.tasks.length > 0);

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">My work</p>
          <h1 className="nx-h1">My work</h1>
          <p className="nx-lede">{fmtDayWithWeekday(todayKey)}</p>
        </div>
      </div>

      <p className="nx-mw-summary" aria-live="polite">
        {dueNow === 0 ? "Nothing of yours is due today." : <><b>{dueNow}</b> {dueNow === 1 ? "task" : "tasks"} of yours {dueNow === 1 ? "needs" : "need"} you today.</>}
        {" "}{closed} closed across your projects today.
      </p>

      <div className="nx-mw">
        <div className="nx-mw-main">
          {mine.length === 0 ? (
            <section className="nx-card nx-empty">
              <p className="nx-empty-title">Nothing is assigned to you right now</p>
              <p>When a task in one of your projects names you as the owner, it shows up here.</p>
            </section>
          ) : sections.length === 0 ? (
            <section className="nx-card nx-empty">
              <p className="nx-empty-title">You are all caught up</p>
              <p>Nothing of yours is due in the next 7 days.</p>
            </section>
          ) : (
            sections.map((s) => (
              <section key={s.key} className="nx-card" style={{ overflow: "hidden" }} aria-labelledby={`nx-mw-${s.key}`}>
                <h2 className="nx-card-title" id={`nx-mw-${s.key}`}>{s.title} <span className="nx-count">{s.tasks.length}</span></h2>
                {s.hint && <p className="nx-mw-hint">{s.hint}</p>}
                <TaskList tasks={s.tasks} todayKey={todayKey} readOnly={readOnly} onDone={markDone} />
              </section>
            ))
          )}

          {groups.later.length > 0 && (
            <section className="nx-card" style={{ overflow: "hidden" }} aria-labelledby="nx-mw-later">
              <div className="nx-mw-later-head">
                <h2 className="nx-card-title" id="nx-mw-later">Later or no date <span className="nx-count">{groups.later.length}</span></h2>
                <button type="button" className="nx-btn nx-btn-outline" aria-expanded={showLater} aria-controls="nx-mw-later-list" onClick={() => setShowLater((v) => !v)}>
                  {showLater ? "Hide" : "Show"}
                </button>
              </div>
              {showLater && <div id="nx-mw-later-list"><TaskList tasks={groups.later} todayKey={todayKey} readOnly={readOnly} onDone={markDone} /></div>}
            </section>
          )}
        </div>

        <aside className="nx-mw-side">
          <section className="nx-card nx-card-pad" aria-labelledby="nx-mw-week">
            <h2 className="nx-eyebrow" id="nx-mw-week">This week</h2>
            <ol className="nx-mw-days">
              {days.map((d) => (
                <li key={d.key} className={`nx-mw-day${d.isToday ? " nx-mw-day-today" : ""}${d.isPast ? " nx-mw-day-past" : ""}${d.off ? " nx-mw-day-off" : ""}`}>
                  <span className="nx-mw-day-name">{d.short}{d.isToday && <span className="nx-sr-only"> (today)</span>}</span>
                  {d.off && <span className="nx-mw-day-offlabel">Off</span>}
                  <span className="nx-mw-day-count" aria-label={`${d.count} ${d.count === 1 ? "task" : "tasks"} due`}>{d.count}</span>
                  {showHours && <span className="nx-mw-day-hours" aria-label={`about ${fmtHours(d.hours)} of work`}>{fmtHours(d.hours)}</span>}
                </li>
              ))}
            </ol>
            <p className="nx-muted nx-mw-note">{note ?? "Nothing of yours falls due on the days ahead this week."}</p>
            {awayNote && <p className="nx-muted nx-mw-note nx-mw-legend">{awayNote}</p>}
            {showHours && <p className="nx-muted nx-mw-note nx-mw-legend">Top number: tasks due. Below it: hours of work, spread over each task's days.</p>}
            {noHours > 0 && mine.length > 0 && (
              <p className="nx-muted nx-mw-note nx-mw-legend">
                {noHours === mine.length
                  ? "None of your tasks has hours yet. Add them in a task's Hours of work field to see how full each day is."
                  : `${noHours} of your ${mine.length} tasks ${noHours === 1 ? "has" : "have"} no hours yet, so the hours leave ${noHours === 1 ? "it" : "them"} out.`}
              </p>
            )}
          </section>
          {groups.unowned > 0 && (
            <section className="nx-card nx-card-pad" aria-labelledby="nx-mw-unowned">
              <h2 className="nx-eyebrow" id="nx-mw-unowned">No owner yet</h2>
              <p>
                {groups.unowned} open {groups.unowned === 1 ? "task" : "tasks"} in your projects {groups.unowned === 1 ? "has" : "have"} no owner, so {groups.unowned === 1 ? "it is" : "they are"} not on this list.
              </p>
              <Link to="/next/projects" className="nx-btn nx-btn-outline">Go to projects</Link>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

function TaskList({ tasks, todayKey, readOnly, onDone }: { tasks: MyTask[]; todayKey: string; readOnly: boolean; onDone: (t: MyTask) => void }) {
  return (
    <ul className="nx-list">
      {tasks.map((t) => {
        const due = dueState(t.due_date, todayKey);
        const starts = !due && t.start_date ? `Starts ${t.start_date === todayKey ? "today" : fmtDay(t.start_date, { year: false })}` : null;
        return (
          <li key={t.id} className="nx-row nx-mw-row">
            {!readOnly && (
              <button type="button" className="nx-mw-done" aria-label={`Mark done: ${t.title}`} onClick={() => onDone(t)}>
                <span className="nx-check" aria-hidden="true" />
              </button>
            )}
            <div className="nx-row-main">
              <Link className="nx-row-title" to={taskHref(t.project_id, t.id)} title={t.title}>{t.title}</Link>
              <div className="nx-row-sub" title={t.project_name}>{t.project_name}{t.status === "blocked" && " · Blocked"}</div>
            </div>
            {due ? <span className={`nx-pill nx-pill-${due.kind}`}>{due.label}</span> : starts ? <span className="nx-pill nx-pill-neutral">{starts}</span> : <span className="nx-pill nx-pill-neutral">No date</span>}
          </li>
        );
      })}
    </ul>
  );
}
