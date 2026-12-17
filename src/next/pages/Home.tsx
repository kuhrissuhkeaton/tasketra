import { useEffect, useState } from "react";
import "./Home.css";
import { Link } from "react-router-dom";
import { api, type BillingStatus, type BriefingDecision } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useBilling } from "../useBilling";
import { greeting, trialDayOf, trialDaysLeft, trialDetail, trialHeadline, trialPercentUsed } from "../trial";
import { fmtDay, fmtDayWithWeekday, todayKeyInZone } from "../../lib/format";
import { Icon } from "../icons";
import { FirstProject } from "./FirstProject";
import { isMyTask } from "../mywork";
import { projectHref, taskHref } from "../project";
import { comingUpCount, dueState, firstName, todayList, type MyTask } from "../today";

/** Home (mockup R12): greeting, the trial notice and card while trialing, and today's work. */
export default function Home() {
  const { user } = useAuth();
  const billing = useBilling(user);
  const [agenda, setAgenda] = useState<{ tasks: MyTask[]; decisions: BriefingDecision[] | null; truncated: boolean; showFirstProject: boolean } | null>(null);
  const [failed, setFailed] = useState(false);

  const canCreateProject = !!user && user.plan !== "paused" && user.plan !== "free";

  function load() {
    setFailed(false);
    setAgenda(null);
    api.getMyToday({ briefing: true }).then(async ({ tasks, briefingDecisions, owner_resolution, truncated }) => {
      const showFirstProject = canCreateProject && tasks.length === 0 && !briefingDecisions?.length
        && await api.listProjects().then(({ projects }) => projects.length === 0).catch(() => false);
      const mine = user ? tasks.filter((task) => isMyTask(task, user, owner_resolution ?? "legacy")) : [];
      setAgenda({ tasks: mine, decisions: briefingDecisions ?? null, truncated, showFirstProject });
    }).catch(() => setFailed(true));
  }
  useEffect(load, []);

  const name = firstName(user?.display_name);
  const trial = user?.plan === "trialing" && billing?.trialEnd ? billing : null;

  return (
    <div className="nx-agenda">
      {user && trial && <TrialBanner key={`${user.id}:${trial.trialEnd}`} billing={trial} userId={user.id} />}
      <Agenda name={name} timezone={user?.timezone} tasks={agenda?.tasks ?? null} decisions={agenda?.decisions ?? null}
        truncated={agenda?.truncated ?? false} showFirstProject={canCreateProject && agenda?.showFirstProject === true} failed={failed} onRetry={load} />
      {trial && <TrialCard billing={trial} />}
    </div>
  );
}

type AgendaProps = {
  name: string | null | undefined;
  tasks: MyTask[] | null;
  decisions: BriefingDecision[] | null;
  timezone?: string | null;
  truncated: boolean;
  showFirstProject: boolean;
  failed: boolean;
  onRetry: () => void;
};

function Agenda({ name, timezone, tasks, decisions, truncated, showFirstProject, failed, onRetry }: AgendaProps) {
  const [scope, setScope] = useState("");
  const day = todayKeyInZone(timezone);
  const date = fmtDayWithWeekday(day);
  const projects = new Map<string, string>();
  for (const task of tasks ?? []) projects.set(task.project_id, task.project_name);
  for (const decision of decisions ?? []) projects.set(decision.projectId, decision.projectName);
  const projectOptions = [...projects].sort((a, b) => a[1].localeCompare(b[1]));
  const activeScope = projects.has(scope) ? scope : "";
  const visible = (tasks ?? []).filter((task) => !activeScope || task.project_id === activeScope);
  const attention = todayList(visible, day);
  const [topDecision, ...moreDecisions] = (decisions ?? []).filter((decision) => !activeScope || decision.projectId === activeScope);
  const first = topDecision ? undefined : attention[0];
  const remaining = topDecision ? attention : attention.slice(1);
  const upcoming = visible
    .filter((task) => comingUpCount([task], day) > 0)
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!) || a.title.localeCompare(b.title));

  return (
    <>
      <header>
        <p className="nx-crumb">{date}</p>
        <h1 id="nx-home-heading" className="nx-h1" tabIndex={-1}>{name ? `${greeting()}, ${name}` : greeting()}</h1>
      </header>
      {failed || !tasks ? (
        <section className="nx-card" aria-label="Today">
          <TodayBody failed={failed} onRetry={onRetry} />
        </section>
      ) : showFirstProject ? (
        <FirstProject />
      ) : (
        <>
          <section className="nx-card nx-card-pad nx-briefing-summary" aria-labelledby="nx-briefing-title">
            <div>
              <h2 id="nx-briefing-title">Daily briefing</h2>
              <p className="nx-row-sub">
                {attention.filter((task) => task.due_date! < day).length} overdue · {attention.filter((task) => task.due_date === day).length} due today
                {decisions !== null && ` · ${topDecision ? moreDecisions.length + 1 : 0} decisions to review`}
              </p>
            </div>
            {projectOptions.length > 1 && (
              <div className="nx-daily-project">
                <label htmlFor="nx-briefing-project">Project</label>
                <select id="nx-briefing-project" className="nx-input" value={activeScope} onChange={(event) => setScope(event.target.value)}>
                  <option value="">All my projects</option>
                  {projectOptions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                </select>
              </div>
            )}
          </section>
          {truncated && <p className="nx-muted">This briefing covers the first 400 open tasks in your projects.</p>}
          {decisions === null && <p className="nx-muted">Decision updates are temporarily unavailable.</p>}
          {topDecision ? (
            <section className="nx-card nx-agenda-focus" aria-label="Priority decision">
              <div>
                <span className="nx-pill nx-pill-neutral">Review a decision</span>
                <h2>{topDecision.title}</h2>
                <p className="nx-row-sub">{decisionDetail(topDecision)}</p>
              </div>
              <Link className="nx-btn nx-btn-lime" to={decisionHref(topDecision)}>Review decision</Link>
            </section>
          ) : first ? (
            <section className="nx-card nx-agenda-focus" aria-label="Priority task">
              <div>
                <span className={dueState(first.due_date, day)?.kind === "late" ? "nx-pill nx-pill-late" : "nx-pill nx-pill-today"}>
                  {dueState(first.due_date, day)?.label}
                </span>
                <h2>{first.title}</h2>
                <p className="nx-row-sub">{first.project_name}</p>
              </div>
              <Link className="nx-btn nx-btn-lime" to={taskHref(first.project_id, first.id)}>Open task</Link>
            </section>
          ) : (
            <div className="nx-card nx-agenda-focus">Nothing is overdue or due today.</div>
          )}
          {moreDecisions.length > 0 && (
            <section>
              <h2>Other decisions to review</h2>
              <ul className="nx-card">{moreDecisions.map((decision) => (
                <li key={decision.id} className="nx-row">
                  <div className="nx-row-main">
                    <Link className="nx-row-title" to={decisionHref(decision)}>{decision.title}</Link>
                    <p className="nx-row-sub">{decisionDetail(decision)}</p>
                  </div>
                </li>
              ))}</ul>
            </section>
          )}
          <AgendaList heading={topDecision ? "Due or overdue" : "Also due or overdue"} items={remaining} day={day} />
          <AgendaList heading="Coming up" items={upcoming} day={day} />
          {!upcoming.length && <p className="nx-crumb">No tasks due in the next 7 days.</p>}
        </>
      )}
    </>
  );
}

