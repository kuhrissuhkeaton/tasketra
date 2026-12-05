// v186 (redesign Phase 3): the project Overview in the Noon system,
// composed to the approved mockup (overview-noon-system.html) and the
// Phase 0 field map (redesign-phase0-2026-12-01.md §3):
//
//   Next step panel -- the ONE recommendation (computeNextStep, the
//     same ranking the old TodayTab focus card used), the screen's one
//     lime action, plus the quiet Plan-stage lines the mockup carries
//     (baseline capture, stage move) when their facts hold.
//   Where it stands -- four stat cards carrying the exact numbers the
//     retired cockpit gauges were computed from (Phase 0 F-4): tasks
//     done (budget endpoint's taskStats, the cockpit's own source),
//     spent of planned (metrics.ac of budgetAtCompletion), the planned
//     window (plannedWindow over roadmap items, the time gauge's own
//     math), high risks of open (the shared riskExposure scoring).
//   Latest check-in card -- the newest status update from the feed,
//     with Edit (and Delete) on the card itself (Phase 0 O-F20; the
//     editor is multi-line) and Post a check-in jumping to the Feed
//     composer, exactly as the old Next Step card did.
//   Up next / Being watched -- summaries, never full registers (O5):
//     next 3 open tasks soonest first, top 2 open risks by exposure,
//     each with its count line and a link into the owning tab. The
//     full lists and their Reassign actions live in those tabs now
//     (Phase 0 F-5).
//   Milestones -- the next 3 from the same roadmap list the Roadmap
//     tab reads.
//
// Every panel fetches its own data and fails quiet (the cockpit's
// additive rule): a failed read leaves that panel out instead of
// breaking the Overview it sits on. Nothing here writes except the
// check-in card's edit/delete, which reuse the feed's own API calls.

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  api,
  type BudgetData,
  type FeedItem,
  type ProjectStage,
  type Risk,
  type RoadmapItem,
  type Task,
  type TodayData,
} from "../lib/api";
import { computeNextStep } from "../lib/nextStep";
import { StatCard, StatCardRow } from "./StatCard";
import { PencilIcon } from "./PencilIcon";
import { STAGES, STAGE_LABEL } from "./StageRail";
import { plannedWindow } from "../lib/workGroups";
import {
  compareRisksByExposure,
  isHighExposureRisk,
  riskScore,
  LEVEL_LABEL,
  riskExposureFor,
} from "../lib/riskExposure";
import { fmtDay, fmtDayWithWeekday, fmtMoney, todayKeyInZone } from "../lib/format";
import {
  STATED_HEALTH_LABEL,
  STATED_HEALTH_PILL,
  STATED_HEALTH_VALUES,
  type StatedHealth,
} from "../lib/statusEvidence";
import { announce } from "../lib/announce";
import { noteProjectChanged } from "../lib/firstRun";
import { useConfirm } from "./ConfirmDialog";
import { RowActionsMenu } from "./RowActionsMenu";

type BaselineLike = {
  baseline: { lockedAt: string; taskCount: number } | null;
} | null;

function Panel({
  eyebrow,
  title,
  lede,
  children,
}: {
  eyebrow: string;
  title: string;
  lede?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="ov-panel">
      <div className="ov-eyebrow">{eyebrow}</div>
      <h2 className="ov-title">{title}</h2>
      {lede && <p className="ov-lede">{lede}</p>}
      {children}
    </section>
  );
}

/* ---------------- Next step ---------------- */

