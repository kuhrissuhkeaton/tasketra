import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AppSidebar } from "../components/AppSidebar";
import { ContentSheet } from "../components/ContentSheet";
import { TodayCheckIn } from "../components/TodayCheckIn";
import { GettingStartedCard } from "../components/GettingStartedCard";
import { StatusExplainer } from "../components/StatusExplainer";
import { TabsSearchRow } from "../components/TabsSearchRow";
import { api, type MyTodayData, type PortfolioData, type PortfolioProjectSummary } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { useDocumentTitle } from "../lib/documentTitle";
import { announce } from "../lib/announce";
import { fmtDay, fmtDayWithWeekday, fmtMoment, todayKeyInZone } from "../lib/format";
import {
  addDays,
  bucketTasks,
  closedToday,
  daysLate,
  isMineResolved,
  sortWaitingDecisions,
  todayHeadline,
  wrapUpNote,
  isAfterHours,
  weekendMode,
  type TodayTask,
} from "../lib/today";
import { decisionWaitWords } from "../lib/decisionWait";
import { isHighExposureRisk } from "../lib/riskExposure";
import { useDelight } from "../lib/delight";
import { HEALTH_LABEL, statedLine } from "../lib/healthLabels";

// v185 (redesign Phase 2): health in the token sheet's status tokens
// (§1) -- pill always paired with its reason line (T-F16/T-F17).
const HEALTH_PILL: Record<PortfolioProjectSummary["health"], string> = {
  on_track: "tn-pill tn-pill-on",
  at_risk: "tn-pill tn-pill-risk",
  off_track: "tn-pill tn-pill-off",
};

const DUE_NEXT_CAP = 8;
type TaskView = "all" | "noowner" | "blocked" | "done";

