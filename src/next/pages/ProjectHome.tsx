import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, type CharterApproval, type PortfolioProjectSummary, type Project, type StageData, type Task, type TodayData } from "../../lib/api";
import { approvalView, hasCharter } from "../charter";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { GUIDE_STAGES } from "../../lib/hubGuide";
import { computeNextStep, type NextStep } from "../../lib/nextStep";
import { fmtDay, todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { CHECK_STATE_LABEL, RAIL_STATE_LABEL, STAGE_LABEL, healthWords, nextStage, projectHref, stageRail, taskHref } from "../project";
import { dueState } from "../today";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { ProjectFiles } from "./ProjectFiles";
import { CheckInForm } from "./CheckIn";
import { OlderRecordsLink } from "./OlderRecords";

type Loaded = {
  project: Project;
  stage: StageData;
  today: TodayData;
  tasks: Task[];
  summary: PortfolioProjectSummary | null;
};

/**
 * Project home, guided path (mockup Option A): the five stages, what this
 * stage should produce, the one next step, a coach tip and what is due
 * this week.
 */
export default function ProjectHome() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  useDocumentTitle(data?.project.name ?? "Project");

  async function load() {
    setFailed(false);
    try {
      const [{ project }, stage, today, { tasks }, portfolio] = await Promise.all([
        api.getProject(id),
        api.getStage(id),
        api.getToday(id),
        api.listTasks(id),
        api.getPortfolio(id).catch(() => null),
      ]);
      setData({ project, stage, today, tasks, summary: portfolio?.projects.find((p) => p.id === id) ?? null });
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setData(null); load(); }, [id]);

  // v250: links such as a task's "Project files" land on their card.
  const { hash } = useLocation();
  const ready = !!data;
  useEffect(() => {
    if (!hash || !ready) return;
    const t = window.setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: "start" }), 50);
    return () => window.clearTimeout(t);
  }, [hash, ready]);

  async function moveTo(next: NonNullable<ReturnType<typeof nextStage>>) {
    setMoving(true);
    setMoveError(null);
    try {
      await api.updateProject(id, { stage: next });
      await load();
    } catch {
      setMoveError("We could not move the project. Nothing changed. Try again in a moment.");
    } finally {
      setMoving(false);
    }
  }

  if (failed) return <LoadError what="this project" onRetry={load} />;
  if (!data) return <Loading label="Loading the project" />;

  const { project, stage, today, tasks, summary } = data;
  const current = project.stage ?? stage.stage;
  const closed = !!project.closed_at;
  const health = closed ? null : healthWords(summary?.health);
  const guide = GUIDE_STAGES.find((g) => g.id === current);
  const step = nextStepFor(today);
  const following = nextStage(current);
  const paused = user?.plan === "paused";
  const allDone = stage.checklist.total > 0 && stage.checklist.done === stage.checklist.total;
  const openCount = today.openTaskCount ?? tasks.filter((task) => task.status !== "done").length;
  const hasChecklist = stage.checklist.items.length > 0;
  const showFirstTask = !closed && !paused && project.can_manage === true
    && (current === "initiate" || current === "plan")
    && today.totalTaskCount === 0 && tasks.length === 0;

  return (
    <>
      <div className="nx-page-head">
        <div style={{ minWidth: 0 }}>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects`}>Projects</Link> / {project.name}</p>
          <div className="nx-title-row">
            <h1 className="nx-h1 nx-ellipsis" title={project.name}>{project.name}</h1>
            {closed ? <span className="nx-pill nx-pill-ok">Closed</span> : health && <span className={`nx-pill nx-pill-${health.kind}`}>{health.label}</span>}
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {following && !closed && !paused && project.can_manage !== false && (
            <button type="button" className="nx-btn nx-btn-primary" disabled={moving} onClick={() => moveTo(following)}>
              {moving ? "Moving..." : `Move to ${STAGE_LABEL[following]}`}
            </button>
          )}
          <Link to={projectHref(id, "report")} className="nx-btn nx-btn-outline">Share status</Link>
        </div>
      </div>
      <ProjectTabs projectId={id} />
      {showFirstTask && (
        <section className="nx-card nx-card-pad nx-first-task-card" aria-labelledby="nx-first-task-title">
          <h2 className="nx-card-head-title" id="nx-first-task-title">Add your first task</h2>
          <FirstTaskForm key={id} projectId={id} />
        </section>
      )}

      <ol className="nx-rail" aria-label="Project stages">
        {stageRail(current, closed).map((s, i) => (
          <li key={s.key} className={`nx-rail-step nx-rail-${s.state}`} aria-current={s.state === "current" ? "step" : undefined}>
            <span className="nx-rail-num" aria-hidden="true">{i + 1}</span>
            <span className="nx-rail-text">
              {s.key === "close" ? <Link className="nx-rail-label" to={projectHref(id, "closure")}>{s.label}</Link> : <span className="nx-rail-label">{s.label}</span>}
              <span className="nx-rail-state">{RAIL_STATE_LABEL[s.state]}</span>
            </span>
          </li>
        ))}
      </ol>

      {moveError && <p className="nx-error" role="alert">{moveError}</p>}

      <div className="nx-grid">
        <div className="nx-stack" style={{ flex: "1 1 520px", minWidth: 0 }}>
        {!closed && !showFirstTask && (
          <section className="nx-card nx-card-pad" aria-labelledby="nx-open-work">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <h2 className="nx-card-head-title" id="nx-open-work">
                {openCount === 1 ? "1 open task" : `${openCount} open tasks`}
              </h2>
              {openCount > 0 && (
                <Link className="nx-btn nx-btn-outline" to={projectHref(id, "tasks")}>View tasks</Link>
              )}
            </div>
            {openCount === 0 && (current === "execute" || current === "close" ? (
              <>
                <p className="nx-muted" style={{ marginTop: 6 }}>
                  If the work is finished, confirm what was delivered, hand it off, and record any lessons before closing.
                </p>
                <Link className="nx-btn nx-btn-outline" style={{ marginTop: 12 }} to={projectHref(id, "closure")}>Review project closeout</Link>
              </>
            ) : (
              <p className="nx-muted" style={{ marginTop: 6 }}>Review the stage checklist and add any remaining work in Tasks.</p>
            ))}
          </section>
        )}
        <section className="nx-card" style={{ minWidth: 0, overflow: "hidden" }} aria-labelledby="nx-produce-title">
          <div className="nx-card-head">
            <h2 className="nx-card-head-title" id="nx-produce-title">What you will have when {STAGE_LABEL[current]} is done</h2>
            {hasChecklist && <span className="nx-muted">{stage.checklist.done} of {stage.checklist.total} done</span>}
          </div>
          {!hasChecklist && <p className="nx-card-foot nx-muted">No stage checklist has been set up.</p>}
          {hasChecklist && <ul className="nx-list">
            {stage.checklist.items.map((item) => (
              <li key={item.id} className="nx-row">
                <span className={`nx-tick nx-tick-${item.status}`} aria-hidden="true" />
                <div className="nx-row-main">
                  <Link className="nx-row-title" to={projectHref(id, item.tab)}>{item.title}</Link>
                  <div className="nx-row-sub">{item.meta}</div>
                </div>
                <span className={`nx-pill nx-pill-${item.status === "done" ? "ok" : item.status === "partial" ? "soon" : "neutral"}`}>{CHECK_STATE_LABEL[item.status]}</span>
              </li>
            ))}
          </ul>}
          {stage.checklist.optionalNote && <p className="nx-card-foot nx-muted">{stage.checklist.optionalNote}</p>}
          {following && !closed && !paused && project.can_manage !== false && (
            <p className="nx-card-foot nx-muted">
              {allDone ? `Ready for ${STAGE_LABEL[following]}.` : "Open tasks stay in the project when you move to the next stage."}
            </p>
          )}
        </section>
        </div>

        <div className="nx-stack nx-stack-first" style={{ flex: "1 1 300px", maxWidth: 380, minWidth: 0 }}>
          {(!showFirstTask || step.kind !== "first-task") && (
            <NextStepCard step={step} projectId={id} readOnly={paused || closed} onCheckedIn={load} />
          )}
          <CharterCard project={project} />
          <ProjectFiles key={id} projectId={id} charterFileId={project.charter_original_document_id ?? null} canEdit={project.can_manage === true && !paused} />
          {guide && (
            <section className="nx-card nx-card-pad nx-coach" aria-labelledby="nx-coach-title">
              <h2 className="nx-eyebrow" id="nx-coach-title">Coach tip</h2>
              <p>{guide.goal}</p>
            </section>
          )}
          <DueThisWeek tasks={tasks} projectId={id} />
          <OlderRecordsLink projectId={id} />
          <p className="nx-older-link">
            <Link to={`${NEXT_BASE}/projects/${id}/trash`}>Deleted items</Link>
            <span className="nx-muted">Bring back anything removed from this project.</span>
          </p>
          {project.can_manage === true && (
            <p className="nx-older-link">
              <Link to={`${NEXT_BASE}/projects/${id}/settings`}>Project settings</Link>
              <span className="nx-muted">Rename the project, save or add a template, or delete it.</span>
            </p>
          )}
        </div>
      </div>
    </>
  );
}

function FirstTaskForm({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const titleInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [titleError, setTitleError] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setSaveError(false);
    if (!title.trim()) {
      setTitleError(true);
      titleInput.current?.focus();
      return;
    }

    setBusy(true);
    try {
      const { task } = await api.createTask(projectId, title.trim(), undefined, dueDate || undefined);
      if (mounted.current) navigate(taskHref(projectId, task.id));
    } catch {
      if (!mounted.current) return;
      setSaveError(true);
      setBusy(false);
    }
  }

  return (
    <form className="nx-first-task" onSubmit={add} aria-labelledby="nx-first-task-title">
      <div className="nx-first-task-fields">
        <label className="nx-field">
          <span className="nx-field-label">Task name</span>
          <input
            className="nx-input"
            ref={titleInput}
            value={title}
            onChange={(e) => { setTitle(e.target.value); setTitleError(false); }}
            placeholder="Schedule the kickoff meeting"
            maxLength={300}
            aria-required="true"
            aria-invalid={titleError || undefined}
            aria-describedby={titleError ? "nx-first-task-name-error" : undefined}
            disabled={busy}
          />
        </label>
        <label className="nx-field">
          <span className="nx-field-label">Due date <span className="nx-muted">(optional)</span></span>
          <input className="nx-input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={busy} />
        </label>
        <button className="nx-btn nx-btn-primary" type="submit" disabled={busy}>{busy ? "Adding…" : "Add task"}</button>
      </div>
      {titleError && <p className="nx-error" id="nx-first-task-name-error" role="alert">Name the task first.</p>}
      {saveError && <p className="nx-error" role="alert">We could not add the task. Try again in a moment.</p>}
    </form>
  );
}

function nextStepFor(t: TodayData): NextStep {
  const daysSinceCheckIn = t.lastCheckInAt ? Math.max(0, Math.floor((Date.now() - new Date(t.lastCheckInAt).getTime()) / 86_400_000)) : null;
  return computeNextStep({
    blockedTasks: t.blockedTasks,
    overdueTasks: t.overdueTasks ?? [],
    awaitingDecisions: t.awaitingDecisions,
    urgentIssues: t.urgentIssues,
    urgentRisks: t.urgentRisks,
    staleTasks: t.staleTasks,
    totalTaskCount: t.totalTaskCount,
    datedTaskCount: t.datedTaskCount ?? 0,
    stakeholderCount: t.stakeholderCount ?? 0,
    openTasks: t.openTasks ?? [],
    openTaskCount: t.openTaskCount ?? 0,
    daysSinceCheckIn,
  });
}

/**
 * The one next step, in words, with one button. A check-in is written right
 * here (v250); every other step opens its page in the new design.
 */
function NextStepCard({ step, projectId, readOnly, onCheckedIn }: { step: NextStep; projectId: string; readOnly: boolean; onCheckedIn: () => Promise<void> }) {
  const [writing, setWriting] = useState(false);
  const isCheckIn = step.action?.type === "checkin";
  const href = !step.action || step.action.type === "checkin" ? null : projectHref(projectId, step.action.tab);
  return (
    <section className="nx-card nx-card-pad nx-next" aria-labelledby="nx-next-title">
      <h2 className="nx-eyebrow" id="nx-next-title">Your next step</h2>
      <p className="nx-next-title">{step.title}</p>
      <p className="nx-muted" style={{ marginTop: 4 }}>{step.meta}</p>
      {href && step.action && (
        <Link to={href} className="nx-btn nx-btn-primary" style={{ marginTop: 14 }}>{step.action.button}</Link>
      )}
      {isCheckIn && step.action && !readOnly && (writing
        ? <CheckInForm projectId={projectId} onCancel={() => setWriting(false)} onPosted={async () => { setWriting(false); await onCheckedIn(); }} />
        : <button type="button" className="nx-btn nx-btn-primary" style={{ marginTop: 14 }} onClick={() => setWriting(true)}>{step.action.button}</button>
      )}
    </section>
  );
}

/** Open tasks due in the next 7 days, plus anything late, soonest first. */
export function dueThisWeek(tasks: Task[], todayISO: string): Task[] {
  const limit = new Date(`${todayISO}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + 7);
  const end = limit.toISOString().slice(0, 10);
  return tasks
    .filter((t) => t.status !== "done" && t.due_date && t.due_date.slice(0, 10) <= end)
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!))
    .slice(0, 6);
}