function NextStepPanel({
  projectId,
  stage,
  baselineData,
  onPostCheckIn,
}: {
  projectId: string;
  stage: ProjectStage;
  baselineData: BaselineLike;
  onPostCheckIn: () => void;
}) {
  const [data, setData] = useState<TodayData | null>(null);
  const [budget, setBudget] = useState<BudgetData | null>(null);
  const [, setParams] = useSearchParams();

  useEffect(() => {
    let live = true;
    api.getToday(projectId).then((d) => { if (live) setData(d); }).catch(() => {});
    api.getBudget(projectId).then((d) => { if (live) setBudget(d); }).catch(() => {});
    return () => { live = false; };
  }, [projectId]);

  if (!data) {
    return (
      <div className="skel-loading-block">
        <div className="skel skel-text" style={{ width: "45%" }} />
        <div className="skel skel-text" style={{ width: "80%" }} />
        <div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} />
      </div>
    );
  }

  const daysSinceCheckIn = data.lastCheckInAt
    ? Math.max(0, Math.floor((Date.now() - new Date(data.lastCheckInAt).getTime()) / 86_400_000))
    : null;
  const nextStep = computeNextStep({
    blockedTasks: data.blockedTasks,
    overdueTasks: data.overdueTasks ?? [],
    awaitingDecisions: data.awaitingDecisions,
    urgentIssues: data.urgentIssues,
    urgentRisks: data.urgentRisks,
    staleTasks: data.staleTasks,
    totalTaskCount: data.totalTaskCount,
    datedTaskCount: data.datedTaskCount ?? 0,
    stakeholderCount: data.stakeholderCount ?? 0,
    openTasks: data.openTasks ?? [],
    openTaskCount: data.openTaskCount ?? 0,
    daysSinceCheckIn,
  });
  const stepAction = nextStep.action;

  // The mockup's quiet lines, each shown only while its facts hold:
  // the baseline capture line belongs to Plan before a baseline
  // exists; the stage-move line names the stage waiting behind it.
  const nextStage = STAGES[STAGES.findIndex((s) => s.id === stage) + 1]?.id ?? null;
  const noBaseline = baselineData != null && baselineData.baseline == null;
  const quietLines: string[] = [];
  if (stage === "plan" && noBaseline) {
    const bac = budget?.budgetAtCompletion ?? null;
    const isCharterStep = nextStep.kind === "awaiting" && /charter/i.test(nextStep.title);
    quietLines.push(
      `Also in Plan: lock the baseline — it captures ${data.totalTaskCount} task${data.totalTaskCount === 1 ? "" : "s"}${bac != null ? ` and the ${fmtMoney(bac)} budget` : ""}${isCharterStep ? " once the charter lands" : ""}.`,
    );
  }
  if (nextStage && noBaseline) {
    quietLines.push(`Stage move to ${STAGE_LABEL[nextStage]} comes after the baseline.`);
  }

  return (
    <section className="ov-panel ov-next" aria-label="Next step">
      <div className="ov-eyebrow">Next step</div>
      <h2 className="ov-title">{nextStep.title}</h2>
      <p className="ov-lede">{nextStep.meta}</p>
      {!nextStep.quiet && stepAction?.type === "tab" && (
        <div className="ov-next-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setParams({ tab: stepAction.tab, ...(stepAction.highlightId ? { highlight: stepAction.highlightId } : {}) })}
          >
            {stepAction.button}
          </button>
        </div>
      )}
      {!nextStep.quiet && stepAction?.type === "checkin" && (
        <div className="ov-next-actions">
          <button type="button" className="btn btn-primary" onClick={onPostCheckIn}>
            {stepAction.button}
          </button>
        </div>
      )}
      {quietLines.length > 0 && (
        <div className="ov-quiet-lines">
          {quietLines.map((line) => (
            <p key={line} className="ov-quiet-line">{line}</p>
          ))}
        </div>
      )}
    </section>
  );
}

/* ---------------- Where it stands (stat cards) ---------------- */