const decisionHref = (decision: BriefingDecision) => `${projectHref(decision.projectId, "decisions")}&decision=${encodeURIComponent(decision.id)}`;
const decisionDetail = (decision: BriefingDecision) => `${decision.projectName} · ${decision.deadline ? `Needed ${fmtDay(decision.deadline, { year: false })}` : "No deadline"}`;

function AgendaList({ heading, items, day }: { heading: string; items: MyTask[]; day: string }) {
  if (!items.length) return null;
  return (
    <section>
      <h2>{heading}</h2>
      <ul className="nx-card">
        {items.map((task) => {
          const due = dueState(task.due_date, day)!;
          return (
            <li key={task.id} className="nx-row">
              <span className={`nx-pill nx-pill-${due.kind}`}>{due.label}</span>
              <div className="nx-row-main">
                <Link className="nx-row-title" to={taskHref(task.project_id, task.id)}>{task.title}</Link>
                <p className="nx-row-sub">{task.project_name}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TodayBody({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  if (failed) {
    return (
      <div className="nx-empty" role="alert">
        <p className="nx-empty-title">We could not load your tasks</p>
        <p>Your connection may have dropped. Nothing was lost. Try again in a moment.</p>
        <button type="button" className="nx-btn nx-btn-outline" onClick={onRetry}>Try again</button>
      </div>
    );
  }

  return (
    <div className="nx-empty" aria-busy="true" aria-label="Loading your tasks">
      <div className="nx-skel" style={{ width: "60%" }} />
      <div className="nx-skel" style={{ width: "85%" }} />
      <div className="nx-skel" style={{ width: "45%" }} />
    </div>
  );
}

function TrialBanner({ billing, userId }: { billing: BillingStatus; userId: string }) {
  const { trialEnd } = billing;
  const storageKey = `nx-trial-banner-dismissed:${userId}`;
  const [dismissed, setDismissed] = useState(() => {
    try { return !!trialEnd && localStorage.getItem(storageKey) === trialEnd; } catch { return false; }
  });
  const left = trialDaysLeft(trialEnd);
  if (dismissed || left === null || !trialEnd) return null;

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(storageKey, trialEnd); } catch { /* Storage may be blocked. */ }
    document.getElementById("nx-home-heading")?.focus();
  };

  return (
    <section className="nx-banner" aria-label="Your free trial">
      <p className="nx-banner-text">
        <b>{trialHeadline(left)}</b>{" "}
        {trialDetail({ trialEnd, interval: billing.interval, cancelAtPeriodEnd: billing.cancelAtPeriodEnd })}
      </p>
      <div className="nx-trial-banner-actions">
        <Link to="/app/billing" className="nx-btn nx-btn-lime">Manage plan</Link>
        <button type="button" className="nx-btn nx-trial-dismiss" aria-label="Dismiss trial banner" onClick={dismiss}>
          <Icon name="close" />
        </button>
      </div>
    </section>
  );
}

export function TrialCard({ billing }: { billing: BillingStatus }) {
  const left = trialDaysLeft(billing.trialEnd);
  if (left === null) return null;
  const pct = trialPercentUsed(left);
  return (
    <section className="nx-card nx-card-pad" style={{ flex: "1 1 280px", maxWidth: 340, minWidth: 0 }} aria-labelledby="nx-trial-title">
      <h2 className="nx-eyebrow" id="nx-trial-title">Your trial</h2>
      <p style={{ fontSize: 34, fontWeight: 700 }}>{trialDayOf(left)}</p>
      <div className="nx-progress" role="progressbar" aria-label="Trial used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p style={{ fontSize: 14, color: "var(--nx-muted)", lineHeight: 1.5 }}>
        Everything is included. We will email you 3 days before your first charge.
      </p>
      <div style={{ marginTop: 14 }}>
        <Link to="/app/billing" className="nx-btn nx-btn-outline">Choose monthly or yearly</Link>
      </div>
    </section>
  );
}