const byDue = (a: TodayTask, b: TodayTask) =>
  (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.title.localeCompare(b.title);

export default function Today() {
  useDocumentTitle("Today");
  const { user } = useAuth();
  const [data, setData] = useState<MyTodayData | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioData | null>(null);
  const [error, setError] = useState("");
  const [wrapOpen, setWrapOpen] = useState(false);
  const [tasks, setTasks] = useState<TodayTask[]>([]);
  const [justDone, setJustDone] = useState<TodayTask[]>([]);
  // v212: marking done from Due next was silent -- the task vanished with
  // no sign of where it went. The circle now carries a tooltip, a
  // mark-done shows the app's standard 10-second Undo bar, and Undo
  // restores the status the task actually had (prevStatusById), not a
  // blanket "not_started".
  const [doneBar, setDoneBar] = useState<{ id: string; title: string } | null>(null);
  const doneBarTimer = useRef<number | null>(null);
  const [prevStatusById, setPrevStatusById] = useState<Record<string, TodayTask["status"]>>({});
  const [newTitle, setNewTitle] = useState("");
  const [newProject, setNewProject] = useState("");
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState(false);
  const [view, setView] = useState<TaskView>("all");
  const [showAll, setShowAll] = useState(false);

  const now = new Date();
  // R4: Today buckets against the viewer's stored-zone day (the
  // effective zone), so the page and the engine share one "today".
  const todayKey = todayKeyInZone();
  const tomorrowKey = addDays(todayKey, 1);

  const load = useCallback(() => {
    api.getMyToday()
      .then((r) => { setData(r); setTasks(r.tasks as TodayTask[]); })
      .catch(() => setError("Couldn't load your tasks. Refresh to try again."));
    api.getPortfolio().then(setPortfolio).catch(() => {});
    // v185: the Jump back in card is retired (F-2, Kk's call at the
    // Phase 2 kickoff -- its field lives in the Projects panel), so the
    // project-list fetch that fed only it is gone too.
  }, []);
  useEffect(() => { load(); }, [load]);

  const viewer = useMemo(
    () => ({ id: user?.id ?? null, email: user?.email ?? "", display_name: user?.display_name ?? null }),
    [user?.id, user?.email, user?.display_name],
  );
  const resolution = data?.owner_resolution ?? "legacy";

  // The panels show ALL the work across the projects (the Phase 2
  // design; the old Mine/Everyone toggle became the view tabs, T-F5,
  // whose default must include unassigned work, T1). The Wrap up panel
  // keeps its original semantics -- it wraps up YOUR day -- so it reads
  // the mine-resolved set, exactly as it did before the redesign (F-3:
  // the panel stays as it is).
  const buckets = useMemo(() => bucketTasks(tasks, todayKey), [tasks, todayKey]);
  const mineTasks = useMemo(
    () => tasks.filter((t) => isMineResolved(t, viewer, resolution)),
    [tasks, viewer, resolution],
  );
  const mineBuckets = useMemo(() => bucketTasks(mineTasks, todayKey), [mineTasks, todayKey]);

  const dueNext = useMemo(
    () => [...buckets.overdue, ...buckets.today, ...buckets.starting, ...buckets.week, ...buckets.later],
    [buckets],
  );
  const noOwner = useMemo(() => tasks.filter((t) => !(t.owner_name ?? "").trim()).sort(byDue), [tasks]);
  const nextTaskDue = useMemo(() => {
    const dues = tasks.map((t) => t.due_date).filter((d): d is string => !!d && d > todayKey).sort();
    return dues[0] ?? null;
  }, [tasks, todayKey]);

  const waiting = useMemo(
    () => sortWaitingDecisions(portfolio?.openDecisions ?? []),
    [portfolio],
  );
  const waitingTop = waiting.slice(0, 3);
  const longestWait = waiting.length
    ? waiting.reduce((a, b) => (a.createdAt < b.createdAt ? a : b))
    : null;

  const highRisksByProject = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of portfolio?.openRisks ?? []) {
      if (isHighExposureRisk(r)) counts.set(r.projectId, (counts.get(r.projectId) ?? 0) + 1);
    }
    return counts;
  }, [portfolio]);

  const projectsForAdd = useMemo(() => {
    if (portfolio?.projects.length) return portfolio.projects.map((p) => ({ id: p.id, name: p.name }));
    const seen = new Map<string, string>();
    tasks.forEach((t) => seen.set(t.project_id, t.project_name));
    return Array.from(seen, ([id, name]) => ({ id, name }));
  }, [portfolio, tasks]);
  useEffect(() => {
    if (!newProject && projectsForAdd[0]) setNewProject(projectsForAdd[0].id);
  }, [projectsForAdd, newProject]);

  const patchLocal = (id: string, patch: Partial<TodayTask>) =>
    setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  async function markDone(t: TodayTask) {
    const prev = t.status;
    setTasks((ts) => ts.filter((x) => x.id !== t.id));
    setJustDone((d) => [{ ...t, status: "done" }, ...d]);
    setPrevStatusById((m) => ({ ...m, [t.id]: prev }));
    if (doneBarTimer.current) window.clearTimeout(doneBarTimer.current);
    setDoneBar({ id: t.id, title: t.title });
    doneBarTimer.current = window.setTimeout(() => setDoneBar(null), 10000);
    try {
      await api.updateTask(t.id, { status: "done" });
      announce(`Marked done: ${t.title}`);
    } catch {
      setJustDone((d) => d.filter((x) => x.id !== t.id));
      setTasks((ts) => [{ ...t, status: prev }, ...ts]);
      setDoneBar((b) => (b?.id === t.id ? null : b));
      setError("Couldn't save that change. Try again.");
    }
  }

  async function undoDone(t: TodayTask) {
    const back = prevStatusById[t.id] ?? "not_started";
    setJustDone((d) => d.filter((x) => x.id !== t.id));
    setTasks((ts) => [{ ...t, status: back }, ...ts]);
    setDoneBar((b) => (b?.id === t.id ? null : b));
    try {
      await api.updateTask(t.id, { status: back });
      announce(`Reopened: ${t.title}`);
    } catch {
      setError("Couldn't save that change. Try again.");
    }
  }

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || !newProject || adding) return;
    setAdding(true);
    try {
      const { task } = await api.createTask(newProject, title, user?.display_name ?? undefined, todayKey);
      const project = projectsForAdd.find((p) => p.id === newProject);
      setTasks((ts) => [{
        id: task.id, title: task.title, status: task.status, owner_name: task.owner_name,
        due_date: task.due_date ?? todayKey, start_date: task.start_date ?? null, project_id: newProject, project_name: project?.name ?? "",
        project_stage: portfolio?.projects.find((p) => p.id === newProject)?.stage ?? "",
      }, ...ts]);
      setNewTitle("");
      announce(`Added: ${title}`);
    } catch {
      setError("Couldn't add that task. Try again.");
    } finally {
      setAdding(false);
    }
  }

  async function moveTodayToTomorrow() {
    const moving = mineBuckets.today;
    if (!moving.length) return;
    moving.forEach((t) => patchLocal(t.id, { due_date: tomorrowKey }));
    const results = await Promise.allSettled(moving.map((t) => api.updateTask(t.id, { due_date: tomorrowKey })));
    const failed = moving.filter((_, i) => results[i].status === "rejected");
    if (failed.length) {
      failed.forEach((t) => patchLocal(t.id, { due_date: todayKey }));
      setError(`Couldn't move ${failed.length} ${failed.length === 1 ? "task" : "tasks"}. They're still due today.`);
    } else {
      announce(`Moved ${moving.length} to tomorrow`);
    }
  }

  const closed = closedToday(data?.recentlyDone ?? [], todayKey) + justDone.length;
  // v163: Eggs 4 and 5 ride the Delight toggle like every egg. Egg 5:
  // after 10 PM the wrap-up note gains its after-hours line.
  const { enabled: delight } = useDelight();
  const baseNote = wrapUpNote(closed, mineBuckets.today.length, mineBuckets.waiting.length);
  const note = delight && isAfterHours(now) ? `${baseNote} Logged after hours. It counts double, unofficially.` : baseNote;

  async function copyNote() {
    try {
      await navigator.clipboard.writeText(note);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* The note is also in a selectable text box below. */
    }
  }

  const loaded = data !== null;
  // v159 (F-06), carried into the Tasks panel as its notice (T-F12):
  // when every open task has no owner, the panel says so in words, with
  // the true count and the assign path.
  const allUnassigned = loaded && tasks.length > 0 && tasks.every((t) => !(t.owner_name ?? "").trim());
  const reloadPortfolio = useCallback(() => {
    api.getPortfolio().then(setPortfolio).catch(() => {});
  }, []);
  const noProjects = loaded && portfolio !== null && portfolio.projects.length === 0 && tasks.length === 0;
  // v163, Egg 4 (Weekend mode): Friday afternoon with nothing left due
  // before Monday, the headline's evidence line adds its line.
  const weekend = delight && loaded && !noProjects && weekendMode(now, tasks) && (tasks.length > 0 || closed > 0);

  const headline = loaded && !noProjects
    ? todayHeadline({
        waiting,
        overdueCount: buckets.overdue.length,
        dueTodayCount: buckets.today.length,
        blockedCount: buckets.waiting.length,
        nextTaskDue,
        weekend,
      })
    : null;

  function duePill(t: TodayTask) {
    if (t.due_date && t.due_date < todayKey && t.status !== "blocked") {
      return <span className="tn-pill tn-pill-off">{daysLate(t.due_date, todayKey)}d late</span>;
    }
    if (t.due_date === todayKey) return <span className="tn-pill tn-pill-date">Due today</span>;
    if (t.due_date) return <span className="tn-pill tn-pill-date">Due {fmtDay(t.due_date)}</span>;
    if (t.start_date) return <span className="tn-pill tn-pill-date">Starts {fmtDay(t.start_date)}</span>;
    return <span className="tn-nodate">No date</span>;
  }

  function renderTaskRow(t: TodayTask) {
    return (
      <div key={t.id} className="tn-row">
        <button
          type="button"
          className="tw-check"
          aria-label={`Mark done: ${t.title}`}
          title={`Mark done: ${t.title}`}
          aria-pressed="false"
          onClick={() => markDone(t)}
        />
        <div className="tn-row-text">
          <Link to={`/app/projects/${t.project_id}?tab=tasks`} className="tn-row-title">{t.title}</Link>
          <span className="muted tn-row-meta">
            {t.project_name}
            {t.status === "blocked" ? " · Blocked" : (t.owner_name ?? "").trim() ? ` · ${t.owner_name}` : " · No owner"}
          </span>
        </div>
        {duePill(t)}
      </div>
    );
  }

  function renderTaskList(items: TodayTask[]) {
    const shown = showAll ? items : items.slice(0, DUE_NEXT_CAP);
    const rest = items.slice(DUE_NEXT_CAP);
    const restDated = rest.filter((t) => t.due_date).length;
    return (
      <>
        {shown.map((t) => renderTaskRow(t))}
        {rest.length > 0 && (
          <p className="tn-more">
            {showAll ? (
              <button type="button" className="btn-link" onClick={() => setShowAll(false)}>Show less</button>
            ) : (
              <>
                {rest.length} more{restDated === rest.length ? ", all dated" : restDated === 0 ? ", none dated" : ""} ·{" "}
                <button type="button" className="btn-link" onClick={() => setShowAll(true)}>See all tasks</button>
              </>
            )}
          </p>
        )}
      </>
    );
  }

  const viewTasks: Record<TaskView, TodayTask[]> = {
    all: dueNext,
    noowner: noOwner,
    blocked: buckets.waiting,
    done: [],
  };

  const eyebrow = `${fmtDayWithWeekday(todayKey).replace(", ", " · ")}, ${todayKey.slice(0, 4)}`;

  return (
    <div className="project-shell r3-today">
      <AppSidebar />
      <main id="main-content" className="project-main tw-main">
        <ContentSheet>
        <p className="tn-eyebrow">{eyebrow}</p>
        <div className="tn-head">
          <div>
            <h1>{noProjects ? "Nothing on your plate yet" : headline ? headline.headline : "Today"}</h1>
            <p className="muted tn-sub">
              {noProjects
                ? "Start with the one thing you need to deliver."
                : loaded
                  ? headline?.evidence
                  : "Loading your tasks..."}
            </p>
          </div>
          <div className="tn-head-actions">
            {headline?.action && (
              headline.action.href.startsWith("#") ? (
                <a className="btn btn-primary" href={headline.action.href}>{headline.action.label}</a>
              ) : (
                <Link className="btn btn-primary" to={headline.action.href}>{headline.action.label}</Link>
              )
            )}
            {!noProjects && loaded && (
              <button type="button" className="btn btn-ghost" aria-expanded={wrapOpen} onClick={() => setWrapOpen((o) => !o)}>
                Wrap up the day
              </button>
            )}
          </div>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}

        {/* v161 (F-07): the getting-started checklist lives at the top of
            Today while an account is new; it renders nothing once there is
            no first project to point at, and nothing once complete and
            dismissed. */}
        {loaded && user && portfolio && (
          <GettingStartedCard userId={user.id} projects={portfolio.projects} />
        )}

        {noProjects && (
          <div className="tw-empty">
            <p className="muted">
              Tasketra sets up only what a first project needs: a purpose, a date and your first tasks.
              Everything else appears when you need it.
            </p>
            <Link className="btn btn-primary" to="/app/projects">Start a project</Link>
          </div>
        )}

        {loaded && !noProjects && wrapOpen && (
          <section className="tn-panel tn-wrap" aria-label="Wrap up the day">
            <p className="tn-panel-eyebrow">Wrap up</p>
            <h2>Wrap up the day</h2>
            <p className="tn-lede">
              You closed <strong>{closed}</strong>, <strong>{mineBuckets.today.length}</strong> still due today,{" "}
              <strong>{mineBuckets.waiting.length}</strong> waiting on others.
            </p>
            <label htmlFor="tw-note" className="tw-note-label">Check-in note you can paste anywhere</label>
            <textarea id="tw-note" readOnly rows={2} value={note} />
            <div className="tw-wrap-actions">
              <button type="button" className="btn btn-ghost" onClick={copyNote}>{copied ? "Copied" : "Copy note"}</button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={mineBuckets.today.length === 0}
                onClick={moveTodayToTomorrow}
              >
                Move {mineBuckets.today.length} to tomorrow
              </button>
            </div>
          </section>
        )}

        {loaded && !noProjects && (
          <>
            {/* Waiting on you (T-F26): the decisions gap closed -- open
                decision requests across the projects, soonest needed-by
                first, top 3; the full list lives in Decisions. */}
            <section className="tn-panel" aria-label="Waiting on you">
              <p className="tn-panel-eyebrow">Waiting on you</p>
              <h2>Decisions, soonest first</h2>
              <p className="tn-lede">
                {waiting.length === 0
                  ? "Nothing is waiting on you right now."
                  : longestWait
                    ? `The longest has been ${decisionWaitWords(longestWait.createdAt, now)}. The full list lives in Decisions.`
                    : "The full list lives in Decisions."}
              </p>
              {waitingTop.map((d) => (
                <div key={d.id} className="tn-row">
                  <div className="tn-row-text">
                    <span className="tn-row-title">{d.title}</span>
                    <span className="muted tn-row-meta">
                      {d.projectName} · {d.recipients.length ? `waiting on ${d.recipients.join(", ")}` : "not sent to anyone yet"}
                    </span>
                  </div>
                  {d.deadline
                    ? <span className="tn-pill tn-pill-date">Needed by {fmtDay(d.deadline)}</span>
                    : <span className="tn-nodate">No date set</span>}
                  <Link className="tn-open" to={`/app/projects/${d.projectId}?tab=decisions`}>Open <span aria-hidden="true">→</span></Link>
                </div>
              ))}
              {waiting.length > 0 && (
                <p className="tn-more">
                  <Link className="tn-open" to="/app/decisions">See all decisions <span aria-hidden="true">→</span></Link>
                </p>
              )}
            </section>

            <div className="tn-cols">
              <section className="tn-panel" id="today-tasks" aria-label="Tasks">
                <p className="tn-panel-eyebrow">Tasks</p>
                <h2>Due next</h2>
                <p className="tn-lede">Across all your projects, by due date.</p>
                <TabsSearchRow
                  tabs={[
                    { id: "all", label: "All", count: dueNext.length },
                    { id: "noowner", label: "No owner", count: noOwner.length },
                    { id: "blocked", label: "Blocked", count: buckets.waiting.length },
                    { id: "done", label: "Done", count: closed },
                  ]}
                  activeId={view}
                  onTab={(id) => { setView(id as TaskView); setShowAll(false); }}
                  tabsLabel="Task views"
                />
                {projectsForAdd.length > 0 && (
                  <form className="tn-quickadd" onSubmit={addTask}>
                    <label className="sr-only" htmlFor="tw-add-title">Add a task</label>
                    <input
                      id="tw-add-title"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="Add a task…"
                      maxLength={200}
                    />
                    {projectsForAdd.length > 1 && (
                      <>
                        <label className="sr-only" htmlFor="tw-add-project">Project for the new task</label>
                        <select id="tw-add-project" value={newProject} onChange={(e) => setNewProject(e.target.value)}>
                          {projectsForAdd.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      </>
                    )}
                    <button type="submit" className="btn btn-ghost" disabled={adding || !newTitle.trim()}>Add</button>
                  </form>
                )}
                {allUnassigned && view === "all" && (
                  <div className="tn-notice">
                    <span aria-hidden="true">●</span>
                    <p>
                      <strong>No owners yet.</strong> None of the {tasks.length} open tasks has an owner.{" "}
                      <Link to="/app/projects">Assign owners in each project's Tasks tab</Link>, and this panel starts meaning something.
                    </p>
                  </div>
                )}
                {view === "done" ? (
                  <>
                    <p className="tn-lede">
                      {closed === 0 ? "Nothing closed yet today." : `You closed ${closed} ${closed === 1 ? "task" : "tasks"} today.`}
                    </p>
                    {justDone.map((t) => (
                      <div key={t.id} className="tn-row">
                        <span className="tw-check done" aria-hidden="true">{"✓"}</span>
                        <div className="tn-row-text"><span className="tn-row-title">{t.title}</span></div>
                        <button type="button" className="btn-link" onClick={() => undoDone(t)}>Undo</button>
                      </div>
                    ))}
                  </>
                ) : viewTasks[view].length === 0 ? (
                  <p className="tn-lede">
                    {view === "noowner" ? "Every open task has an owner." : view === "blocked" ? "Nothing is blocked right now." : "No open tasks here."}
                  </p>
                ) : (
                  renderTaskList(viewTasks[view])
                )}
                {data?.truncated && <p className="muted tw-hint">Showing the first 400 open tasks.</p>}
              </section>

              {portfolio && portfolio.projects.length > 0 && (
                <section className="tn-panel" aria-label="Projects">
                  <p className="tn-panel-eyebrow">Projects</p>
                  <h2>At a glance</h2>
                  <p className="tn-lede">Status, and why.</p>
                  {portfolio.projects.some((p) => p.statedHealth && p.statedHealth !== p.health) && <StatusExplainer />}
                  {portfolio.projects.map((p) => {
                    const high = highRisksByProject.get(p.id) ?? 0;
                    return (
                      <div key={p.id} className="tn-row tn-project-row">
                        <div className="tn-row-text">
                          <Link to={`/app/projects/${p.id}`} className="tn-row-title">{p.name}</Link>
                          <span className="muted tn-row-meta">
                            {high > 0 ? `${high} high risk${high === 1 ? "" : "s"} · ` : ""}
                            {p.closed_at ? "Closed" : statedLine(p, { isOwner: p.isOwner ?? false, formatDate: (iso: string) => fmtMoment(iso, null, { dayOnly: true }) })}
                          </span>
                          {!p.closed_at && <TodayCheckIn project={p} onPosted={reloadPortfolio} />}
                        </div>
                        {p.closed_at
                          ? <span className="tn-pill tn-pill-date">Closed</span>
                          : <span className={HEALTH_PILL[p.health]}>{HEALTH_LABEL[p.health]}</span>}
                      </div>
                    );
                  })}
                </section>
              )}
            </div>

            {/* Coming up (T-F20): one milestones strip, the same source
                list the Dashboard reads (PR4), first three as cards. */}
            <section aria-label="Coming up">
              <p className="tn-panel-eyebrow">Coming up</p>
              {portfolio && portfolio.upcomingMilestones.length > 0 ? (
                <div className="tn-miles">
                  {portfolio.upcomingMilestones.slice(0, 3).map((mm) => (
                    <div key={mm.id} className="tn-mile">
                      <p className="tn-mile-when">{fmtDayWithWeekday(mm.date)}</p>
                      <p className="tn-mile-what">
                        <Link to={`/app/projects/${mm.projectId}?tab=roadmap`}>{mm.title}</Link>
                      </p>
                      <p className="muted tn-mile-where">{mm.projectName}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="tn-lede">
                  {portfolio && portfolio.undatedMilestones > 0
                    ? `No dated milestones coming up — ${portfolio.undatedMilestones} milestone${portfolio.undatedMilestones === 1 ? " has" : "s have"} no date set.`
                    : "No upcoming milestones."}
                </p>
              )}
            </section>
          </>
        )}
        {doneBar && (
          <div className="tk-undo" role="status">
            <span>“{doneBar.title}” marked done.</span>
            <button
              type="button"
              className="tk-undo-btn"
              onClick={() => {
                const entry = justDone.find((x) => x.id === doneBar.id);
                if (entry) void undoDone(entry);
              }}
            >
              Undo
            </button>
            <button
              type="button"
              className="tk-undo-x"
              aria-label="Dismiss"
              onClick={() => { setDoneBar(null); if (doneBarTimer.current) window.clearTimeout(doneBarTimer.current); }}
            >
              &times;
            </button>
          </div>
        )}
        </ContentSheet>
      </main>
    </div>
  );
}