function OverviewStats({ projectId }: { projectId: string }) {
  const [budget, setBudget] = useState<BudgetData | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [items, setItems] = useState<RoadmapItem[] | null>(null);
  const [risks, setRisks] = useState<Risk[] | null>(null);

  useEffect(() => {
    let live = true;
    api.getBudget(projectId).then((d) => { if (live) setBudget(d); }).catch(() => {});
    api.listTasks(projectId).then((d) => { if (live) setTasks(d.tasks); }).catch(() => {});
    api.listRoadmapItems(projectId).then((d) => { if (live) setItems(d.items); }).catch(() => {});
    api.listRisks(projectId).then((d) => { if (live) setRisks(d.risks); }).catch(() => {});
    return () => { live = false; };
  }, [projectId]);

  if (!budget && !tasks && !items && !risks) return null;

  // The cockpit's own precedence (v165): the budget endpoint's
  // taskStats first, the task list as the fallback, so this row can
  // never disagree with the Budget tab.
  const total = budget?.taskStats.totalTasks ?? tasks?.length ?? 0;
  const done = budget?.taskStats.doneTasks ?? tasks?.filter((t) => t.status === "done").length ?? 0;
  const bac = budget?.budgetAtCompletion ?? null;
  const ac = budget?.metrics.ac ?? 0;
  const window = items ? plannedWindow(items) : null;
  const openRisks = (risks ?? []).filter((r) => r.status !== "resolved");
  const highRisks = openRisks.filter((r) => isHighExposureRisk(r)).length;
  const today = todayKeyInZone();

  return (
    <div className="ov-stats">
      <div className="ov-eyebrow">Where it stands</div>
      <StatCardRow
        cards={[
          <StatCard
            key="tasks"
            label="Tasks done"
            value={`${done} of ${total}`}
            context={total === 0 ? "No tasks yet" : done === 0 ? "Nothing started yet" : done === total ? "Everything is done" : `${total - done} still open`}
          />,
          <StatCard
            key="budget"
            label="Spent"
            value={fmtMoney(ac)}
            context={bac != null ? `of ${fmtMoney(bac)} planned` : ac > 0 ? "No budget set to measure against" : "No budget or costs yet"}
          />,
          <StatCard
            key="schedule"
            label={window ? (window.start > today ? "Work starts" : "Work started") : "Schedule"}
            value={window ? fmtDay(window.start, { year: false }) : "—"}
            context={window ? `Runs to ${fmtDay(window.end)}` : "No roadmap dates yet"}
          />,
          <StatCard
            key="risks"
            label="High risks"
            value={`${highRisks}`}
            context={openRisks.length === 0 ? "No open risks" : `of ${openRisks.length} open`}
          />,
        ]}
      />
    </div>
  );
}

/* ---------------- Latest check-in ---------------- */

