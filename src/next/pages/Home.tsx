import { useEffect, useState } from "react";
import "./Home.css";
import { Link } from "react-router-dom";
import { api, type BillingStatus } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useBilling } from "../useBilling";
import { greeting, trialDayOf, trialDaysLeft, trialDetail, trialHeadline, trialPercentUsed } from "../trial";
import { todayKeyInZone } from "../../lib/format";
import { taskHref } from "../project";
import { comingUpCount, dueState, firstName, todayList, type MyTask } from "../today";

/** Home (mockup R12): greeting, the trial notice and card while trialing, and today's work. */
export default function Home() {
  const { user } = useAuth();
  const billing = useBilling(user);
  const [tasks, setTasks] = useState<MyTask[] | null>(null);
  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    setTasks(null);
    api.getMyToday().then((d) => setTasks(d.tasks)).catch(() => setFailed(true));
  }
  useEffect(load, []);

  const name = firstName(user?.display_name);
  const showTrial = user?.plan === "trialing" && !!billing?.trialEnd;

  if (import.meta.env.VITE_HOME_PREVIEW === "1") {
    return (
      <div className="nx-agenda">
        {showTrial && <TrialBanner billing={billing!} />}
        <Agenda name={name} tasks={tasks} failed={failed} onRetry={load} />
        {showTrial && <TrialCard billing={billing!} />}
      </div>
    );
  }

  return (
    <>
      {showTrial && <TrialBanner billing={billing!} />}
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">Home</p>
          <h1 className="nx-h1">{name ? `${greeting()}, ${name}` : greeting()}</h1>
        </div>
      </div>
      <div className="nx-grid">
        <section className="nx-card" style={{ flex: "1 1 520px", minWidth: 0, overflow: "hidden" }} aria-labelledby="nx-today-title">
          <h2 className="nx-card-title" id="nx-today-title">Today</h2>
          <TodayBody tasks={tasks} failed={failed} onRetry={load} />
        </section>
        {showTrial && <TrialCard billing={billing!} />}
      </div>
    </>
  );
}

type AgendaProps = {
  name: string | null | undefined;
  tasks: MyTask[] | null;
  failed: boolean;
  onRetry: () => void;
};

function Agenda({ name, tasks, failed, onRetry }: AgendaProps) {
  const day = todayKeyInZone();
  const date = new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
  const [first, ...remaining] = todayList(tasks ?? [], day);
  const upcoming = (tasks ?? [])
    .filter((task) => comingUpCount([task], day) > 0)
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!) || a.title.localeCompare(b.title));

  return (
    <>
      <header>
        <p className="nx-crumb">{date}</p>
        <h1 className="nx-h1">{name ? `${greeting()}, ${name}` : greeting()}</h1>
      </header>
      {failed || !tasks ? (
        <section className="nx-card" aria-label="Today">
          <TodayBody tasks={tasks} failed={failed} onRetry={onRetry} />
        </section>
      ) : (
        <>
          {first ? (
            <section className="nx-card nx-agenda-focus" aria-label="Priority task">
              <div>
                <span className={dueState(first.due_date, day)?.kind === "late" ? "nx-pill nx-pill-late" : "nx-pill nx-pill-today"}>
                  {dueState(first.due_date, day)?.label}
                </span>
                <h2>{first.title}</h2>
                <p className="nx-row-sub">{first.project_name}</p>
              </div>
              <Link className="nx-btn nx-btn-lime" to={taskHref(first.project_id, first.id)}>Open task →</Link>
            </section>
          ) : (
            <div className="nx-card nx-agenda-focus">Nothing is overdue or due today.</div>
          )}
          <AgendaList heading="Also due or overdue" items={remaining} day={day} />
          <AgendaList heading="Coming up" items={upcoming} day={day} />
          {!upcoming.length && <p className="nx-crumb">No tasks due in the next 7 days.</p>}
        </>
      )}
    </>
  );
}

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

function TodayBody({ tasks, failed, onRetry }: { tasks: MyTask[] | null; failed: boolean; onRetry: () => void }) {
  if (failed) {
    return (
      <div className="nx-empty" role="alert">
        <p className="nx-empty-title">We could not load your tasks</p>
        <p>Your connection may have dropped. Nothing was lost. Try again in a moment.</p>
        <button type="button" className="nx-btn nx-btn-outline" onClick={onRetry}>Try again</button>
      </div>
    );
  }
  if (!tasks) {
    return (
      <div className="nx-empty" aria-busy="true" aria-label="Loading your tasks">
        <div className="nx-skel" style={{ width: "60%" }} />
        <div className="nx-skel" style={{ width: "85%" }} />
        <div className="nx-skel" style={{ width: "45%" }} />
      </div>
    );
  }
  // Today in the viewer's stored zone, the same day key the rest of the app uses.
  const todayISO = todayKeyInZone();
  const list = todayList(tasks, todayISO);
  if (list.length === 0) {
    const ahead = comingUpCount(tasks, todayISO);
    return (
      <div className="nx-empty">
        <p className="nx-empty-title">You are all caught up</p>
        <p>
          Nothing is due today.
          {ahead > 0 && ` ${ahead} ${ahead === 1 ? "task is" : "tasks are"} due in the next 7 days.`}
        </p>
      </div>
    );
  }
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {list.map((t) => {
        const due = dueState(t.due_date, todayISO)!;
        return (
          <li key={t.id} className="nx-row">
            <div className="nx-row-main">
              <Link className="nx-row-title" to={taskHref(t.project_id, t.id)} title={t.title}>{t.title}</Link>
              <div className="nx-row-sub" title={t.project_name}>{t.project_name}</div>
            </div>
            <span className={`nx-pill nx-pill-${due.kind}`}>{due.label}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function TrialBanner({ billing }: { billing: BillingStatus }) {
  const left = trialDaysLeft(billing.trialEnd);
  if (left === null || !billing.trialEnd) return null;
  return (
    <section className="nx-banner" aria-label="Your free trial">
      <p className="nx-banner-text">
        <b>{trialHeadline(left)}</b>{" "}
        {trialDetail({ trialEnd: billing.trialEnd, interval: billing.interval, cancelAtPeriodEnd: billing.cancelAtPeriodEnd })}
      </p>
      <Link to="/app/billing" className="nx-btn nx-btn-lime">Manage plan</Link>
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