function DueThisWeek({ tasks, projectId }: { tasks: Task[]; projectId: string }) {
  const todayISO = todayKeyInZone();
  const list = dueThisWeek(tasks, todayISO);
  return (
    <section className="nx-card" style={{ overflow: "hidden" }} aria-labelledby="nx-due-title">
      <h2 className="nx-card-title" id="nx-due-title">Due this week</h2>
      {list.length === 0 ? (
        <p className="nx-row nx-muted">Nothing is due this week.</p>
      ) : (
        <ul className="nx-list">
          {list.map((t) => {
            const due = dueState(t.due_date, todayISO)!;
            return (
              <li key={t.id} className="nx-row">
                <span className="nx-avatar" aria-hidden="true">{(t.owner_name || "?").trim().charAt(0).toUpperCase()}</span>
                <div className="nx-row-main">
                  <Link className="nx-row-title" to={taskHref(projectId, t.id)} title={t.title}>{t.title}</Link>
                  <div className="nx-row-sub">{t.owner_name || "No owner yet"} · {fmtDay(t.due_date, { year: false })}</div>
                </div>
                {due.kind !== "soon" && <span className={`nx-pill nx-pill-${due.kind}`}>{due.label}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The charter at a glance: why the project exists, who sponsors it, and where approval stands. */
function CharterCard({ project }: { project: Project }) {
  const [approval, setApproval] = useState<CharterApproval | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    api.getCharterApproval(project.id).then((r) => { if (live) setApproval(r.approval); }).catch(() => { if (live) setApproval(null); });
    return () => { live = false; };
  }, [project.id]);
  const charter = project.charter ?? {};
  const written = hasCharter(charter, project.charter_original_document_id);
  const purpose = charter.purpose?.trim() ?? "";
  const v = approvalView(approval ?? null);
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-charter-glance">
      <h2 className="nx-eyebrow" id="nx-charter-glance">Charter</h2>
      {written ? (
        <>
          <p className="nx-charter-glance">{purpose ? (purpose.length > 160 ? `${purpose.slice(0, 157)}...` : purpose) : "A charter file is attached."}</p>
          <p className="nx-muted nx-people-note">Sponsor: {charter.sponsor?.trim() || "not named yet"}</p>
          {approval !== undefined && <p><span className={`nx-pill nx-pill-${v.tone}`}>{v.label}</span></p>}
        </>
      ) : (
        <p className="nx-muted nx-people-note">No charter yet. It says why the project exists and what it will deliver.</p>
      )}
      <Link to={projectHref(project.id, "charter")} className="nx-btn nx-btn-outline" style={{ marginTop: 10 }}>{written ? "Open the charter" : "Start the charter"}</Link>
    </section>
  );
}