function CheckInCard({
  projectId,
  onPostCheckIn,
  onOpenFeed,
}: {
  projectId: string;
  onPostCheckIn: () => void;
  onOpenFeed: () => void;
}) {
  const confirmDialog = useConfirm();
  const [latest, setLatest] = useState<FeedItem | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState("");
  const [editHealth, setEditHealth] = useState<StatedHealth | null>(null);

  function load() {
    api
      .getFeed(projectId)
      .then(({ feed }) => {
        setLatest(feed.find((i) => i.type === "status_update") ?? null);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }

  useEffect(() => {
    setLoaded(false);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  if (!loaded) return null;

  const checkInId = latest && typeof latest.meta.id === "string" ? latest.meta.id : null;
  const canEdit = checkInId !== null && latest?.meta.canEdit === true;

  function startEdit() {
    if (!latest) return;
    setEditBody(latest.body || "");
    setEditHealth(latest.health ?? null);
    setEditing(true);
  }

  async function saveEdit() {
    if (!checkInId) return;
    if (!editBody.trim() && !editHealth) return;
    await api.updateStatusUpdate(checkInId, { body: editBody.trim(), health: editHealth });
    setEditing(false);
    announce("Check-in updated.");
    noteProjectChanged(projectId);
    load();
  }

  async function remove() {
    if (!checkInId || !latest) return;
    const label = latest.body ? latest.body.slice(0, 60) : latest.health ? STATED_HEALTH_LABEL[latest.health] : "check-in";
    if (!(await confirmDialog(`Delete check-in "${label}"? You can restore it from Trash.`))) return;
    await api.deleteStatusUpdate(checkInId);
    announce("Deleted.");
    noteProjectChanged(projectId);
    load();
  }

  return (
    <section className="ov-panel" aria-label="Latest check-in">
      <div className="ov-eyebrow">Check-in</div>
      {!latest ? (
        <>
          <h2 className="ov-title">Latest check-in</h2>
          <p className="ov-lede">No check-ins yet. The first one sets the project&apos;s stated status.</p>
          <div className="ov-card-actions">
            <button type="button" className="btn btn-ghost" onClick={onPostCheckIn}>Post a check-in</button>
            <button type="button" className="ov-open-link" onClick={onOpenFeed}>Open the Feed →</button>
          </div>
        </>
      ) : editing ? (
        <>
          <h2 className="ov-title">Edit check-in</h2>
          <div className="status-pill-row" role="group" aria-label="Check-in status">
            {STATED_HEALTH_VALUES.map((h) => (
              <button
                key={h}
                type="button"
                className={`pill status-pill ${STATED_HEALTH_PILL[h]}${editHealth === h ? " status-pill-on" : ""}`}
                aria-pressed={editHealth === h}
                onClick={() => setEditHealth((cur) => (cur === h ? null : h))}
              >
                {STATED_HEALTH_LABEL[h]}
              </button>
            ))}
          </div>
          <textarea
            aria-label="Check-in"
            placeholder="How is the project going?"
            value={editBody}
            onChange={(e) => setEditBody(e.target.value)}
            rows={3}
            style={{ width: "100%", marginTop: 10 }}
          />
          <div className="ov-card-actions">
            <button type="button" className="btn btn-primary" onClick={saveEdit}>Save</button>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <h2 className="ov-title">
            Latest check-in · {fmtDay(latest.ts.slice(0, 10))}
            {latest.health && (
              <>
                {" "}· said <span className={`pill ${STATED_HEALTH_PILL[latest.health]} ov-said-pill`}>{STATED_HEALTH_LABEL[latest.health]}</span>
              </>
            )}
          </h2>
          {latest.body && <blockquote className="ov-quote">{latest.body}</blockquote>}
          <div className="ov-card-actions">
            {canEdit && (
              <button type="button" className="btn btn-ghost pencil-btn" aria-label="Edit check-in" title="Edit check-in" onClick={startEdit}><PencilIcon /></button>
            )}
            <button type="button" className="btn btn-ghost" onClick={onPostCheckIn}>Post a check-in</button>
            {canEdit && checkInId && (
              <RowActionsMenu
                label={`More actions for check-in ${latest.body ? `"${latest.body.slice(0, 40)}"` : ""}`.trim()}
                items={[{ label: "Delete", danger: true, onSelect: remove }]}
              />
            )}
            <button type="button" className="ov-open-link" onClick={onOpenFeed}>Open the Feed →</button>
          </div>
        </>
      )}
    </section>
  );
}

/* ---------------- Up next (tasks summary) ---------------- */

function UpNextPanel({ projectId }: { projectId: string }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [, setParams] = useSearchParams();

  useEffect(() => {
    let live = true;
    api.listTasks(projectId).then((d) => { if (live) setTasks(d.tasks); }).catch(() => {});
    return () => { live = false; };
  }, [projectId]);

  if (!tasks) return null;
  const today = todayKeyInZone();
  const open = tasks.filter((t) => t.status !== "done");
  // Soonest first: dated tasks by due date, then the undated in plan
  // order (the list's own order is the plan's).
  const sorted = [
    ...open.filter((t) => t.due_date).sort((a, b) => (a.due_date! < b.due_date! ? -1 : 1)),
    ...open.filter((t) => !t.due_date),
  ];
  const shown = sorted.slice(0, 3);
  const remaining = sorted.slice(3);
  const firstTaskId = tasks[0]?.id;

  const facts: string[] = [];
  if (remaining.length > 0) {
    if (remaining.every((t) => t.due_date)) facts.push("all dated");
    if (remaining.every((t) => !t.owner_name)) facts.push("none with an owner yet");
  }

  return (
    <Panel eyebrow="Tasks" title="Up next" lede="Soonest first. The full list lives in Tasks.">
      {open.length === 0 ? (
        <p className="ov-lede" style={{ margin: 0 }}>
          {tasks.length === 0 ? "No tasks yet — add the first ones in Tasks." : "All caught up — no open tasks."}
        </p>
      ) : (
        <>
          {shown.map((t) => (
            <div key={t.id} className="ov-row">
              <div className="ov-row-main">
                <button type="button" className="ov-row-title" onClick={() => setParams({ tab: "tasks", highlight: t.id })}>
                  {t.title}
                </button>
                <div className="ov-row-meta">
                  {t.owner_name || "No owner"}
                  {t.id === firstTaskId ? " · first task of the plan" : ""}
                </div>
              </div>
              {t.due_date && (
                <span className={t.due_date < today ? "pill pill-red" : "pill ov-due-pill"}>
                  {t.due_date < today ? "Overdue " : "Due "}{fmtDay(t.due_date, { year: false })}
                </span>
              )}
            </div>
          ))}
          <p className="ov-more">
            {remaining.length > 0
              ? `${remaining.length} more task${remaining.length === 1 ? "" : "s"}${facts.length > 0 ? `, ${facts.join(", ")}` : ""} · `
              : "That's everything open · "}
            <button type="button" className="ov-open-link" onClick={() => setParams({ tab: "tasks" })}>Open Tasks →</button>
          </p>
        </>
      )}
    </Panel>
  );
}

/* ---------------- Being watched (risks summary) ---------------- */

function BeingWatchedPanel({ projectId }: { projectId: string }) {
  const [risks, setRisks] = useState<Risk[] | null>(null);
  const [, setParams] = useSearchParams();

  useEffect(() => {
    let live = true;
    api.listRisks(projectId).then((d) => { if (live) setRisks(d.risks); }).catch(() => {});
    return () => { live = false; };
  }, [projectId]);

  if (!risks) return null;
  const open = risks.filter((r) => r.status !== "resolved");
  const sorted = [...open].sort(compareRisksByExposure);
  const shown = sorted.slice(0, 2);
  const high = open.filter((r) => isHighExposureRisk(r)).length;

  return (
    <Panel eyebrow="Risks" title="Being watched" lede="Highest exposure first.">
      {open.length === 0 ? (
        <p className="ov-lede" style={{ margin: 0 }}>No open risks right now.</p>
      ) : (
        <>
          {shown.map((r) => {
            const score = riskScore(r);
            return (
              <div key={r.id} className="ov-row">
                <div className="ov-row-main">
                  <button type="button" className="ov-row-title" onClick={() => setParams({ tab: "risks", highlight: r.id })}>
                    {r.title}
                  </button>
                  <div className="ov-row-meta">{r.mitigation?.trim() ? r.mitigation : "Mitigation in the register"}</div>
                </div>
                <span className="pill ov-score-pill">{score != null ? `Score ${score}` : LEVEL_LABEL[riskExposureFor(r)]}</span>
              </div>
            );
          })}
          <p className="ov-more">
            {high > 0 ? `${high} high risk${high === 1 ? "" : "s"} in total · ` : `${open.length} open in total · `}
            <button type="button" className="ov-open-link" onClick={() => setParams({ tab: "risks" })}>Open Risks →</button>
          </p>
        </>
      )}
    </Panel>
  );
}

/* ---------------- Milestones ---------------- */

function MilestonesStrip({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<RoadmapItem[] | null>(null);

  useEffect(() => {
    let live = true;
    api.listRoadmapItems(projectId).then((d) => { if (live) setItems(d.items); }).catch(() => {});
    return () => { live = false; };
  }, [projectId]);

  if (!items) return null;
  const milestones = items
    .filter((i) => i.type === "milestone" && i.status !== "done" && (i.start_date || i.end_date))
    .map((i) => ({ item: i, date: (i.start_date ?? i.end_date)! }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (milestones.length === 0) return null;
  const shown = milestones.slice(0, 3);
  const more = milestones.length - shown.length;

  return (
    <div className="ov-milestones">
      <div className="ov-eyebrow">Milestones</div>
      <div className="ov-miles">
        {shown.map(({ item, date }, idx) => {
          const isLast = idx === shown.length - 1;
          const note = item.description?.trim() || "";
          const moreNote = isLast && more > 0 ? `${more} more milestone${more === 1 ? "" : "s"} after this` : "";
          return (
            <div key={item.id} className="ov-mile">
              <div className="ov-mile-when">{fmtDayWithWeekday(date)}</div>
              <div className="ov-mile-what">{item.title}</div>
              {(note || moreNote) && (
                <div className="ov-mile-where">{[note, moreNote].filter(Boolean).join(" · ")}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- The composed Overview ---------------- */

export function ProjectOverview({
  projectId,
  stage,
  baselineData,
  onPostCheckIn,
  onOpenFeed,
}: {
  projectId: string;
  stage: ProjectStage;
  baselineData: BaselineLike;
  onPostCheckIn: () => void;
  onOpenFeed: () => void;
}) {
  return (
    <div>
      <NextStepPanel projectId={projectId} stage={stage} baselineData={baselineData} onPostCheckIn={onPostCheckIn} />
      <OverviewStats projectId={projectId} />
      <CheckInCard projectId={projectId} onPostCheckIn={onPostCheckIn} onOpenFeed={onOpenFeed} />
      <div className="ov-cols">
        <UpNextPanel projectId={projectId} />
        <BeingWatchedPanel projectId={projectId} />
      </div>
      <MilestonesStrip projectId={projectId} />
    </div>
  );
}
