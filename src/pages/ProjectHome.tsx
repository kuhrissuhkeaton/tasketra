import { useEffect, useState, useRef, useId, Fragment } from "react";
import { useParams, useSearchParams, useNavigate, useLocation, Link } from "react-router-dom";
import { api, ApiError, type Project, type Task, type Stakeholder, type Decision, type DecisionRecord, type Issue, type Risk, type Assumption, type Dependency, type ChangeRequest, type Lesson, type WeeklyReport, type BudgetData, type CostEntry, type FeedItem, type TrashItem, type ProjectMember, type Meeting, type MeetingActionItem, type ProjectDocument, type StorageUsage, type RoadmapItem, type RoadmapItemType, type StakeholderInterest, type StakeholderContactMethod, type ProcurementItem, type CommPlanItem, type Objective, type KeyResult, type RiskTaskLink, type IssueTaskLink, type TaskTaskLink, type ProjectStage, type BaselineData, type CharterApproval, type ExampleDataCounts } from "../lib/api";
import { RowActionsMenu } from "../components/RowActionsMenu";
import { ShareBox } from "../components/ShareBox";
import { QuickAddForm } from "../components/QuickAddForm";
import { PencilIcon } from "../components/PencilIcon";
import { RoadmapTimeline, ROADMAP_TYPE_LABEL, ROADMAP_STATUS_LABEL } from "../components/RoadmapTimeline";
import { DateField } from "../components/DateField";
import { fmtRoadmapRange } from "../lib/roadmapDates";
import { phaseProgress } from "../lib/phaseProgress";
import { mailtoHref, telHref } from "../lib/contactLinks";
import { LEVEL_LABEL, SCORE_LABEL, isHighExposureRisk, riskExposureFor, riskScore, sortRisks, risksNeedingALook, isRiskSort, RISK_SORT_LABEL, type RiskSort } from "../lib/riskExposure";
import { ApplyTemplateDrawer } from "../components/ApplyTemplateDrawer";
import { SaveTemplateDrawer } from "../components/SaveTemplateDrawer";
import { StakeholderGrid } from "../components/StakeholderGrid";
import { HelpCircle } from "../components/HelpCircle";
import { RaciTab } from "../components/RaciTab";
import { RiskMatrix } from "../components/RiskMatrix";
import { tasksToICS, downloadICS } from "../lib/ics";
import { fmtDay, fmtDayWithWeekday, fmtMoment, fmtTaskDates, fmtMoney, fmtPct, fmtRatio, fmtBytes, todayKeyInZone } from "../lib/format";
import { localDateKey } from "../lib/today";
import { capacityLevel, CAPACITY_LABEL, CAPACITY_PILL, type CapacityLevel } from "../lib/capacity";
import { useAuth } from "../lib/auth-context";
import { AppSidebar } from "../components/AppSidebar";
import { ContentSheet } from "../components/ContentSheet";
import { STRIP_TABS, groupOf, sectionLabel, hiddenSections, visibleGroups } from "../lib/projectNav";
import { useConfirm } from "../components/ConfirmDialog";
import { WhoPicker, ownerPickToBody, type OwnerPick } from "../components/WhoPicker";
import { RegisterRow, RegisterEmpty } from "../components/ui";
import { StatCards, StatCard, LayerGroup, HowItWorks, TeachEmpty, useLayerOpen, badgeCount } from "../components/Layered";
import { daysUntil, lateFlag, expiryFlag } from "../lib/rowFlags";
import { STATED_HEALTH_LABEL, STATED_HEALTH_PILL, STATED_HEALTH_VALUES, type StatedHealth } from "../lib/statusEvidence";
import { healthReasonsLine, type HealthReason } from "../lib/healthLabels";
import { groupTasks, groupOfTask, isTaskSort, TASK_SORT_LABEL, TASK_GROUPS_OPEN_BY_DEFAULT, type TaskSort, type TaskGroupId } from "../lib/taskGroups";
import { avatarColor, initials } from "../lib/avatar";
import { TourOverlay, useProductTour } from "../components/ProductTour";
import { FirstRunChecklist } from "../components/FirstRunChecklist";
import { DoingTour } from "../components/DoingTour";
import { readDoingTour } from "../lib/doingTour";
import { useDelight, isEggFeedItem, fastAnswerMinutes } from "../lib/delight";
import { noteProjectActivity, noteProjectChanged, PROJECT_CHANGED_EVENT } from "../lib/firstRun";
import { StageRail, StageChip, STAGE_LABEL } from "../components/StageRail";
import { ProjectSetupPicker } from "../components/ProjectSetup";
import { useIsScrollable } from "../lib/scrollRegion";
import { announce } from "../lib/announce";
import { AddForm } from "../components/AddForm";
import CalmHome from "../components/CalmHome";
import { StatusTier } from "../components/StatusTier";
import type { ReactNode } from "react";
import { ProjectSidebarNav } from "../components/ProjectSidebarNav";
import { CharterTab } from "../components/CharterTab";
import { BaselineCard } from "../components/BaselineCard";
import { EscalationSettings } from "../components/EscalationSettings";
import { HealthStrip } from "../components/HealthStrip";
import { ProjectOverview } from "../components/ProjectOverview";
import { isTabHidden, defaultTasksView, hiddenTabLabels, parseExtraTabs, SIZE_LABEL, type ProjectSize, type ProjectApproach } from "../lib/projectView";
import { useDocumentTitle } from "../lib/documentTitle";
import { entityLabel } from "../lib/entityLabels";
import { QualityTab } from "./project/QualityTab";
import { ComplianceTab } from "./project/ComplianceTab";


export type Tab = "home" | "roadmap" | "tasks" | "charter" | "okrs" | "issues" | "risks" | "assumptions" | "dependencies" | "quality" | "compliance" | "budget" | "meetings" | "documents" | "stakeholders" | "decisions" | "team" | "raci" | "procurement" | "comms" | "closure" | "report" | "templates" | "export" | "connections" | "trash";

// Tabs built around a wide table (the vendor list has ten columns). They get a
// wider column than the 960px used for forms and prose, so the table fits
// without a sideways scrollbar. See .project-main-tables in index.css.
const TABLE_TABS: ReadonlySet<Tab> = new Set<Tab>([
  "roadmap", "tasks", "issues", "risks", "assumptions", "dependencies", "quality", "compliance",
  "budget", "meetings", "documents", "stakeholders", "decisions", "team", "procurement", "comms",
]);

function daysAgo(dateStr: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24)));
}

/** The wait on a decision request, in words (v160, F-16): "asked today"
 *  on day zero, "waiting 1 day" / "waiting 5 days" after that. */
function waitWords(dateStr: string): string {
  const n = daysAgo(dateStr);
  if (n <= 0) return "asked today";
  return `waiting ${n} day${n === 1 ? "" : "s"}`;
}

// DATE columns come back from the API as full ISO timestamps
// ("2026-08-01T00:00:00.000Z"), not bare date strings -- slicing to the
// first 10 chars before re-appending a time keeps this safe for both that
// shape and a plain "2026-08-01" string (appending straight onto an
// already-complete ISO string produces "...ZT00:00:00", which silently
// parses to Invalid Date instead of throwing).
function toLocalDate(d: string): Date {
  return new Date(`${d.slice(0, 10)}T00:00:00`);
}

// Flattens a parent/child task list into an ordered, indented row list (a
// pre-order tree walk) so a plain HTML table can render a WBS-style outline
// without nested <table> markup. Top-level order follows whatever order the
// API returned; each task's children are inserted immediately after it.
function buildTaskRows(tasks: Task[]): { task: Task; depth: number }[] {
  const byParent = new Map<string | null, Task[]>();
  for (const t of tasks) {
    const key = t.parent_task_id || null;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key)!.push(t);
  }
  const rows: { task: Task; depth: number }[] = [];
  function walk(parentId: string | null, depth: number) {
    for (const t of byParent.get(parentId) || []) {
      rows.push({ task: t, depth });
      walk(t.id, depth + 1);
    }
  }
  walk(null, 0);
  return rows;
}

// Scrolls a just-arrived-at row into view and gives it a brief flash, used
// when a tab is opened via a "jump to this item" link (e.g. clicking a
// blocked task on Today's attention list) rather than by browsing here
// directly. The ref map is keyed by item id and populated by both a row's
// read state and its edit state (same key, different <tr>), so the jump
// still finds the row after startEdit() swaps which one is rendered.
function useRowHighlight() {
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  function setRowRef(id: string, el: HTMLElement | null) {
    if (el) rowRefs.current.set(id, el);
    else rowRefs.current.delete(id);
  }
  function jumpTo(id: string) {
    requestAnimationFrame(() => {
      const el = rowRefs.current.get(id);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("row-jump-highlight");
      setTimeout(() => el.classList.remove("row-jump-highlight"), 1600);
    });
  }
  return { setRowRef, jumpTo };
}

const STATUS_LABEL: Record<Task["status"], string> = {
  not_started: "Not started",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};

const ISSUE_STATUS_LABEL: Record<Issue["status"], string> = {
  open: "Open",
  in_progress: "In progress",
  resolved: "Resolved",
};

const SEVERITY_LABEL: Record<Issue["severity"], string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

const SEVERITY_PILL: Record<Issue["severity"], string> = {
  low: "pill-green",
  medium: "pill-gold",
  high: "pill-red",
  critical: "pill-red",
};

const RISK_STATUS_LABEL: Record<Risk["status"], string> = {
  open: "Open",
  monitoring: "Monitoring",
  resolved: "Resolved",
};

const EXPOSURE_PILL: Record<"low" | "medium" | "high", string> = {
  low: "pill-green",
  medium: "pill-gold",
  high: "pill-red",
};

// Navigation lives in lib/projectNav.ts: six groups, each a row of section pills.
// `?tab=<id>` still names the screen, so every old link keeps working.

export default function ProjectHome() {
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "home";
  const highlightId = params.get("highlight");
  const [project, setProject] = useState<Project | null>(null);
  // v150: bumped whenever a tab reports a change on this project, so the
  // health strip refetches in place instead of waiting for a tab switch.
  const [healthNonce, setHealthNonce] = useState(0);
  useEffect(() => {
    if (!id) return;
    const onChanged = (e: Event) => {
      if ((e as CustomEvent).detail?.projectId === id) setHealthNonce((n) => n + 1);
    };
    window.addEventListener(PROJECT_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(PROJECT_CHANGED_EVENT, onChanged);
  }, [id]);
  const { user } = useAuth();
  // v161: a first project created from v161 on carries a doing-tour record;
  // when one exists it takes the guide slot in the page head and the older
  // first-run checklist (pre-v161 accounts) steps aside.
  const doingTourState = user && id ? readDoingTour(user.id, id) : null;
  const location = useLocation();
  const navigate = useNavigate();
  const tour = useProductTour((tourTab) => setParams({ tab: tourTab }));

  // Refetch when the tab changes too, not just when the project does: the
  // header reads this object for the stage chip and the "Nothing here yet"
  // banner (content_count / last_activity_at), and work added in one tab must
  // clear that banner when the person moves to another tab. Fetched once on
  // mount, the banner outlived the emptiness it described.
  // v156: healthNonce joins the deps for the same reason within a tab --
  // adding the first task (or risk, or check-in) fires the project-changed
  // event the health strip already listens to, and the banner must clear in
  // place too, not only after a tab switch.
  useEffect(() => {
    if (id) {
      api.getProject(id).then(({ project }) => setProject(project)).catch((e: unknown) => {
        // The server answers 404 for a project that is missing or not shared with this person.
        const status = (e as { status?: number } | null)?.status;
        if (status === 404 || status === 403) navigate("/not-found", { replace: true });
        else throw e;
      });
    }
  }, [id, tab, healthNonce]);

  // Started by Dashboard's first-project flow, or Resources' "Replay the
  // tour" link, both of which pass startTour via router state rather than
  // a query param (so it can't be triggered by pasting/bookmarking a URL).
  // Consumed once, then cleared from history state so back/forward
  // navigation doesn't replay it.
  useEffect(() => {
    const navState = location.state as { startTour?: boolean; forceReplay?: boolean } | null;
    if (!navState?.startTour || !id) return;
    if (navState.forceReplay || !user?.tour_completed_at) {
      tour.start();
    }
    navigate(location.pathname + location.search, { replace: true, state: null });
    // Deliberately narrow: `tour` and `navigate` are new references most
    // renders, and including them here would replay the tour or loop on
    // the state-clearing navigate() call below.
  }, [location.state, id, user]);

  // Browser-tab title: "<view> | <project> | Tasketra" (just the project name on the Home view).
  const titleTabLabel = sectionLabel(tab);
  useDocumentTitle(project?.name ? (titleTabLabel && tab !== "home" ? `${titleTabLabel} | ${project.name}` : project.name) : null);

  if (!id) return null;
  const projectId: string = id;

  // Size hides tabs (never data). The product tour and "show all tabs" both
  // reveal everything, and the tab someone is on is never hidden from them.
  const size: ProjectSize = project?.size ?? "full";
  const approach: ProjectApproach = project?.approach ?? "hybrid";
  const showAll = (project?.show_all_tabs ?? false) || tour.active;
  // v171: the pieces a light project has grown back in place (extra_tabs),
  // and the calm home it opens on while it stays light with "show all" off.
  const extraTabs = parseExtraTabs(project?.extra_tabs);
  const onCalmHome = size === "light" && !showAll && tab === "home";
  const navGroups = visibleGroups(tab, size, showAll, extraTabs);

  async function showAllTabs() {
    await api.updateProject(projectId, { show_all_tabs: true });
    setProject((p) => (p ? { ...p, show_all_tabs: true } : p));
  }

  // v171 grow-in-place: record the piece on the project, then open it. If
  // the save fails the tab still opens for this visit (the current tab is
  // never hidden); it just won't stick in the nav.
  async function growTab(tabId: string) {
    if (!extraTabs.includes(tabId)) {
      const next = JSON.stringify([...extraTabs, tabId]);
      try {
        await api.updateProject(projectId, { extra_tabs: next });
        setProject((p) => (p ? { ...p, extra_tabs: next } : p));
      } catch {
        /* open anyway */
      }
    }
    setParams({ tab: tabId as Tab });
  }
  const activeGroup = groupOf(tab);
  // v174: the breadcrumb shows on every tab (it used to vanish on the
  // strip views, so the orientation aid came and went). Strip views (the
  // old top row) still keep the project name as the heading; every other
  // view uses the view name as the heading.
  const viewLabel: string | null = sectionLabel(tab);
  const stripHeading = STRIP_TABS.has(tab);

  // v172: the sidebar's Decisions badge. Refetched on the same triggers
  // as the project itself (tab change, project-changed event).
  const [decisionsWaiting, setDecisionsWaiting] = useState(0);
  useEffect(() => {
    if (!id) return;
    let live = true;
    api
      .listDecisions(id)
      .then(({ decisions }) => {
        if (live) setDecisionsWaiting(decisions.filter((d) => d.status === "open").length);
      })
      .catch(() => {
        /* badge just stays as it was */
      });
    return () => {
      live = false;
    };
  }, [id, tab, healthNonce]);

  // v174: the sidebar's "More sections" list offers every section the
  // size view still hides, on any size (it was a Light-only grow row
  // before, one of three mechanisms doing this job; see projectNav's
  // hiddenSections).
  const sidebarGrowPieces = hiddenSections(size, showAll, extraTabs);

  return (
    <div className="project-shell">
      <AppSidebar>
        <ProjectSidebarNav
          projectId={projectId}
          projectName={project?.name || "Project"}
          stageLabel={project?.stage ? STAGE_LABEL[project.stage] : null}
          groups={navGroups}
          activeTab={tab}
          activeGroupId={activeGroup}
          decisionsWaiting={decisionsWaiting}
          growPieces={sidebarGrowPieces}
          onOpenTab={(t) => setParams({ tab: t as Tab })}
          onGrow={(t) => void growTab(t)}
        />
      </AppSidebar>

      <main id="main-content" className={`project-main${TABLE_TABS.has(tab) ? " project-main-tables" : ""}`}>
        <ContentSheet>
        {viewLabel && (
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <ol>
              <li><Link to="/app/projects">Projects</Link></li>
              <li className="breadcrumb-project"><Link to={`/app/projects/${id}`}>{project?.name || "Project"}</Link></li>
              <li aria-current="page">{viewLabel}</li>
            </ol>
          </nav>
        )}
        {/* v227: the head is two deliberate parts — a title block (the
            title, with a meta row tight under it) and the Learn card
            docked in its own slot at the right, top aligned with the
            title. The card renders nothing once dismissed or finished,
            and the title block then takes the full width. */}
        <div className="page-head project-page-head">
          <div className="project-head-main">
            <h1>{stripHeading ? (project?.name || "Project") : (viewLabel ?? (project?.name || "Project"))}</h1>
            <div className="project-head-meta">
              <div className="page-head-actions">
                <StageChip stage={project?.stage} />
                {/* v174: the one-item "Project actions" (⋯) menu is gone --
                    Trash is a real section in the sidebar's Wrap up group. */}
              </div>
              {/* v227: the health strip joins the meta row, unboxed —
                  the verdict first, the stated check-in after it, the
                  order the Overview's status tier presents them. On the
                  home tab the tier itself carries them (HomeTab). */}
              {id && !onCalmHome && tab !== "home" && <HealthStrip projectId={id} refreshKey={`${tab}:${healthNonce}`} onOpenTab={(t) => setParams({ tab: t })} isOwner={project?.is_owner ?? false} bare />}
            </div>
          </div>
          {user &&
            (doingTourState ? (
              <DoingTour
                userId={user.id}
                projectId={id}
                hidden={tour.active}
                refreshKey={tab}
                onOpenTab={(t) => setParams({ tab: t })}
              />
            ) : (
              <FirstRunChecklist
                userId={user.id}
                projectId={id}
                tab={tab}
                hidden={tour.active || (tab === "home" && !onCalmHome)}
                onOpenTab={(t) => setParams({ tab: t })}
              />
            ))}
        </div>

        {project && project.content_count === 0 && !project.last_activity_at && !onCalmHome && (
          <div className="callout" role="note">
            <strong>Nothing here yet.</strong> This project was created {fmtMoment(project.created_at, null, { dayOnly: true })} and
            nothing has been added to it — it hasn&apos;t been deleted or emptied. When you add tasks,
            risks, issues, decisions, or documents, they&apos;ll show up here. If you were expecting to
            find work in this project, it was most likely never saved here; check your other projects
            from the <Link to="/app/projects">Projects page</Link>.
          </div>
        )}

        {/* v172/v227: the health strip lives in the page head's meta row
            (above); on the standard/full home the StatusTier carries it
            instead (HomeTab), and the calm home has none. */}

        {/* v172: project navigation moved into the sidebar
            (ProjectSidebarNav); the two stacked tab bars that used to
            sit here are gone. ?tab= routing is unchanged. */}

        {tab === "home" && onCalmHome ? (
          <CalmHome
            projectId={id}
            isOwner={project?.is_owner ?? false}
            size={size}
            extraTabs={extraTabs}
            onOpenTab={(t) => setParams({ tab: t as Tab })}
            onShowAllTabs={showAllTabs}
            onGrowTab={growTab}
          />
        ) : tab === "home" ? (
          <HomeTab
            projectId={id}
            projectName={project?.name || "Project"}
            isOwner={project?.is_owner ?? false}
            purpose={project?.charter?.purpose}
            stage={project?.stage ?? "initiate"}
            size={size}
            showAll={project?.show_all_tabs ?? false}
            extraTabs={extraTabs}
            onShowAllTabs={showAllTabs}
            onGrowTab={growTab}
            onStageChange={(stage: ProjectStage) => setProject((p) => (p ? { ...p, stage } : p))}
            onOpenTab={(t) => setParams({ tab: t })}
            statusRefreshKey={`${healthNonce}`}
            statusChecklist={
              user && !doingTourState ? (
                <FirstRunChecklist
                  userId={user.id}
                  projectId={id}
                  tab="home"
                  hidden={tour.active}
                  onOpenTab={(t) => setParams({ tab: t })}
                />
              ) : undefined
            }
          />
        ) : null}
        {tab === "roadmap" && <RoadmapTab projectId={id} isOwner={project?.is_owner ?? false} showBudget={!isTabHidden("budget", size, showAll, extraTabs)} />}
        {tab === "tasks" && <TasksTab projectId={id} defaultView={defaultTasksView(approach)} projectName={project?.name || "Project"} highlightId={tab === "tasks" ? highlightId : null} />}
        {tab === "charter" && (
          <CharterTab
            projectId={id}
            projectName={project?.name || "Project"}
            charter={project?.charter ?? {}}
            isOwner={project?.is_owner ?? false}
            size={size}
            showAll={showAll}
            okrsVisible={!isTabHidden("okrs", size, showAll, extraTabs)}
            pmName={project?.owner_name ?? null}
            charterOriginalDocumentId={project?.charter_original_document_id ?? null}
            onSaved={(charter) => setProject((p) => (p ? { ...p, charter } : p))}
            onOriginalChange={(documentId) => setProject((p) => (p ? { ...p, charter_original_document_id: documentId } : p))}
            onOpenTab={(t) => setParams({ tab: t })}
          />
        )}
        {tab === "okrs" && <OkrsTab projectId={id} projectName={project?.name || "Project"} />}
        {tab === "issues" && <IssuesTab projectId={id} projectName={project?.name || "Project"} highlightId={tab === "issues" ? highlightId : null} />}
        {tab === "risks" && <RisksTab projectId={id} projectName={project?.name || "Project"} highlightId={tab === "risks" ? highlightId : null} />}
        {tab === "assumptions" && <AssumptionsTab projectId={id} projectName={project?.name || "Project"} />}
        {tab === "dependencies" && <DependenciesTab projectId={id} projectName={project?.name || "Project"} />}
        {tab === "quality" && <QualityTab projectId={id} />}
        {tab === "compliance" && <ComplianceTab projectId={id} />}
        {tab === "budget" && <BudgetTab projectId={id} onOpenTab={(t) => setParams({ tab: t })} />}
        {tab === "meetings" && <MeetingsTab projectId={id} projectName={project?.name || "Project"} />}
        {tab === "documents" && <DocumentsTab projectId={id} />}
        {tab === "stakeholders" && <StakeholdersTab projectId={id} projectName={project?.name || "Project"} />}
        {tab === "raci" && <RaciTab projectId={id} />}
        {tab === "decisions" && <DecisionsTab projectId={id} projectName={project?.name || "Project"} />}
        {tab === "team" && <TeamTab projectId={id} isOwner={project?.is_owner ?? false} onSetupChange={(patch) => setProject((p) => (p ? { ...p, ...patch } : p))} />}
        {tab === "procurement" && <ProcurementTab projectId={id} projectName={project?.name || "Project"} />}
        {tab === "comms" && <CommsPlanTab projectId={id} projectName={project?.name || "Project"} />}
        {tab === "closure" && <ClosureTab projectId={id} />}
        {tab === "report" && <ReportTab projectId={id} projectName={project?.name || "Project"} />}
        {tab === "templates" && <TemplatesTab projectId={id} projectName={project?.name || "project"} />}
        {tab === "export" && <ExportTab projectId={id} projectName={project?.name || ""} />}
        {tab === "connections" && <ConnectionsTab projectId={id} />}
        {tab === "trash" && <TrashTab projectId={id} />}
        </ContentSheet>
      </main>

      {tour.active && (
        <TourOverlay
          step={tour.step}
          stepIndex={tour.stepIndex}
          totalSteps={tour.totalSteps}
          onNext={tour.next}
          onSkip={tour.skip}
        />
      )}
    </div>
  );
}

function HomeTab({ projectId, projectName, isOwner, purpose, stage, size, showAll, extraTabs, onShowAllTabs, onGrowTab, onStageChange, onOpenTab, statusChecklist, statusRefreshKey }: {
  projectId: string;
  projectName: string;
  isOwner: boolean;
  purpose?: string;
  stage: ProjectStage;
  size: ProjectSize;
  showAll: boolean;
  extraTabs: string[];
  onShowAllTabs: () => void;
  onGrowTab: (tab: string) => void;
  onStageChange: (stage: ProjectStage) => void;
  onOpenTab: (tab: string) => void;
  statusChecklist?: ReactNode;
  statusRefreshKey?: string;
}) {
  const [view, setView] = useState<"overview" | "feed">("overview");
  // v174 fix pass (D2): the snapshot card's "Share by link" opens the real
  // share controls (the same ShareBox the snapshot page itself carries),
  // inline in the card -- the button used to be a second link to the print
  // view, promising a share flow it never started.
  const [shareOpen, setShareOpen] = useState(false);
  // v150: the Next Step card's "Write a check-in" jumps to the Feed composer.
  const [feedFocusNonce, setFeedFocusNonce] = useState(0);
  function goToCheckIn() {
    setView("feed");
    setFeedFocusNonce((n) => n + 1);
  }
  const [baselineData, setBaselineData] = useState<BaselineData | null>(null);
  useEffect(() => {
    let live = true;
    api.getBaseline(projectId).then((d) => { if (live) setBaselineData(d); }).catch(() => {});
    return () => { live = false; };
  }, [projectId]);
  return (
    <div>
      {/* v172: one status tier leads the home — verdict, progress,
          decisions waiting, the quiet notice lines, and the setup
          checklist as its action row. The banners that used to stack
          above the cockpit now live inside it as plain lines. */}
      <StatusTier
        projectId={projectId}
        projectName={projectName}
        stage={stage}
        purpose={purpose}
        sizeLabel={size !== "full" && !showAll ? SIZE_LABEL[size] : null}
        hiddenCount={hiddenTabLabels(size, extraTabs).length}
        isOwner={isOwner}
        baselineData={baselineData}
        checklist={statusChecklist}
        refreshKey={statusRefreshKey}
        onOpenTab={onOpenTab}
        onShowAllTabs={onShowAllTabs}
      />
      {purpose && (
        <p className="home-purpose">
          <span className="home-purpose-label">Purpose</span>
          {purpose}
        </p>
      )}

      {/* v186 (Phase 3): the stage rail sits under the headline again,
          where the approved mockup puts the stepper (Phase 0 O-F5);
          v150 had moved it below the content when the page led with a
          different card. Its checklist and move flow are unchanged. */}
      <div style={{ marginBottom: 24 }}>
        <StageRail projectId={projectId} isOwner={isOwner} onStageChange={onStageChange} onOpenTab={onOpenTab} />
      </div>
      {/* v186 (Phase 3): the old Today/Feed toggle is gone. The Overview
          IS the home now (ProjectOverview: next step, stat cards, latest
          check-in, summaries, milestones); the Feed is one click away
          from the check-in card and returns the same way. */}
      {view === "overview" ? (
        <ProjectOverview
          projectId={projectId}
          stage={stage}
          baselineData={baselineData}
          onPostCheckIn={goToCheckIn}
          onOpenFeed={() => setView("feed")}
        />
      ) : (
        <>
          <button type="button" className="btn-link ov-back-link" onClick={() => setView("overview")}>
            ← Back to Overview
          </button>
          <FeedTab projectId={projectId} focusComposerNonce={feedFocusNonce} />
        </>
      )}


      {/* v174: the client snapshot gets a proper card (it was one small
          link under this card, the only door it had). Client Snapshot is
          also a section in the sidebar's Wrap up group now. */}
      <div className="snapshot-card">
        <div>
          <h3 className="snapshot-card-title">Client snapshot</h3>
          <p className="muted snapshot-card-text">
            A read-only page with the status you have stated, the gauges and what needs them,
            ready to share with a sponsor.
          </p>
        </div>
        <div className="snapshot-card-actions">
          <Link className="btn btn-primary" to={`/app/projects/${projectId}/print/snapshot`}>Open the client snapshot</Link>
          {isOwner && (
            <button className="btn btn-ghost" type="button" aria-expanded={shareOpen} onClick={() => setShareOpen((v) => !v)}>Share by link</button>
          )}
        </div>
        {isOwner && shareOpen && (
          <ShareBox
            projectId={projectId}
            kind="snapshot"
            recipientsSee="They see the status you stated at your last check-in, how much of the work, time and budget is used, the milestones, the top three things being watched, and any open decisions a stakeholder owns. Task lists, registers and other projects are never included."
          />
        )}
      </div>
      {/* v174: the "All sections" directory is gone (it re-rendered the
          whole sidebar a second time on this page; the sidebar is the
          single section index now). What remains here is the one "More
          sections" pattern: the sections this project's size hides, each
          with an Add action that grows it in place and opens it -- the
          same list the sidebar tail offers. */}
      {hiddenSections(size, showAll, extraTabs).length > 0 && (
        <div className="today-section" style={{ marginTop: 28 }}>
          <h4>More sections</h4>
          <p className="muted" style={{ marginTop: 0 }}>
            Hidden by the {SIZE_LABEL[size]} view. Add one and it joins this project&apos;s sidebar.
          </p>
          <div className="more-sections-row">
            {hiddenSections(size, showAll, extraTabs).map((s) => (
              <button key={s.id} type="button" className="calm-chip" onClick={() => onGrowTab(s.id)}>
                + {s.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function FeedTab({ projectId, focusComposerNonce = 0 }: { projectId: string; focusComposerNonce?: number }) {
  const { user } = useAuth();
  const confirmDialog = useConfirm();
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [editingCheckInId, setEditingCheckInId] = useState<string | null>(null);
  const [editCheckInBody, setEditCheckInBody] = useState("");
  const [editCheckInHealth, setEditCheckInHealth] = useState<StatedHealth | null>(null);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  // v151 (Part B2): the composer shows its work while a check-in posts --
  // before, the button sat still and unchanged until the item appeared, so
  // a slow save looked like nothing had happened.
  const [posting, setPosting] = useState(false);
  // Stated status (v143): the composer pre-selects the project's computed
  // health as a suggestion (the same rollup HealthStrip shows, via the same
  // portfolio call). Picking another pill overrides it; clicking the
  // selected pill again clears it, and the post is a plain note as before.
  const [suggested, setSuggested] = useState<StatedHealth | null>(null);
  const [selected, setSelected] = useState<StatedHealth | null>(null);
  const pickedRef = useRef(false);
  const composerRef = useRef<HTMLInputElement>(null);
  // R3 (plan §2.3 C3): the composer's evidence phrases come from the
  // engine's reason codes on the portfolio payload — the same codes
  // every summary surface phrases. The composer's old client-side
  // re-derivation (blocked-task and quiet-day counts, which are NOT
  // engine inputs, counted against a UTC "today") is removed.
  const [healthReasons, setHealthReasons] = useState<HealthReason[]>([]);
  // v161, Egg 1: on a project with no check-in yet, the composer's button
  // briefly reads "First word in." before settling to "Post" -- a small
  // nod that the first check-in is a moment. Once any status update exists
  // in the feed (including one just posted), the egg never shows again.
  // v163: Egg 1 rides the Delight toggle like every egg.
  const { enabled: delight } = useDelight();
  const [eggSettled, setEggSettled] = useState(false);
  const hasCheckin = feed.some((i) => i.type === "status_update");
  useEffect(() => {
    if (loading || hasCheckin || eggSettled) return;
    const t = setTimeout(() => setEggSettled(true), 2400);
    return () => clearTimeout(t);
  }, [loading, hasCheckin, eggSettled]);
  const postLabel = posting ? "Posting…" : delight && !loading && !hasCheckin && !eggSettled ? "First word in." : "Post";

  // Arriving via the Next Step card's "Write a check-in" lands with the
  // composer focused, ready to type.
  useEffect(() => {
    if (focusComposerNonce > 0) composerRef.current?.focus();
  }, [focusComposerNonce]);

  async function load() {
    const { feed } = await api.getFeed(projectId);
    setFeed(feed);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  useEffect(() => {
    let live = true;
    api.getPortfolio(projectId)
      .then((d) => {
        if (!live) return;
        const summary = d?.projects?.find((x) => x.id === projectId);
        const health = summary?.health ?? null;
        setSuggested(health);
        setHealthReasons(summary?.healthReasons ?? []);
        if (health && !pickedRef.current) setSelected(health);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [projectId]);

  const evidence = healthReasonsLine(healthReasons);

  function pickPill(h: StatedHealth) {
    pickedRef.current = true;
    setSelected((cur) => (cur === h ? null : h));
  }

  async function postNote(e: React.FormEvent) {
    e.preventDefault();
    const text = note.trim();
    if (!text && !selected) return;
    if (posting) return;
    const health = selected;
    setPosting(true);
    try {
      // v150: show the check-in the moment it saves (the returned row is the
      // feed item), and refresh the header's stated status in place. The
      // background load() still reconciles with the server's full feed. On a
      // failed save nothing below runs, so the text stays in the composer.
      const { statusUpdate } = await api.createStatusUpdate(projectId, text, health ?? undefined);
      const u = statusUpdate as { body: string; health: "on_track" | "at_risk" | "off_track" | null; created_at: string };
      setFeed((cur) => [
        { type: "status_update" as const, title: null, body: u.body, ts: u.created_at, meta: {}, health: u.health },
        ...cur,
      ]);
      noteProjectChanged(projectId);
      setNote("");
      pickedRef.current = false;
      setSelected(suggested);
      load();
    } finally {
      setPosting(false);
    }
  }

  // Correction paths wave 1 (H2): a check-in can be corrected by the
  // person who posted it or by the project owner -- the feed payload says
  // which items this viewer may change (meta.canEdit, computed server-side
  // against the author column). The edit state mirrors the composer above.
  function startCheckInEdit(item: FeedItem) {
    setEditingCheckInId(String(item.meta.id));
    setEditCheckInBody(item.body || "");
    setEditCheckInHealth(item.health ?? null);
  }

  async function saveCheckInEdit(id: string) {
    if (!editCheckInBody.trim() && !editCheckInHealth) return;
    await api.updateStatusUpdate(id, { body: editCheckInBody.trim(), health: editCheckInHealth });
    setEditingCheckInId(null);
    announce("Check-in updated.");
    noteProjectChanged(projectId);
    load();
  }

  async function removeCheckIn(id: string, label: string) {
    if (!(await confirmDialog(`Delete check-in "${label}"? You can restore it from Trash.`))) return;
    await api.deleteStatusUpdate(id);
    announce("Deleted.");
    noteProjectChanged(projectId);
    load();
  }

  // v163: the two feed eggs (On the nose, Century) are real activity
  // rows in the project's history; the Delight toggle hides them here,
  // at read time, and nowhere else.
  const visibleFeed = delight ? feed : feed.filter((item) => !isEggFeedItem(item));

  return (
    <div>
      <form className="feed-composer" onSubmit={postNote}>
        <h3 className="feed-composer-title">Post a check-in</h3>
        <p className="muted feed-composer-help">A short check-in for this project. Pick how it&apos;s going, say a line or two, and post.</p>
        <div className="status-pill-row" role="group" aria-label="Check-in status">
          {STATED_HEALTH_VALUES.map((h) => (
            <button
              key={h}
              type="button"
              className={`pill status-pill ${STATED_HEALTH_PILL[h]}${selected === h ? " status-pill-on" : ""}`}
              aria-pressed={selected === h}
              onClick={() => pickPill(h)}
            >
              {STATED_HEALTH_LABEL[h]}
              {suggested === h && <span className="status-pill-suggested">suggested</span>}
            </button>
          ))}
        </div>
        {suggested && evidence && (
          <p className="status-evidence evidence-note">
            <span className={`evidence-dot evidence-${suggested}`} aria-hidden="true" />Evidence suggests {STATED_HEALTH_LABEL[suggested]}: {evidence}
          </p>
        )}
        <div className="inline-form feed-composer-form">
          <input ref={composerRef} aria-label="Check-in" placeholder="How is the project going?" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn btn-primary" disabled={posting || (!note.trim() && !selected)}>{postLabel}</button>
        </div>
      </form>

      {loading ? (
        <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>
      ) : visibleFeed.length === 0 ? (
        <p className="muted">Nothing here yet. Add a task, request a decision, or post an update.</p>
      ) : (
        <ul className="feed">
          {visibleFeed.map((item, i) => {
            const checkInId = item.type === "status_update" && typeof item.meta.id === "string" ? item.meta.id : null;
            const canEditCheckIn = checkInId !== null && item.meta.canEdit === true;
            return (
            <li key={i} className={`feed-item feed-${item.type}`}>
              <div className="feed-item-head">
                <span className="feed-type">{feedLabel(item, user?.id)}</span>
                <span className="feed-ts">{fmtMoment(item.ts)}</span>
              </div>
              {item.title && <div className="feed-title">{item.title}</div>}
              {checkInId !== null && editingCheckInId === checkInId ? (
                <div>
                  <div className="status-pill-row" role="group" aria-label="Check-in status">
                    {STATED_HEALTH_VALUES.map((h) => (
                      <button
                        key={h}
                        type="button"
                        className={`pill status-pill ${STATED_HEALTH_PILL[h]}${editCheckInHealth === h ? " status-pill-on" : ""}`}
                        aria-pressed={editCheckInHealth === h}
                        onClick={() => setEditCheckInHealth((cur) => (cur === h ? null : h))}
                      >
                        {STATED_HEALTH_LABEL[h]}
                      </button>
                    ))}
                  </div>
                  <div className="inline-form feed-composer-form">
                    <input aria-label="Check-in" placeholder="How is the project going?" value={editCheckInBody} onChange={(e) => setEditCheckInBody(e.target.value)} />
                  </div>
                  <div className="feed-edit-actions">
                    <button className="btn btn-primary" type="button" onClick={() => saveCheckInEdit(checkInId)}>Save</button>
                    <button className="btn btn-ghost" type="button" onClick={() => setEditingCheckInId(null)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="feed-body">
                    {item.type === "status_update" && item.health && (
                      <span className={`pill ${STATED_HEALTH_PILL[item.health]} feed-status-pill`}>{STATED_HEALTH_LABEL[item.health]}</span>
                    )}
                    {item.body}
                  </div>
                  {canEditCheckIn && (
                    <div className="feed-item-actions">
                      <button className="btn-link pencil-btn" aria-label="Edit check-in" title="Edit check-in" type="button" onClick={() => startCheckInEdit(item)}><PencilIcon /></button>
                      <RowActionsMenu
                        label={`More actions for check-in ${item.body ? `"${item.body.slice(0, 40)}"` : ""}`.trim()}
                        items={[{ label: "Delete", danger: true, onSelect: () => removeCheckIn(checkInId, item.body ? item.body.slice(0, 60) : (item.health ? STATED_HEALTH_LABEL[item.health] : "check-in")) }]}
                      />
                    </div>
                  )}
                </>
              )}
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function feedLabel(item: FeedItem, myId?: string) {
  switch (item.type) {
    case "status_update": return entityLabel("status_update");
    case "task": return "Task";
    case "decision_request": return "Decision requested";
    case "decision_record": return "Decision recorded";
    case "issue": return "Issue";
    case "risk": return "Risk";
    case "activity": {
      const entityType = String(item.meta?.entityType || "item");
      const action = String(item.meta?.action || "changed");
      const mine = !!myId && item.meta?.actorId === myId;
      const who = mine ? " by you" : item.meta?.actorName ? ` by ${String(item.meta.actorName)}` : "";
      return `${entityLabel(entityType)} ${action}${who}`;
    }
  }
}

function TrashTab({ projectId }: { projectId: string }) {
  const confirmDialog = useConfirm();
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [emptying, setEmptying] = useState(false);

  async function load() {
    const { items } = await api.getTrash(projectId);
    setItems(items);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  async function restore(item: TrashItem) {
    setRestoringId(item.id);
    await api.restoreItem(item.entity_type, item.id);
    announce("Restored.");
    await load();
    setRestoringId(null);
  }

  async function emptyTrash() {
    const count = items.length;
    if (!(await confirmDialog(`Permanently delete all ${count} item${count === 1 ? "" : "s"} in the trash? This can't be undone.`))) return;
    setEmptying(true);
    await api.emptyTrash(projectId);
    announce("Trash emptied.");
    await load();
    setEmptying(false);
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, marginBottom: 16 }}>
        <p className="muted" style={{ margin: 0 }}>
          Deleted tasks, issues, risks, assumptions, dependencies, change requests, lessons, stakeholders, decisions, meetings, documents, roadmap items, logged costs, check-ins, and key results land here. Restore them any time, or empty the trash to delete them for good.
        </p>
        {!loading && items.length > 0 && (
          <button className="btn btn-danger" type="button" disabled={emptying} onClick={emptyTrash} style={{ flexShrink: 0 }}>
            {emptying ? "Emptying..." : "Empty trash"}
          </button>
        )}
      </div>

      {loading ? (
        <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>
      ) : items.length === 0 ? (
        <p className="muted">Trash is empty.</p>
      ) : (
        <ul className="rg-list" aria-label="Deleted items">
          {items.map((item) => (
            <RegisterRow
              key={`${item.entity_type}-${item.id}`}
              title={item.title || "(untitled)"}
              pill={<span className="pill pill-navy">{item.entity_type === "status_update" ? "Status check-in" : entityLabel(item.entity_type)}</span>}
              date={fmtMoment(item.deleted_at, null, { dayOnly: true })}
              dateLabel="Deleted"
              actions={
                <button
                  className="btn-link"
                  type="button"
                  disabled={restoringId === item.id}
                  onClick={() => restore(item)}
                >
                  {restoringId === item.id ? "Restoring..." : "Restore"}
                </button>
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}

// v162 (F-11): how a stakeholder reads in an assignee picker -- the name,
// with the role in parentheses when the stakeholder carries one that is
// not just the name repeated. A stakeholder can BE a role ("Change
// control board"), in which case the name alone is the label.
function stakeholderOptionLabel(s: Stakeholder): string {
  return s.role && s.role !== s.name ? `${s.name} (${s.role})` : s.name;
}

// v162 (F-11): the inline stakeholder quick-add the assignment pickers
// fall back to when a project has no stakeholders yet. Before v162 the
// decision form dead-ended here ("Add stakeholders first"); now a
// stakeholder or role added inline joins the register and is assignable
// in the same breath -- the parent hears about it via onAdded and selects
// it. Name and role only: power/interest and the rest live in the
// Stakeholders tab's full form, which stays the register's home.
function StakeholderQuickAdd({ projectId, onAdded }: { projectId: string; onAdded: (s: Stakeholder) => void }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const { stakeholder } = await api.createStakeholder(projectId, name.trim(), undefined, role.trim() || undefined);
      setName("");
      setRole("");
      announce("Stakeholder added.");
      onAdded(stakeholder);
    } catch (err: any) {
      setError(err.message || "Couldn't add that stakeholder.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stakeholder-quick-add">
      <p className="muted">No stakeholders yet. Add a person or a role (Sponsor, Change control board) to assign work to them:</p>
      <form className="inline-form" onSubmit={add}>
        <input aria-label="New stakeholder name" placeholder="Name or role" value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="New stakeholder role (optional)" placeholder="Role (optional)" value={role} onChange={(e) => setRole(e.target.value)} />
        <button className="btn btn-ghost" type="submit" disabled={busy}>Add stakeholder</button>
      </form>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

function TasksTab({ projectId, projectName, highlightId, defaultView = "list" }: { projectId: string; projectName: string; highlightId?: string | null; defaultView?: "list" | "board" }) {
  const confirmDialog = useConfirm();
  const { setRowRef, jumpTo } = useRowHighlight();
  const [, setLocalParams] = useSearchParams();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [riskLinks, setRiskLinks] = useState<RiskTaskLink[]>([]);
  const [issueLinks, setIssueLinks] = useState<IssueTaskLink[]>([]);
  const [taskLinks, setTaskLinks] = useState<TaskTaskLink[]>([]);
  const [dependsOnPick, setDependsOnPick] = useState("");
  // v187 (Phase 4): the add form is a one-line quick-add now; every other
  // field is set in the detail panel after the task exists.
  const [title, setTitle] = useState("");
  // Roadmap phases a task can optionally be tied to. The Phase field only
  // appears once the project has at least one phase on its roadmap.
  const [phases, setPhases] = useState<RoadmapItem[]>([]);
  // v162 (F-11): the project's stakeholders -- the roles and named people a
  // task can be assigned to, next to the free-text owner name.
  const [stakeholders, setStakeholders] = useState<Stakeholder[]>([]);
  const [view, setView] = useState<"list" | "board" | "timeline">(defaultView);
  // Phase 4 view chips: filters over the ONE task list, independent of the
  // List / Board / Timeline display mode.
  const [chip, setChip] = useState<"all" | "noowner" | "blocked" | "done">("all");
  const [query, setQuery] = useState("");
  const [dragOverStatus, setDragOverStatus] = useState<Task["status"] | null>(null);
  const [addingSubtaskFor, setAddingSubtaskFor] = useState<string | null>(null);
  const [subTitle, setSubTitle] = useState("");
  const [subOwner, setSubOwner] = useState("");
  const [subPick, setSubPick] = useState<OwnerPick | null>(null);
  const [subStart, setSubStart] = useState("");
  const [subDue, setSubDue] = useState("");
  const [subStakeholder, setSubStakeholder] = useState("");
  // The detail panel (Phase 4) replaces the drawer: the selected task is
  // edited field by field, each field saving on its own -- the correction
  // path (change or clear anything) lives in the panel.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editStart, setEditStart] = useState("");
  const [editDue, setEditDue] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editParent, setEditParent] = useState("");
  const [editPhase, setEditPhase] = useState("");
  const [editPriority, setEditPriority] = useState("");
  const [editStakeholder, setEditStakeholder] = useState("");
  const [panelSubTitle, setPanelSubTitle] = useState("");
  // 10-second Undo on deletes (Phase 4 standard): the delete lands in
  // Trash immediately; the bar offers the restore for 10 seconds.
  const [undoDelete, setUndoDelete] = useState<{ id: string; title: string } | null>(null);
  const undoTimer = useRef<number | null>(null);
  // v211: marking a task done from its row circle was silent -- no hint
  // before the click and no sign after. The circle now carries a tooltip,
  // and a mark-done offers the same 10-second Undo as deletes.
  const [undoStatus, setUndoStatus] = useState<{ id: string; title: string; prev: Task["status"] } | null>(null);
  const undoStatusTimer = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Sort (remembered in this browser only) and which groups are open. All
  // groups start open (v173, P0-5); a group the user collapses stays as
  // they left it for the session.
  const [sortBy, setSortBy] = useState<TaskSort>(() => {
    try {
      const v = window.localStorage.getItem("tasketra.tasks.sort");
      return isTaskSort(v) ? v : "due";
    } catch { return "due"; }
  });
  const [groupToggled, setGroupToggled] = useState<Record<string, boolean>>({});
  function changeSort(v: string) {
    if (!isTaskSort(v)) return;
    setSortBy(v);
    try { window.localStorage.setItem("tasketra.tasks.sort", v); } catch { /* storage unavailable: the choice just won't be remembered */ }
  }
  function isGroupOpen(id: TaskGroupId) {
    return id in groupToggled ? groupToggled[id] : TASK_GROUPS_OPEN_BY_DEFAULT.includes(id);
  }
  function setGroupOpen(id: TaskGroupId, open: boolean) {
    setGroupToggled((prev) => (prev[id] === open ? prev : { ...prev, [id]: open }));
  }

  async function load() {
    // Stakeholders load off the critical path (v162): the assignee picker
    // appears when the register arrives, and the tab must render its tasks
    // even if that read is slow or fails -- it never gates the list.
    api.listStakeholders(projectId)
      .then((r) => setStakeholders(r.stakeholders))
      .catch(() => {});
    const [{ tasks }, { riskLinks, issueLinks }, { links: taskLinks }, roadmap] = await Promise.all([
      api.listTasks(projectId),
      api.listRaidTaskLinks(projectId),
      api.listTaskDependencies(projectId),
      // Phases are a nice-to-have here: if the roadmap can't load, the Tasks
      // tab still works, it just doesn't offer the Phase field.
      api.listRoadmapItems(projectId).catch(() => ({ items: [] as RoadmapItem[] })),
    ]);
    setTasks(tasks);
    setRiskLinks(riskLinks);
    setIssueLinks(issueLinks);
    setTaskLinks(taskLinks);
    setPhases(roadmap.items.filter((i) => i.type === "phase"));
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  useEffect(() => () => { if (undoTimer.current) window.clearTimeout(undoTimer.current); }, []);

  useEffect(() => {
    if (!highlightId || loading) return;
    const match = tasks.find((t) => t.id === highlightId);
    if (!match) return;
    if (view !== "list") setView("list");
    setChip("all");
    setQuery("");
    setGroupOpen(groupOfTask(match), true);
    selectTask(match);
    jumpTo(highlightId);
    setLocalParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("highlight");
      return next;
    }, { replace: true });
  }, [highlightId, loading, tasks]);

  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const phaseById = new Map(phases.map((p) => [p.id, p]));
  const stakeholderById = new Map(stakeholders.map((s) => [s.id, s]));
  // v162 (F-11): the owner a task shows -- the same resolution the
  // Workload page applies server-side: the free-text owner name, else the
  // linked stakeholder's name, else nothing (each surface keeps its own
  // existing fallback wording for the unassigned case).
  function taskOwnerLabel(t: Task): string | null {
    const name = (t.owner_name || "").trim();
    if (name) return name;
    const s = t.stakeholder_id ? stakeholderById.get(t.stakeholder_id) : undefined;
    return s ? s.name : null;
  }
  const selectedTask = selectedId ? taskById.get(selectedId) || null : null;

  // Keep a task in the panel: the first task (in due-date group order)
  // when nothing is selected, so the panel is never dead space.
  useEffect(() => {
    if (loading || tasks.length === 0) return;
    if (selectedId && taskById.has(selectedId)) return;
    const first = groupTasks(tasks, sortBy).flatMap((g) => g.tasks)[0];
    if (first) selectTask(first);
  }, [loading, tasks, selectedId]);

  function selectTask(t: Task) {
    setSelectedId(t.id);
    setEditingField(null);
    setEditTitle(t.title);
    setEditStart((t.start_date || "").slice(0, 10));
    setEditDue((t.due_date || "").slice(0, 10));
    setEditDescription(t.description || "");
    setEditParent(t.parent_task_id || "");
    setEditPhase(t.roadmap_item_id || "");
    setEditPriority(t.priority || "");
    setEditStakeholder(t.stakeholder_id || "");
    setDependsOnPick("");
    setPanelSubTitle("");
  }

  async function quickAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    try {
      const { task } = await api.createTask(projectId, title.trim());
      noteProjectActivity(projectId, "task");
      noteProjectChanged(projectId);
      setTasks((cur) => (cur.some((t) => t.id === task.id) ? cur : [...cur, task]));
      setTitle("");
      setGroupOpen(groupOfTask(task), true);
      // Quick-add follow-through: the new task opens in the panel, ready
      // for its owner, dates and everything else.
      selectTask(task);
      announce("Task added.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't add that task.");
    }
  }

  async function addSubtask(e: React.FormEvent, parentId: string) {
    e.preventDefault();
    if (!subTitle.trim()) return;
    const { task } = await api.createTask(projectId, subTitle.trim(), subOwner || undefined, subDue || undefined, parentId, subStart || undefined, undefined, undefined, undefined, subStakeholder || undefined, subPick?.kind === "person" ? subPick.userId : undefined);
    noteProjectActivity(projectId, "task");
    noteProjectChanged(projectId);
    setTasks((cur) => (cur.some((t) => t.id === task.id) ? cur : [...cur, task]));
    setSubTitle("");
    setSubOwner("");
    setSubPick(null);
    setSubStart("");
    setSubDue("");
    setSubStakeholder("");
    setAddingSubtaskFor(null);
    announce("Sub-task added.");
    load();
  }

  async function addPanelSubtask(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTask || !panelSubTitle.trim()) return;
    const { task } = await api.createTask(projectId, panelSubTitle.trim(), undefined, undefined, selectedTask.id);
    noteProjectActivity(projectId, "task");
    noteProjectChanged(projectId);
    setTasks((cur) => (cur.some((t) => t.id === task.id) ? cur : [...cur, task]));
    setPanelSubTitle("");
    setEditingField(null);
    announce("Sub-task added.");
    selectTask(task);
    load();
  }

  async function setStatus(taskId: string, status: Task["status"]) {
    await api.updateTask(taskId, { status });
    noteProjectActivity(projectId, "task");
    load();
  }

  // The row circle's click (v211): done <-> reopen, with the mark-done
  // direction offering a 10-second Undo so a stray click is one tap to
  // reverse -- and so the bar itself says what just happened.
  async function toggleDone(t: Task) {
    if (t.status === "done") {
      await setStatus(t.id, "not_started");
      return;
    }
    const prev = t.status;
    await setStatus(t.id, "done");
    if (undoStatusTimer.current) window.clearTimeout(undoStatusTimer.current);
    setUndoStatus({ id: t.id, title: t.title, prev });
    announce(`Task "${t.title}" marked done. Undo available for 10 seconds.`);
    undoStatusTimer.current = window.setTimeout(() => setUndoStatus(null), 10000);
  }

  async function undoLastStatus() {
    if (!undoStatus) return;
    const { id, prev } = undoStatus;
    setUndoStatus(null);
    if (undoStatusTimer.current) window.clearTimeout(undoStatusTimer.current);
    await setStatus(id, prev);
  }

  // One field at a time, saved on its own (the drawer's immediate-save
  // status select set the pattern). Emptied fields send an explicit null
  // so the server clears them (Wave 2, M5).
  async function saveField(taskId: string, patch: Record<string, unknown>) {
    await api.updateTask(taskId, patch as any);
    noteProjectActivity(projectId, "task");
    setEditingField(null);
    load();
  }

  function onDropOnColumn(e: React.DragEvent, status: Task["status"]) {
    e.preventDefault();
    setDragOverStatus(null);
    const taskId = e.dataTransfer.getData("text/plain");
    if (taskId) setStatus(taskId, status);
  }

  async function deleteTaskWithUndo(t: Task) {
    const kids = tasks.filter((x) => x.parent_task_id === t.id).length;
    if (kids > 0 && !(await confirmDialog(`Delete task "${t.title}"? Its ${kids} sub-task${kids === 1 ? "" : "s"} will be deleted too. You can restore it from Trash.`))) return;
    await api.deleteTask(t.id);
    noteProjectActivity(projectId, "task");
    if (selectedId === t.id) setSelectedId(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    setUndoDelete({ id: t.id, title: t.title });
    announce("Task deleted. Undo available for 10 seconds.");
    undoTimer.current = window.setTimeout(() => setUndoDelete(null), 10000);
    load();
  }

  async function undoLastDelete() {
    if (!undoDelete) return;
    const { id } = undoDelete;
    setUndoDelete(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    await api.restoreTask(id);
    noteProjectActivity(projectId, "task");
    announce("Task restored.");
    load();
  }

  // Wave 2 (M5): the Parent picker's options -- every other task except
  // this task's own descendants, which the server would reject as a cycle
  // anyway (it re-checks; this just keeps the impossible choices out of
  // the list).
  const selectedDescendantIds = (() => {
    const found = new Set<string>();
    if (!selectedId) return found;
    const children = new Map<string, string[]>();
    for (const t of tasks) {
      if (t.parent_task_id) {
        const list = children.get(t.parent_task_id) ?? [];
        list.push(t.id);
        children.set(t.parent_task_id, list);
      }
    }
    const queue = [selectedId];
    while (queue.length) {
      const cur = queue.pop()!;
      for (const childId of children.get(cur) ?? []) {
        if (!found.has(childId)) {
          found.add(childId);
          queue.push(childId);
        }
      }
    }
    return found;
  })();
  const parentOptions = selectedId
    ? tasks.filter((t) => t.id !== selectedId && !selectedDescendantIds.has(t.id))
    : [];
  const subtasksOfSelected = selectedTask ? tasks.filter((t) => t.parent_task_id === selectedTask.id) : [];
  // A task's "blocked by" list -- risks/issues that named this task via the
  // Blocks-tasks control in their own drawer. Linking only happens from the
  // risk/issue side; this is a read-only (but unlinkable) reflection of it.
  const blockers = selectedId
    ? [
        ...riskLinks.filter((l) => l.task_id === selectedId).map((l) => ({ linkId: l.id, kind: "risk" as const, title: l.risk_title, sourceId: l.risk_id })),
        ...issueLinks.filter((l) => l.task_id === selectedId).map((l) => ({ linkId: l.id, kind: "issue" as const, title: l.issue_title, sourceId: l.issue_id })),
      ]
    : [];

  async function unlinkBlocker(linkId: string, kind: "risk" | "issue") {
    await api.unlinkRaidFromTask(linkId, kind);
    load();
  }

  function jumpToBlocker(kind: "risk" | "issue", sourceId: string) {
    setLocalParams({ tab: kind === "risk" ? "risks" : "issues", highlight: sourceId });
  }

  // Simple task "depends on" task link -- not the full Gantt
  // dependency/critical-path build (still Phase 2 on the roadmap), just a
  // visible list both ways. "Depends on" is editable from this task's own
  // panel; "Needed by" is the reverse, a read-only reflection of other
  // tasks that picked this one, same pattern as "Blocked by" above.
  const dependsOn = selectedId ? taskLinks.filter((l) => l.task_id === selectedId) : [];
  const neededBy = selectedId ? taskLinks.filter((l) => l.depends_on_task_id === selectedId) : [];
  const dependsOnPickOptions = selectedId
    ? tasks.filter((t) => t.id !== selectedId && !dependsOn.some((l) => l.depends_on_task_id === t.id))
    : [];

  async function addDependsOn() {
    if (!selectedId || !dependsOnPick) return;
    await api.addTaskDependency(projectId, selectedId, dependsOnPick);
    setDependsOnPick("");
    setEditingField(null);
    load();
  }

  async function removeDependsOn(linkId: string) {
    await api.removeTaskDependency(linkId);
    load();
  }

  // Headline facts (Phase 4): the same honest-headline pattern as Today
  // and Overview -- the count, then the sharpest true qualifier.
  const openTasks = tasks.filter((t) => t.status !== "done");
  const doneCount = tasks.length - openTasks.length;
  const noOwnerOpen = openTasks.filter((t) => !taskOwnerLabel(t)).length;
  const overdueOpen = openTasks.filter((t) => groupOfTask(t) === "overdue").length;
  const blockedOpen = openTasks.filter((t) => t.status === "blocked").length;
  const weekCount = tasks.filter((t) => groupOfTask(t) === "week").length;
  const undatedOpen = openTasks.filter((t) => !t.due_date).length;
  const headline = tasks.length === 0
    ? "No tasks yet"
    : `${tasks.length} task${tasks.length === 1 ? "" : "s"}` +
      (openTasks.length > 0 && noOwnerOpen === openTasks.length
        ? ", none assigned"
        : overdueOpen > 0
          ? `, ${overdueOpen} overdue`
          : blockedOpen > 0
            ? `, ${blockedOpen} blocked`
            : noOwnerOpen > 0
              ? `, ${noOwnerOpen} without an owner`
              : "");
  const subParts: string[] = [];
  if (openTasks.length > 0) {
    if (weekCount > 0) subParts.push(`${weekCount} due in the next 7 days.`);
    if (undatedOpen === 0) subParts.push("Every open task has a due date.");
    else if (undatedOpen === openTasks.length) subParts.push("No due dates set yet.");
    else subParts.push(`${undatedOpen} without a due date.`);
    if (noOwnerOpen === 0) subParts.push("Every open task has an owner.");
    else if (noOwnerOpen === openTasks.length) subParts.push("Owners are the missing piece — pick a task and assign its owner in the panel.");
    else subParts.push(`${noOwnerOpen} of ${openTasks.length} open tasks have no owner yet.`);
  }
  if (doneCount > 0) subParts.push(`${doneCount} done.`);

  // The chips and the search box filter the one list; the List / Board /
  // Timeline control only changes how it is drawn.
  const visible = tasks.filter((t) => {
    if (chip === "noowner" && (t.status === "done" || taskOwnerLabel(t))) return false;
    if (chip === "blocked" && t.status !== "blocked") return false;
    if (chip === "done" && t.status !== "done") return false;
    const q = query.trim().toLowerCase();
    if (q && !`${t.title} ${taskOwnerLabel(t) ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const visibleGroups = groupTasks(visible, sortBy);
  const filtersActive = chip !== "all" || query.trim() !== "";

  function duePill(t: Task) {
    if (!t.due_date) return <span className="pill tk-due-none">No due date</span>;
    const overdue = t.status !== "done" && groupOfTask(t) === "overdue";
    return <span className={`pill ${overdue ? "tk-due-overdue" : "tk-due"}`}>{overdue ? "Overdue " : "Due "}{fmtDay(t.due_date.slice(0, 10), { year: false })}</span>;
  }

  function renderRow(t: Task) {
    const parent = t.parent_task_id ? taskById.get(t.parent_task_id) : null;
    const phase = t.roadmap_item_id ? phaseById.get(t.roadmap_item_id) : null;
    const kidCount = tasks.filter((x) => x.parent_task_id === t.id).length;
    const done = t.status === "done";
    return (
      <Fragment key={t.id}>
        <li
          ref={(el) => setRowRef(t.id, el)}
          className={`tk-row${selectedId === t.id ? " tk-row-selected" : ""}`}
        >
          <button
            type="button"
            className={`tk-check${done ? " tk-check-done" : ""}`}
            aria-pressed={done}
            aria-label={done ? `Reopen "${t.title}"` : `Mark "${t.title}" done`}
            title={done ? `Reopen "${t.title}"` : `Mark "${t.title}" done`}
            onClick={() => toggleDone(t)}
          >
            {done && (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 6.5 4.8 9 10 3" /></svg>
            )}
          </button>
          <div className="tk-row-main">
            <button type="button" className="tk-row-title" aria-current={selectedId === t.id || undefined} onClick={() => selectTask(t)}>{t.title}</button>
            <div className="tk-row-meta">
              {STATUS_LABEL[t.status]} · {taskOwnerLabel(t) || "No owner"}
              {t.priority ? ` · ${t.priority === "high" ? "High" : t.priority === "medium" ? "Medium" : "Low"} priority` : ""}
              {parent ? ` · Sub-task of ${parent.title}` : kidCount > 0 ? ` · ${kidCount} subtask${kidCount === 1 ? "" : "s"}` : ""}
              {t.depends_on_count ? ` · Waits on ${t.depends_on_count}` : ""}
              {t.blocks_count ? ` · Blocks ${t.blocks_count}` : ""}
              {phase ? ` · ${phase.title}` : ""}
            </div>
          </div>
          {duePill(t)}
          <RowActionsMenu
            label={`More actions for ${t.title}`}
            items={[
              { label: "+ Sub-task", onSelect: () => setAddingSubtaskFor(addingSubtaskFor === t.id ? null : t.id) },
              { label: "Delete", danger: true, onSelect: () => deleteTaskWithUndo(t) },
            ]}
          />
        </li>
        {addingSubtaskFor === t.id && (
          <li className="rg-edit">
            <AddForm
              className="inline-form inline-form-wide"
              style={{ marginBottom: 0 }}
              onSubmit={(e) => addSubtask(e, t.id)}
            >
              <input aria-label="Sub-task title" aria-required="true" placeholder="Sub-task title" value={subTitle} onChange={(e) => setSubTitle(e.target.value)} autoFocus />
              <WhoPicker compact projectId={projectId} currentName={subOwner || null} stakeholderNames={stakeholders.map((s) => s.name)} onPick={(pick) => { setSubPick(pick); setSubOwner(pick.kind === "person" ? pick.name : pick.kind === "invited-new" ? pick.email : pick.kind === "text" ? pick.name : ""); }} />
              {stakeholders.length > 0 && (
                <select value={subStakeholder} onChange={(e) => setSubStakeholder(e.target.value)} title="Stakeholder or role (optional) -- assign this sub-task to a role or a named stakeholder" aria-label="Stakeholder or role (optional)">
                  <option value="">No stakeholder</option>
                  {stakeholders.map((s) => (
                    <option key={s.id} value={s.id}>{stakeholderOptionLabel(s)}</option>
                  ))}
                </select>
              )}
              <span className="datefield">
                <span className="datefield-label" aria-hidden="true">Start</span>
                <DateField title="Start date (optional)" ariaLabel="Start date (optional)" value={subStart} onChange={setSubStart} />
              </span>
              <span className="datefield">
                <span className="datefield-label" aria-hidden="true">Due</span>
                <DateField title="Due date" ariaLabel="Due date" value={subDue} onChange={setSubDue} />
              </span>
              <button className="btn btn-primary">Add</button>
              <button className="btn btn-ghost" type="button" onClick={() => setAddingSubtaskFor(null)}>Cancel</button>
            </AddForm>
          </li>
        )}
      </Fragment>
    );
  }

  function fieldRow(label: React.ReactNode, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
      </div>
    );
  }

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  const sel = selectedTask;
  return (
    <div>
      <p className="tk-eyebrow">{projectName} · Track · Tasks</p>
      <h1 className="tk-headline">{headline}</h1>
      {subParts.length > 0 && <p className="tk-sub">{subParts.join(" ")}</p>}

      <div className="tk-work">
        <section className="tk-panel" aria-label="Task list">
          <form className="tk-quickadd" onSubmit={quickAdd}>
            <input aria-label="New task title" placeholder="Add a task and press Enter…" value={title} onChange={(e) => setTitle(e.target.value)} />
            <button className="btn btn-primary" type="submit">Add</button>
          </form>
          {error && <p className="form-error">{error}</p>}
          {stakeholders.length === 0 && (
            <StakeholderQuickAdd
              projectId={projectId}
              onAdded={(s) => setStakeholders((cur) => [...cur, s])}
            />
          )}

          <div className="tk-toolbar">
            <input className="tk-search" type="search" aria-label="Search tasks" placeholder="Search tasks…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="tk-chips" role="group" aria-label="Filter tasks">
              {([["all", "All"], ["noowner", "No owner"], ["blocked", "Blocked"], ["done", "Done"]] as const).map(([key, label]) => (
                <button key={key} type="button" className={`tk-chip${chip === key ? " on" : ""}`} aria-pressed={chip === key} onClick={() => setChip(key)}>{label}</button>
              ))}
            </div>
            <div className="tk-seg" role="group" aria-label="View">
              {([["list", "List"], ["board", "Board"], ["timeline", "Timeline"]] as const).map(([key, label]) => (
                <button key={key} type="button" className={view === key ? "on" : ""} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>
              ))}
            </div>
          </div>

          {view === "list" ? (
            <>
              {tasks.length === 0 ? (
                <p className="tk-empty">No tasks yet. Add the first one above — everything else (owner, dates, subtasks) is set in the panel once it exists.</p>
              ) : visible.length === 0 ? (
                <p className="tk-empty">
                  No tasks match.{" "}
                  <button type="button" className="tk-action" onClick={() => { setChip("all"); setQuery(""); }}>Clear the search and filters</button>
                </p>
              ) : (
                visibleGroups.map((g) => (
                  <details
                    key={g.id}
                    className="rg-group"
                    open={isGroupOpen(g.id)}
                    onToggle={(e) => setGroupOpen(g.id, (e.currentTarget as HTMLDetailsElement).open)}
                  >
                    <summary className="tk-group-head">
                      <h2>{g.label}</h2>
                      <span className="tk-group-count">{g.tasks.length}</span>
                    </summary>
                    <ul className="tk-list" aria-label={`${g.label} tasks`}>
                      {g.tasks.map((t) => renderRow(t))}
                    </ul>
                  </details>
                ))
              )}
              <div className="tk-foot">
                <label className="tk-sort">
                  Sorted by
                  <select aria-label="Sort tasks by" value={sortBy} onChange={(e) => changeSort(e.target.value)}>
                    {(Object.keys(TASK_SORT_LABEL) as TaskSort[]).map((k) => (
                      <option key={k} value={k}>{TASK_SORT_LABEL[k]}</option>
                    ))}
                  </select>
                </label>
                <span aria-hidden="true">·</span>
                <button className="tk-action" type="button" onClick={() => downloadICS(tasksToICS(tasks, projectName), `${projectName || "tasketra"}-tasks.ics`)}>Export due dates (.ics)</button>
              </div>
            </>
          ) : view === "board" ? (
            <div className="kanban-board">
              {(Object.keys(STATUS_LABEL) as Task["status"][]).map((status) => (
                <div
                  key={status}
                  className={dragOverStatus === status ? "kanban-column kanban-column-over" : "kanban-column"}
                  onDragOver={(e) => { e.preventDefault(); setDragOverStatus(status); }}
                  onDragLeave={() => setDragOverStatus(null)}
                  onDrop={(e) => onDropOnColumn(e, status)}
                >
                  <div className="kanban-column-head">
                    {STATUS_LABEL[status]}
                    <span className="kanban-column-count">{visible.filter((t) => t.status === status).length}</span>
                  </div>
                  {visible.filter((t) => t.status === status).map((t) => {
                    const parent = t.parent_task_id ? taskById.get(t.parent_task_id) : null;
                    return (
                      <div
                        key={t.id}
                        className="kanban-card"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
                        onClick={() => selectTask(t)}
                      >
                        {parent && <div className="kanban-parent muted">&#8627; {parent.title}</div>}
                        <div>{t.title}</div>
                        <div className="muted">{taskOwnerLabel(t) || "unassigned"}{fmtTaskDates(t) ? ` · ${fmtTaskDates(t)}` : ""}</div>
                      </div>
                    );
                  })}
                  {visible.filter((t) => t.status === status).length === 0 && (
                    <div className="muted kanban-empty">Drop tasks here</div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <TimelineView tasks={visible} />
          )}
          {filtersActive && view !== "list" && visible.length === 0 && (
            <p className="tk-empty">
              No tasks match.{" "}
              <button type="button" className="tk-action" onClick={() => { setChip("all"); setQuery(""); }}>Clear the search and filters</button>
            </p>
          )}
        </section>

        <section className="tk-panel tk-detail" aria-label="Task detail">
          <p className="tk-eyebrow">Task detail</p>
          {!sel ? (
            <p className="tk-empty">Pick a task and its details land here — every field can be changed or cleared, nothing is saved by accident.</p>
          ) : (
            <>
              {editingField === "title" ? (
                <div className="tk-title-edit">
                  <input aria-label="Task title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} autoFocus />
                  <button className="btn btn-primary btn-small" type="button" disabled={!editTitle.trim()} onClick={() => saveField(sel.id, { title: editTitle.trim() })}>Save</button>
                  <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditingField(null)}>Cancel</button>
                </div>
              ) : (
                <h2 className="tk-detail-title">
                  {sel.title}{" "}
                  <button type="button" className="tk-action pencil-btn" aria-label="Edit title" title="Edit title" onClick={() => { setEditTitle(sel.title); setEditingField("title"); }}><PencilIcon /></button>
                </h2>
              )}

              {fieldRow(
                "Status",
                STATUS_LABEL[sel.status],
                <button type="button" className="tk-action pencil-btn" aria-label="Change status" title="Change status" onClick={() => setEditingField(editingField === "status" ? null : "status")}><PencilIcon /></button>,
                editingField === "status" && (
                  <select aria-label="Status" className={`status-select status-select-${sel.status}`} value={sel.status} onChange={(e) => saveField(sel.id, { status: e.target.value as Task["status"] })}>
                    {Object.entries(STATUS_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                ),
              )}

              {fieldRow(
                "Owner",
                sel.owner_name?.trim() ? sel.owner_name : sel.owner_user_id ? "A team member" : <span className="tk-notset">Unassigned</span>,
                null,
                <WhoPicker projectId={projectId} currentName={sel.owner_name || null} currentUserId={sel.owner_user_id ?? null} stakeholderNames={stakeholders.map((s) => s.name)} onPick={(pick) => { const body = ownerPickToBody(pick); saveField(sel.id, { owner_name: body.ownerName, owner_user_id: body.ownerUserId }); }} />,
              )}

              {(stakeholders.length > 0 || !!sel.stakeholder_id) && fieldRow(
                "Stakeholder / role",
                sel.stakeholder_id && stakeholderById.get(sel.stakeholder_id) ? stakeholderById.get(sel.stakeholder_id)!.name : <span className="tk-notset">None</span>,
                <button type="button" className="tk-action pencil-btn" aria-label="Change stakeholder or role" title="Change stakeholder or role" onClick={() => { setEditStakeholder(sel.stakeholder_id || ""); setEditingField(editingField === "stakeholder" ? null : "stakeholder"); }}><PencilIcon /></button>,
                editingField === "stakeholder" && (
                  <>
                    <select aria-label="Stakeholder or role" value={stakeholderById.has(editStakeholder) ? editStakeholder : ""} onChange={(e) => saveField(sel.id, { stakeholder_id: e.target.value || null })}>
                      <option value="">No stakeholder</option>
                      {stakeholders.map((s) => (
                        <option key={s.id} value={s.id}>{stakeholderOptionLabel(s)}</option>
                      ))}
                    </select>
                    <p className="tk-note">Assign the work to a role or a named stakeholder. A typed owner name still wins where both are set.</p>
                  </>
                ),
              )}

              {fieldRow(
                <>Due date <HelpCircle label="Help: Due dates" what="The date this task is due. It drives the Today page, the workload view, and overdue flags." tip="Leave it unset while the date is not real yet. A wrong date cries wolf." /></>,
                sel.due_date ? fmtDayWithWeekday(sel.due_date.slice(0, 10)) : <span className="tk-notset">Not set</span>,
                <>
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.due_date ? "Change due date" : "Set due date"} title={sel.due_date ? "Change due date" : "Set due date"} onClick={() => { setEditDue((sel.due_date || "").slice(0, 10)); setEditingField(editingField === "due" ? null : "due"); }}><PencilIcon /></button>
                  {sel.due_date && <button type="button" className="tk-action" onClick={() => saveField(sel.id, { due_date: null })}>Clear</button>}
                </>,
                editingField === "due" && (
                  <span className="tk-field-edit">
                    <DateField ariaLabel="Due date" value={editDue} onChange={setEditDue} />
                    <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel.id, { due_date: editDue || null })}>Save</button>
                    <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditingField(null)}>Cancel</button>
                  </span>
                ),
              )}

              {fieldRow(
                "Start date",
                sel.start_date ? fmtDayWithWeekday(sel.start_date.slice(0, 10)) : <span className="tk-notset">Not set</span>,
                <>
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.start_date ? "Change start date" : "Set start date"} title={sel.start_date ? "Change start date" : "Set start date"} onClick={() => { setEditStart((sel.start_date || "").slice(0, 10)); setEditingField(editingField === "start" ? null : "start"); }}><PencilIcon /></button>
                  {sel.start_date && <button type="button" className="tk-action" onClick={() => saveField(sel.id, { start_date: null })}>Clear</button>}
                </>,
                editingField === "start" && (
                  <span className="tk-field-edit">
                    <DateField ariaLabel="Start date" value={editStart} onChange={setEditStart} />
                    <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel.id, { start_date: editStart || null })}>Save</button>
                    <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditingField(null)}>Cancel</button>
                  </span>
                ),
              )}

              {fieldRow(
                "Priority",
                sel.priority ? `${sel.priority === "high" ? "High" : sel.priority === "medium" ? "Medium" : "Low"}` : <span className="tk-notset">No priority</span>,
                <button type="button" className="tk-action pencil-btn" aria-label="Change priority" title="Change priority" onClick={() => { setEditPriority(sel.priority || ""); setEditingField(editingField === "priority" ? null : "priority"); }}><PencilIcon /></button>,
                editingField === "priority" && (
                  <select aria-label="Priority" value={editPriority} onChange={(e) => saveField(sel.id, { priority: (e.target.value || null) as Task["priority"] })}>
                    <option value="">No priority</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                ),
              )}

              {(phases.length > 0 || !!sel.roadmap_item_id) && fieldRow(
                "Phase",
                sel.roadmap_item_id && phaseById.get(sel.roadmap_item_id) ? phaseById.get(sel.roadmap_item_id)!.title : <span className="tk-notset">No phase</span>,
                <button type="button" className="tk-action pencil-btn" aria-label="Change phase" title="Change phase" onClick={() => { setEditPhase(sel.roadmap_item_id || ""); setEditingField(editingField === "phase" ? null : "phase"); }}><PencilIcon /></button>,
                editingField === "phase" && (
                  <select aria-label="Phase" value={phaseById.has(editPhase) ? editPhase : ""} onChange={(e) => saveField(sel.id, { roadmap_item_id: e.target.value || null })}>
                    <option value="">No phase</option>
                    {phases.map((p) => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                  </select>
                ),
              )}

              {fieldRow(
                "Parent task",
                sel.parent_task_id && taskById.get(sel.parent_task_id) ? taskById.get(sel.parent_task_id)!.title : <span className="tk-notset">None</span>,
                <button type="button" className="tk-action pencil-btn" aria-label="Change parent task" title="Change parent task" onClick={() => { setEditParent(sel.parent_task_id || ""); setEditingField(editingField === "parent" ? null : "parent"); }}><PencilIcon /></button>,
                editingField === "parent" && (
                  <select aria-label="Parent task" value={editParent} onChange={(e) => saveField(sel.id, { parent_task_id: e.target.value || null })}>
                    <option value="">No parent</option>
                    {parentOptions.map((t) => (
                      <option key={t.id} value={t.id}>{t.title}</option>
                    ))}
                  </select>
                ),
              )}

              {fieldRow(
                "Notes",
                sel.description ? sel.description : <span className="tk-notset">No notes yet</span>,
                <button type="button" className="tk-action pencil-btn" aria-label={sel.description ? "Edit notes" : "Add notes"} title={sel.description ? "Edit notes" : "Add notes"} onClick={() => { setEditDescription(sel.description || ""); setEditingField(editingField === "notes" ? null : "notes"); }}><PencilIcon /></button>,
                editingField === "notes" && (
                  <span className="tk-field-edit tk-field-edit-block">
                    <textarea aria-label="Notes" rows={4} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} placeholder="Add context, links, anything worth keeping with this task." />
                    <span className="tk-field-edit">
                      <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel.id, { description: editDescription || null })}>Save</button>
                      <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  </span>
                ),
              )}

              {fieldRow(
                "Subtasks",
                subtasksOfSelected.length === 0 ? <span className="tk-notset">None yet</span> : `${subtasksOfSelected.length} subtask${subtasksOfSelected.length === 1 ? "" : "s"}`,
                <button type="button" className="tk-action" onClick={() => setEditingField(editingField === "subtask" ? null : "subtask")}>Add</button>,
                <>
                  {subtasksOfSelected.length > 0 && (
                    <div className="link-chip-list">
                      {subtasksOfSelected.map((st) => (
                        <div key={st.id} className="link-chip">
                          <button type="button" className="link-chip-label link-chip-label-btn" onClick={() => selectTask(st)}>
                            <span>{st.title}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {editingField === "subtask" && (
                    <form className="tk-field-edit" onSubmit={addPanelSubtask}>
                      <input aria-label="Sub-task title" placeholder="Sub-task title" value={panelSubTitle} onChange={(e) => setPanelSubTitle(e.target.value)} autoFocus />
                      <button className="btn btn-primary btn-small" type="submit" disabled={!panelSubTitle.trim()}>Add</button>
                      <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditingField(null)}>Cancel</button>
                    </form>
                  )}
                </>,
              )}

              {fieldRow(
                "Depends on",
                dependsOn.length === 0 ? <span className="tk-notset">Nothing</span> : `${dependsOn.length} task${dependsOn.length === 1 ? "" : "s"}`,
                dependsOnPickOptions.length > 0 ? <button type="button" className="tk-action" onClick={() => setEditingField(editingField === "depends" ? null : "depends")}>Add</button> : null,
                <>
                  {dependsOn.length > 0 && (
                    <div className="link-chip-list">
                      {dependsOn.map((l) => (
                        <div key={l.id} className="link-chip">
                          <button type="button" className="link-chip-label link-chip-label-btn" onClick={() => { const t = taskById.get(l.depends_on_task_id); if (t) selectTask(t); }}>
                            <span>{l.depends_on_title}</span>
                          </button>
                          <button className="link-chip-remove" type="button" onClick={() => removeDependsOn(l.id)} title="Unlink" aria-label={`Unlink ${l.depends_on_title}`}>&times;</button>
                        </div>
                      ))}
                    </div>
                  )}
                  {editingField === "depends" && dependsOnPickOptions.length > 0 && (
                    <span className="tk-field-edit">
                      <select aria-label="Depends on task" value={dependsOnPick} onChange={(e) => setDependsOnPick(e.target.value)}>
                        <option value="">This task depends on...</option>
                        {dependsOnPickOptions.map((t) => (
                          <option key={t.id} value={t.id}>{t.title}</option>
                        ))}
                      </select>
                      <button className="btn btn-ghost btn-small" type="button" onClick={addDependsOn} disabled={!dependsOnPick}>Link</button>
                    </span>
                  )}
                  <p className="tk-note">A simple list, not a schedule — it doesn't block status changes or reorder dates.</p>
                </>,
              )}

              {neededBy.length > 0 && fieldRow(
                "Needed by",
                `${neededBy.length} task${neededBy.length === 1 ? "" : "s"}`,
                null,
                <>
                  <div className="link-chip-list">
                    {neededBy.map((l) => (
                      <div key={l.id} className="link-chip">
                        <button type="button" className="link-chip-label link-chip-label-btn" onClick={() => { const t = taskById.get(l.task_id); if (t) selectTask(t); }}>
                          <span>{l.task_title}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className="tk-note">These tasks named this one as something they depend on. Remove the link from their own panel.</p>
                </>,
              )}

              {fieldRow(
                "Blocked by",
                blockers.length === 0 ? <span className="tk-notset">Nothing linked</span> : `${blockers.length} linked`,
                null,
                <>
                  {blockers.length > 0 && (
                    <div className="link-chip-list">
                      {blockers.map((b) => (
                        <div key={b.linkId} className="link-chip">
                          <button type="button" className="link-chip-label link-chip-label-btn" onClick={() => jumpToBlocker(b.kind, b.sourceId)}>
                            <span className={`pill ${b.kind === "risk" ? "pill-red" : "pill-gold"}`}>{b.kind === "risk" ? "Risk" : "Issue"}</span>
                            <span>{b.title}</span>
                          </button>
                          <button className="link-chip-remove" type="button" onClick={() => unlinkBlocker(b.linkId, b.kind)} title="Unlink" aria-label={`Unlink ${b.title}`}>&times;</button>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="tk-note">Link a risk or issue to this task from its own panel in Issues or Risks.</p>
                </>,
              )}

              <div className="tk-danger">
                <button type="button" className="tk-delete" onClick={() => deleteTaskWithUndo(sel)}>Delete task</button>
                <span>Goes to Trash · restorable</span>
              </div>
            </>
          )}
        </section>
      </div>

      {undoDelete && (
        <div className="tk-undo" role="status">
          <span>“{undoDelete.title}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoLastDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setUndoDelete(null); if (undoTimer.current) window.clearTimeout(undoTimer.current); }}>&times;</button>
        </div>
      )}

      {undoStatus && !undoDelete && (
        <div className="tk-undo" role="status">
          <span>“{undoStatus.title}” marked done.</span>
          <button type="button" className="tk-undo-btn" onClick={undoLastStatus}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setUndoStatus(null); if (undoStatusTimer.current) window.clearTimeout(undoStatusTimer.current); }}>&times;</button>
        </div>
      )}
    </div>
  );
}

function TimelineView({ tasks }: { tasks: Task[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const trackScrolls = useIsScrollable(trackRef, tasks.some((t) => t.due_date));
  const dated = tasks.filter((t) => t.due_date);
  if (dated.length === 0) {
    return <p className="muted">Add due dates to your tasks to see them on the timeline.</p>;
  }

  const rows = buildTaskRows(tasks).filter((r) => r.task.due_date);

  const times = dated.flatMap((t) => [
    toLocalDate(t.start_date || t.due_date!).getTime(),
    toLocalDate(t.due_date!).getTime(),
  ]);
  const minDate = new Date(Math.min(...times));
  const maxDate = new Date(Math.max(...times));
  minDate.setDate(minDate.getDate() - 2);
  maxDate.setDate(maxDate.getDate() + 2);

  const totalDays = Math.max(1, Math.round((maxDate.getTime() - minDate.getTime()) / 86400000));
  const pxPerDay = 24;
  const trackWidth = totalDays * pxPerDay;

  function dayOffset(dateStr: string) {
    return Math.round((toLocalDate(dateStr).getTime() - minDate.getTime()) / 86400000);
  }

  const todayStr = todayKeyInZone();
  const todayOffset = dayOffset(todayStr);

  const weekTicks: { offset: number; label: string }[] = [];
  for (let d = 0; d <= totalDays; d += 7) {
    const tickDate = new Date(minDate.getTime() + d * 86400000);
    weekTicks.push({ offset: d, label: fmtDay(localDateKey(tickDate), { year: false }) });
  }

  return (
    <div>
      <div className="gantt-wrap">
        <div className="gantt-labels">
          <div className="gantt-header-spacer" />
          {rows.map(({ task: t, depth }) => (
            <div key={t.id} className="gantt-label-row" style={{ paddingLeft: 10 + depth * 16 }} title={t.title}>
              {depth > 0 && <span className="wbs-connector">&#8627;</span>}
              {t.title}
            </div>
          ))}
        </div>
        <div
          className="gantt-track-wrap"
          ref={trackRef}
          {...(trackScrolls ? { tabIndex: 0, role: "region", "aria-label": "Task timeline, scrollable" } : {})}
        >
          <div style={{ width: trackWidth, position: "relative" }}>
            <div className="gantt-header" style={{ width: trackWidth }}>
              {weekTicks.map((tick) => (
                <div key={tick.offset} className="gantt-header-tick" style={{ left: tick.offset * pxPerDay }}>
                  {tick.label}
                </div>
              ))}
              {todayOffset >= 0 && todayOffset <= totalDays && (
                <div className="gantt-header-tick gantt-header-tick-today" style={{ left: todayOffset * pxPerDay }}>
                  Today
                </div>
              )}
            </div>
            {rows.map(({ task: t }) => {
              const startOffset = dayOffset(t.start_date || t.due_date!);
              const endOffset = dayOffset(t.due_date!);
              const left = Math.min(startOffset, endOffset) * pxPerDay;
              const width = Math.max(Math.abs(endOffset - startOffset) * pxPerDay, 8);
              return (
                <div key={t.id} className="gantt-row" style={{ width: trackWidth }}>
                  <div
                    className={`gantt-bar gantt-bar-${t.status}`}
                    style={{ left, width }}
                    title={`${t.title}: ${fmtDay(t.start_date || t.due_date)} → ${fmtDay(t.due_date)}`}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="gantt-legend">
        <span><span className="gantt-swatch gantt-bar-not_started" /> Not started</span>
        <span><span className="gantt-swatch gantt-bar-in_progress" /> In progress</span>
        <span><span className="gantt-swatch gantt-bar-blocked" /> Blocked</span>
        <span><span className="gantt-swatch gantt-bar-done" /> Done</span>
      </div>
    </div>
  );
}

// v202 (collapse pattern, Wren Dec 3, 2026): a register list section.
// The 44px header row is the tap target, the chevron at the right
// rotates 90deg, a folded header still carries its grey count and its
// red attention badge (capped 9+), and the open state is remembered
// per section via useLayerOpen, the same store LayerGroup uses.
function RegisterSection({ id, title, count, attention, defaultOpen, children }: {
  id: string; title: string; count: number; attention: number; defaultOpen: boolean; children: React.ReactNode;
}) {
  const [open, toggle] = useLayerOpen(id, defaultOpen);
  const panelId = useId();
  return (
    <div className="tk-sec">
      <button type="button" className="tk-sec-head" aria-expanded={open} aria-controls={panelId} onClick={toggle}>
        <span className="tk-sec-title">{title}</span>
        <span className="tk-sec-count">{count}</span>
        {attention > 0 && <span className="tk-sec-attn">{badgeCount(attention)}</span>}
        <span className={`tk-sec-chev${open ? " is-open" : ""}`} aria-hidden="true">▸</span>
      </button>
      <div id={panelId} hidden={!open}>
        {open ? children : null}
      </div>
    </div>
  );
}

function IssuesTab({ projectId, projectName, highlightId }: { projectId: string; projectName: string; highlightId?: string | null }) {
  const issueTitleRef = useRef<HTMLInputElement>(null);
  const { setRowRef, jumpTo } = useRowHighlight();
  const [, setLocalParams] = useSearchParams();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [issueLinks, setIssueLinks] = useState<IssueTaskLink[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<Issue["severity"]>("medium");
  const [owner, setOwner] = useState("");
  const [newStatus, setNewStatus] = useState<Issue["status"]>("open");
  const [view, setView] = useState<"list" | "board">("list");
  const [dragOverStatus, setDragOverStatus] = useState<Issue["status"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // v190 (Phase 5): the panel-template state -- search + chips over one
  // list, the selected issue in the detail panel, per-field editors, and
  // delete with the 10-second Undo.
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | Issue["status"]>("all");
  const [selId, setSelId] = useState<string | null>(null);
  const [editField, setEditField] = useState<null | "title" | "description" | "owner" | "resolution">(null);
  const [statusEditing, setStatusEditing] = useState(false);
  const [severityEditing, setSeverityEditing] = useState(false);
  const [dTitle, setDTitle] = useState("");
  const [dDesc, setDDesc] = useState("");
  const [dOwner, setDOwner] = useState("");
  const [dResolution, setDResolution] = useState("");
  const [linkTaskId, setLinkTaskId] = useState("");
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);

  async function load() {
    const [{ issues }, { tasks }, { issueLinks }] = await Promise.all([
      api.listIssues(projectId),
      api.listTasks(projectId),
      api.listRaidTaskLinks(projectId),
    ]);
    setIssues(issues);
    setTasks(tasks);
    setIssueLinks(issueLinks);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  useEffect(() => {
    if (!highlightId || loading) return;
    const match = issues.find((i) => i.id === highlightId);
    if (!match) return;
    setSelId(match.id);
    setChip("all");
    setQuery("");
    if (view !== "list") setView("list");
    requestAnimationFrame(() => jumpTo(highlightId));
    setLocalParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("highlight");
      return next;
    }, { replace: true });
  }, [highlightId, loading, issues]);

  async function addIssue(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    try {
      await api.createIssue(projectId, title.trim(), description || undefined, severity, owner || undefined, newStatus);
      setTitle("");
      setDescription("");
      setSeverity("medium");
      setOwner("");
      setNewStatus("open");
      announce("Issue added.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't log that issue.");
    }
  }

  async function setStatus(issueId: string, status: Issue["status"]) {
    await api.updateIssue(issueId, { status });
    load();
  }

  async function changeSeverity(issueId: string, next: Issue["severity"]) {
    await api.updateIssue(issueId, { severity: next });
    load();
  }

  function onDropOnColumn(e: React.DragEvent, status: Issue["status"]) {
    e.preventDefault();
    setDragOverStatus(null);
    const issueId = e.dataTransfer.getData("text/plain");
    if (issueId) setStatus(issueId, status);
  }

  // v190: per-field saves from the panel. Description, owner, and
  // resolution clear with an explicit null (issues.mts is set-or-clear
  // for all three as of v190).
  function beginEdit(field: NonNullable<typeof editField>, i: Issue) {
    if (field === "title") setDTitle(i.title);
    if (field === "description") setDDesc(i.description || "");
    if (field === "owner") setDOwner(i.owner_name || "");
    if (field === "resolution") setDResolution(i.resolution || "");
    setEditField(editField === field ? null : field);
  }

  async function saveField(i: Issue, field: NonNullable<typeof editField>) {
    try {
      if (field === "title") {
        if (!dTitle.trim()) return;
        await api.updateIssue(i.id, { title: dTitle.trim() });
      } else if (field === "description") {
        await api.updateIssue(i.id, { description: dDesc.trim() || null });
      } else if (field === "owner") {
        await api.updateIssue(i.id, { owner_name: dOwner.trim() || null });
      } else if (field === "resolution") {
        await api.updateIssue(i.id, { resolution: dResolution.trim() || null });
      }
      setEditField(null);
      announce("Issue updated.");
      noteProjectChanged(projectId);
      load();
    } catch {
      setError("Could not save that change. Try again.");
    }
  }

  // v190: delete is immediate, with the 10-second Undo (the app-wide
  // standard from Phase 4).
  async function removeIssue(i: Issue) {
    try {
      await api.deleteIssue(i.id);
    } catch {
      setError("Could not delete that issue. Try again.");
      return;
    }
    setIssues((cur) => cur.filter((x) => x.id !== i.id));
    if (selId === i.id) setSelId(null);
    setUndo({ id: i.id, label: i.title });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 10000);
    announce("Deleted.");
  }

  async function undoDelete() {
    if (!undo) return;
    const target = undo;
    setUndo(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    try {
      await api.restoreIssue(target.id);
      announce("Restored.");
      load();
    } catch {
      setError("Could not restore that issue. It is still in Trash.");
    }
  }

  // "Blocks tasks" -- the task(s) this issue is preventing progress on,
  // set from this panel and reflected read-only in the task's own panel.
  async function addTaskLink(issueId: string) {
    if (!linkTaskId) return;
    await api.linkRaidToTask(projectId, "issue", issueId, linkTaskId);
    setLinkTaskId("");
    load();
  }

  async function removeTaskLink(linkId: string) {
    await api.unlinkRaidFromTask(linkId, "issue");
    load();
  }

  function jumpToTask(taskId: string) {
    setLocalParams({ tab: "tasks", highlight: taskId });
  }

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
      </div>
    );
  }

  const openIssues = issues.filter((i) => i.status !== "resolved");
  const highCritOpen = issues.filter((i) => i.status !== "resolved" && (i.severity === "high" || i.severity === "critical"));
  const resolvedIssues = issues.filter((i) => i.status === "resolved");
  const q = query.trim().toLowerCase();
  const visibleIssues = issues.filter((i) =>
    (chip === "all" || i.status === chip) &&
    (!q || i.title.toLowerCase().includes(q) || (i.description || "").toLowerCase().includes(q) || (i.owner_name || "").toLowerCase().includes(q))
  );
  const sel = issues.find((i) => i.id === selId) ?? visibleIssues[0] ?? null;
  const selLinks = sel ? issueLinks.filter((l) => l.issue_id === sel.id) : [];
  const selUnlinked = sel ? tasks.filter((t) => !selLinks.some((l) => l.task_id === t.id)) : [];

  // v202 (collapse pattern): one row renderer for the flat list and
  // the sectioned browse below, so the two never drift.
  function renderIssueRow(i: Issue) {
    const blocks = issueLinks.filter((l) => l.issue_id === i.id).length;
    return (
      <li
        key={i.id}
        className={`tk-row${sel?.id === i.id ? " tk-row-selected" : ""}`}
        ref={(el) => setRowRef(i.id, el)}
      >
        <button type="button" className="tk-row-title" aria-current={sel?.id === i.id || undefined} onClick={() => { setSelId(i.id); setEditField(null); }}>
          {i.title}
        </button>
        <span className="tk-row-meta">
          {i.owner_name || "No owner"}
          {i.status === "resolved" && i.resolution ? ` · Resolved: ${i.resolution}` : ""}
          {blocks > 0 ? ` · Blocks ${blocks} ${blocks === 1 ? "task" : "tasks"}` : ""}
        </span>
        <span className={`pill ${SEVERITY_PILL[i.severity]}`}>{SEVERITY_LABEL[i.severity]}</span>
      </li>
    );
  }

  // v202: in the default browse (no chip, no search) the list groups
  // into collapse-pattern sections -- Needs a look (unresolved, high
  // or critical, or no owner) open, the rest one tap away. Any chip or
  // search flattens back to the one list.
  const issueNeedsLook = (i: Issue) =>
    i.status !== "resolved" && (i.severity === "high" || i.severity === "critical" || !(i.owner_name ?? "").trim());
  const sectionedIssues = chip === "all" && !q;
  const issueSections = [
    { id: "issues-need", title: "Needs a look", rows: visibleIssues.filter(issueNeedsLook), defaultOpen: true },
    { id: "issues-open", title: "Open and in progress", rows: visibleIssues.filter((i) => !issueNeedsLook(i) && i.status !== "resolved"), defaultOpen: false },
    { id: "issues-resolved", title: "Resolved", rows: visibleIssues.filter((i) => i.status === "resolved"), defaultOpen: false },
  ];

  const headline = `${issues.length} issue${issues.length === 1 ? "" : "s"}${openIssues.length > 0 ? `, ${openIssues.length} open` : ""}`;
  const subParts: string[] = [];
  if (openIssues.length > 0) subParts.push(`${openIssues.length} still open`);
  if (highCritOpen.length > 0) subParts.push(`${highCritOpen.length} high or critical`);
  if (resolvedIssues.length > 0) subParts.push(`${resolvedIssues.length} resolved`);
  if (issues.length > 0 && openIssues.length === 0) subParts.push("all resolved");

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <section className="tk-panel">
      <p className="tk-eyebrow">{projectName} · Track · Issues</p>
      <h1 className="tk-headline">{headline}</h1>
      {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
      <p className="muted" style={{ marginBottom: 16, maxWidth: 640 }}>
        Problems that are already happening and need someone to sort them out. Log them here so they
        get an owner and a status, not just a mention in a meeting.
      </p>
      <HowItWorks label="How issues work" article="issues">
        An issue is a problem that is already here, unlike a risk, which might happen. When a risk turns real, promote it from the Risks register and it lands here with its history attached.
      </HowItWorks>

      {issues.length > 0 && (
        <StatCards>
          <StatCard label="Open" value={String(issues.filter((i) => i.status !== "resolved").length)} />
          <StatCard label="High or critical" value={String(issues.filter((i) => i.status !== "resolved" && (i.severity === "high" || i.severity === "critical")).length)} tone={issues.some((i) => i.status !== "resolved" && (i.severity === "high" || i.severity === "critical")) ? "bad" : undefined} />
          <StatCard label="Resolved" value={String(issues.filter((i) => i.status === "resolved").length)} />
        </StatCards>
      )}

<QuickAddForm
            storageKey="issues"
            hasRows={issues.length > 0}
            startExpanded={false}
            onSubmit={addIssue}
            quick={
              <>
                <label htmlFor="f-projecthome-1595" className="sr-only">Issue</label>
                <input id="f-projecthome-1595" ref={issueTitleRef} className="quick-add-title" aria-required="true" placeholder="What's the issue?" value={title} onChange={(e) => setTitle(e.target.value)} />
                <select aria-label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value as Issue["severity"])}>
                  {Object.entries(SEVERITY_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>{label} severity</option>
                  ))}
                </select>
                <button className="btn btn-primary">Log issue</button>
              </>
            }
            more={
              <>
                <label htmlFor="f-projecthome-1597">Description (optional)</label>
                <textarea id="f-projecthome-1597" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
                <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
                  <input aria-label="Owner (optional)" placeholder="Owner (optional)" value={owner} onChange={(e) => setOwner(e.target.value)} />
                  <select value={newStatus} onChange={(e) => setNewStatus(e.target.value as Issue["status"])} title="Status" aria-label="Status">
                    {Object.entries(ISSUE_STATUS_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </div>
              </>
            }
          />
      {error && <p className="form-error">{error}</p>}

      {issues.length === 0 ? (
        <>
          <TeachEmpty title="No issues logged yet" body="Log one when something goes wrong or gets in the way. An issue is a problem that is already here; a risk that has not happened yet belongs in Risks." actionLabel="Log an issue" onAction={() => { issueTitleRef.current?.scrollIntoView({ block: "center" }); issueTitleRef.current?.focus(); }} article="issues" />
        </>
      ) : (
        <div className="tk-work">
          <section className="tk-panel" aria-label="Issues">
            <div className="tk-toolbar">
              <input
                className="tk-search"
                type="search"
                placeholder="Search issues"
                aria-label="Search issues"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="tk-chips" role="group" aria-label="Filter issues">
                {([["all", "All"], ["open", "Open"], ["in_progress", "In progress"], ["resolved", "Resolved"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={`tk-chip${chip === key ? " on" : ""}`} aria-pressed={chip === key} onClick={() => setChip(key)}>{label}</button>
                ))}
              </div>
              <div className="tk-seg" role="group" aria-label="View">
                {([["list", "List"], ["board", "Board"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={view === key ? "on" : ""} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>
                ))}
              </div>
            </div>

            {view === "board" ? (
              <div className="kanban-board kanban-board-3">
                {(Object.keys(ISSUE_STATUS_LABEL) as Issue["status"][]).map((status) => (
                  <div
                    key={status}
                    className={dragOverStatus === status ? "kanban-column kanban-column-over" : "kanban-column"}
                    onDragOver={(e) => { e.preventDefault(); setDragOverStatus(status); }}
                    onDragLeave={() => setDragOverStatus(null)}
                    onDrop={(e) => onDropOnColumn(e, status)}
                  >
                    <div className="kanban-column-head">
                      {ISSUE_STATUS_LABEL[status]}
                      <span className="kanban-column-count">{issues.filter((i) => i.status === status).length}</span>
                    </div>
                    {issues.filter((i) => i.status === status).map((i) => (
                      <div
                        key={i.id}
                        className="kanban-card"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/plain", i.id)}
                        onClick={() => { setSelId(i.id); setEditField(null); }}
                      >
                        <span className={`pill ${SEVERITY_PILL[i.severity]}`} style={{ marginBottom: 6, display: "inline-block" }}>
                          {SEVERITY_LABEL[i.severity]}
                        </span>
                        <div>{i.title}</div>
                        <div className="muted">{i.owner_name || "unassigned"}</div>
                      </div>
                    ))}
                    {issues.filter((i) => i.status === status).length === 0 && (
                      <div className="muted kanban-empty">Drop issues here</div>
                    )}
                  </div>
                ))}
              </div>
            ) : visibleIssues.length === 0 ? (
              <p className="tk-empty">
                No issues match.{" "}
                <button type="button" className="tk-action" onClick={() => { setChip("all"); setQuery(""); }}>Clear the search and filters</button>
              </p>
            ) : sectionedIssues ? (
              <div>
                {issueSections.filter((sec) => sec.rows.length > 0).map((sec) => (
                  <RegisterSection
                    key={sec.id}
                    id={sec.id}
                    title={sec.title}
                    count={sec.rows.length}
                    attention={sec.rows.filter((i) => i.severity === "high" || i.severity === "critical").length}
                    defaultOpen={sec.defaultOpen}
                  >
                    <ul className="tk-list">{sec.rows.map(renderIssueRow)}</ul>
                  </RegisterSection>
                ))}
              </div>
            ) : (
              <ul className="tk-list">
                {visibleIssues.map(renderIssueRow)}
              </ul>
            )}

            <div className="tk-foot">
              <span className="muted">Showing {view === "board" ? issues.length : visibleIssues.length} of {issues.length}</span>
            </div>
          </section>

          <section className="tk-panel tk-detail" aria-label="Issue detail">
            <p className="tk-eyebrow">Issue detail</p>
            {!sel ? (
              <p className="tk-empty">Pick an issue and its details land here — every field can be changed or cleared, nothing is saved by accident.</p>
            ) : (
              <>
                {editField === "title" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Issue title" value={dTitle} onChange={(e) => setDTitle(e.target.value)} autoFocus />
                    <button className="btn btn-primary btn-small" type="button" disabled={!dTitle.trim()} onClick={() => saveField(sel, "title")}>Save</button>
                    <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                  </div>
                ) : (
                  <h2 className="tk-detail-title">
                    {sel.title}{" "}
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit title" title="Edit title" onClick={() => beginEdit("title", sel)}><PencilIcon /></button>
                  </h2>
                )}

                {fieldRow(
                  "Status",
                  ISSUE_STATUS_LABEL[sel.status],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change status" title="Change status" onClick={() => setStatusEditing(!statusEditing)}><PencilIcon /></button>,
                  statusEditing && (
                    <select aria-label="Status" className={`status-select status-select-${sel.status}`} value={sel.status} onChange={async (e) => { await setStatus(sel.id, e.target.value as Issue["status"]); setStatusEditing(false); }}>
                      {Object.entries(ISSUE_STATUS_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ),
                )}

                {fieldRow(
                  "Severity",
                  SEVERITY_LABEL[sel.severity],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change severity" title="Change severity" onClick={() => setSeverityEditing(!severityEditing)}><PencilIcon /></button>,
                  severityEditing && (
                    <select aria-label="Severity" value={sel.severity} onChange={async (e) => { await changeSeverity(sel.id, e.target.value as Issue["severity"]); setSeverityEditing(false); }}>
                      {Object.entries(SEVERITY_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ),
                )}

                {fieldRow(
                  "Owner",
                  sel.owner_name ? sel.owner_name : <span className="tk-notset">No owner</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.owner_name ? "Change owner" : "Assign owner"} title={sel.owner_name ? "Change owner" : "Assign owner"} onClick={() => beginEdit("owner", sel)}><PencilIcon /></button>,
                  editField === "owner" && (
                    <span className="tk-field-edit">
                      <input aria-label="Owner" value={dOwner} onChange={(e) => setDOwner(e.target.value)} placeholder="Unassigned" />
                      <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "owner")}>Save</button>
                      <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Description",
                  sel.description ? sel.description : <span className="tk-notset">No description</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.description ? "Edit description" : "Add description"} title={sel.description ? "Edit description" : "Add description"} onClick={() => beginEdit("description", sel)}><PencilIcon /></button>,
                  editField === "description" && (
                    <span className="tk-field-edit tk-field-edit-block">
                      <textarea aria-label="Description" rows={4} value={dDesc} onChange={(e) => setDDesc(e.target.value)} />
                      <span className="tk-field-edit">
                        <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "description")}>Save</button>
                        <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                      </span>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Resolution",
                  sel.resolution ? sel.resolution : <span className="tk-notset">Not written yet</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.resolution ? "Edit resolution" : "Add resolution"} title={sel.resolution ? "Edit resolution" : "Add resolution"} onClick={() => beginEdit("resolution", sel)}><PencilIcon /></button>,
                  editField === "resolution" && (
                    <span className="tk-field-edit tk-field-edit-block">
                      <textarea aria-label="Resolution" rows={2} value={dResolution} onChange={(e) => setDResolution(e.target.value)} placeholder="How was this resolved?" />
                      <span className="tk-field-edit">
                        <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "resolution")}>Save</button>
                        <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                      </span>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Blocks tasks",
                  selLinks.length === 0
                    ? <span className="tk-notset">Not linked to any task yet</span>
                    : `${selLinks.length} linked task${selLinks.length === 1 ? "" : "s"}`,
                  null,
                  (selLinks.length > 0 || selUnlinked.length > 0) && (
                    <>
                      {selLinks.length > 0 && (
                        <div className="link-chip-list">
                          {selLinks.map((l) => (
                            <div key={l.id} className="link-chip">
                              <button type="button" className="link-chip-label link-chip-label-btn" onClick={() => jumpToTask(l.task_id)}>
                                <span>{l.task_title}</span>
                              </button>
                              <button className="link-chip-remove" type="button" onClick={() => removeTaskLink(l.id)} title="Unlink" aria-label="Unlink">&times;</button>
                            </div>
                          ))}
                        </div>
                      )}
                      {selUnlinked.length > 0 && (
                        <span className="link-add-row">
                          <select aria-label="Task to link" value={linkTaskId} onChange={(e) => setLinkTaskId(e.target.value)}>
                            <option value="">Link a task...</option>
                            {selUnlinked.map((t) => (
                              <option key={t.id} value={t.id}>{t.title}</option>
                            ))}
                          </select>
                          <button className="btn btn-ghost btn-small" type="button" onClick={() => addTaskLink(sel.id)} disabled={!linkTaskId}>Link</button>
                        </span>
                      )}
                    </>
                  ),
                )}

                {fieldRow(
                  "Logged",
                  fmtMoment(sel.created_at, null, { dayOnly: true }),
                  null,
                  null,
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeIssue(sel)}>Delete issue</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {undo && (
        <div className="tk-undo" role="status">
          <span>“{undo.label}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setUndo(null); if (undoTimer.current) window.clearTimeout(undoTimer.current); }}>&times;</button>
        </div>
      )}
    </section>
  );
}
function RisksTab({ projectId, projectName, highlightId }: { projectId: string; projectName: string; highlightId?: string | null }) {
  const confirmDialog = useConfirm();
  // v163: the Delight layer notes ride the Delight toggle like every egg.
  const { enabled: delight } = useDelight();
  const { setRowRef, jumpTo } = useRowHighlight();
  const [, setLocalParams] = useSearchParams();
  const [risks, setRisks] = useState<Risk[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [riskLinks, setRiskLinks] = useState<RiskTaskLink[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  // v157: probability/impact are entered as 1-5 scores ("" = not scored);
  // the server derives the low/medium/high bands from them on save.
  const [probabilityScore, setProbabilityScore] = useState("");
  const [impactScore, setImpactScore] = useState("");
  const [mitigation, setMitigation] = useState("");
  const [owner, setOwner] = useState("");
  const [newStatus, setNewStatus] = useState<Risk["status"]>("open");
  const [view, setView] = useState<"list" | "board" | "matrix">("list");
  // v158: the register leads with the highest exposure by default; the
  // choice is remembered in this browser only, like the Tasks sort.
  const [riskSort, setRiskSort] = useState<RiskSort>(() => {
    try {
      const v = window.localStorage.getItem("tasketra.risks.sort");
      return isRiskSort(v) ? v : "exposure";
    } catch { return "exposure"; }
  });
  function changeRiskSort(v: string) {
    if (!isRiskSort(v)) return;
    setRiskSort(v);
    try { window.localStorage.setItem("tasketra.risks.sort", v); } catch { /* storage unavailable: the choice just won't be remembered */ }
  }
  const sortedRisks = sortRisks(risks, riskSort);
  const [dragOverStatus, setDragOverStatus] = useState<Risk["status"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Phase 5 (v188): the detail panel replaces the drawer. One list,
  // filtered by search + chips (the old duplicated "Needs a look" list
  // is a chip now); every field edits in place, per field.
  const [selId, setSelId] = useState<string | null>(null);
  const [editField, setEditField] = useState<null | "title" | "rating" | "description" | "mitigation" | "owner">(null);
  const [statusEditing, setStatusEditing] = useState(false);
  const [dTitle, setDTitle] = useState("");
  const [dProb, setDProb] = useState("");
  const [dImp, setDImp] = useState("");
  const [dDesc, setDDesc] = useState("");
  const [dMit, setDMit] = useState("");
  const [dOwner, setDOwner] = useState("");
  const [linkTaskId, setLinkTaskId] = useState("");
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | "high" | "need" | "resolved">("all");
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);

  async function load() {
    const [{ risks }, { tasks }, { riskLinks }] = await Promise.all([
      api.listRisks(projectId),
      api.listTasks(projectId),
      api.listRaidTaskLinks(projectId),
    ]);
    setRisks(risks);
    setTasks(tasks);
    setRiskLinks(riskLinks);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  useEffect(() => () => {
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
  }, []);

  useEffect(() => {
    if (!highlightId || loading) return;
    const match = risks.find((r) => r.id === highlightId);
    if (!match) return;
    setView("list");
    setChip("all");
    setQuery("");
    setSelId(match.id);
    jumpTo(highlightId);
    setLocalParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("highlight");
      return next;
    }, { replace: true });
  }, [highlightId, loading, risks]);

  async function addRisk(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    // Scores come as a pair: a probability with no impact (or the reverse)
    // is a half-finished rating, so stop here rather than guess.
    if ((probabilityScore === "") !== (impactScore === "")) {
      setError("Score both probability and impact, or leave both unscored.");
      return;
    }
    setError("");
    try {
      await api.createRisk(
        projectId, title.trim(), description || undefined, undefined, undefined,
        mitigation || undefined, owner || undefined, newStatus,
        probabilityScore === "" ? null : Number(probabilityScore),
        impactScore === "" ? null : Number(impactScore)
      );
      setTitle("");
      setDescription("");
      setProbabilityScore("");
      setImpactScore("");
      setMitigation("");
      setOwner("");
      setNewStatus("open");
      announce("Risk added.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't log that risk.");
    }
  }

  async function setStatus(riskId: string, status: Risk["status"]) {
    await api.updateRisk(riskId, { status });
    load();
  }

  function onDropOnColumn(e: React.DragEvent, status: Risk["status"]) {
    e.preventDefault();
    setDragOverStatus(null);
    const riskId = e.dataTransfer.getData("text/plain");
    if (riskId) setStatus(riskId, status);
  }

  // "Recognize when a risk becomes an issue" (PMI) -- one action that
  // creates the matching Issue with the risk's details carried over, and
  // marks the Risk resolved, instead of a PM having to do both by hand.
  async function promoteToIssue(r: Risk) {
    if (!(await confirmDialog(`Turn risk "${r.title}" into an issue? This creates a new issue with the same details and marks the risk resolved.`))) return;
    const exposure = riskExposureFor(r);
    const issueDescription = ["Promoted from a risk.", r.description, r.mitigation ? `Planned mitigation: ${r.mitigation}` : null]
      .filter(Boolean)
      .join("\n\n");
    try {
      await api.createIssue(projectId, r.title, issueDescription || undefined, exposure, r.owner_name || undefined);
      await api.updateRisk(r.id, { status: "resolved" });
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't turn that risk into an issue.");
    }
  }

  function jumpToTask(taskId: string) {
    setLocalParams({ tab: "tasks", highlight: taskId });
  }

  const openRisks = risks.filter((r) => r.status !== "resolved");
  const highRisks = risks.filter((r) => isHighExposureRisk(r));
  const needsLook = risksNeedingALook(risks, riskSort);
  const headline = (() => {
    let h = `${risks.length} ${risks.length === 1 ? "risk" : "risks"}`;
    if (highRisks.length > 0) h += `, ${highRisks.length} high exposure`;
    else if (needsLook.length > 0) h += `, ${needsLook.length} need${needsLook.length === 1 ? "s" : ""} a look`;
    return h;
  })();
  const subParts: string[] = [];
  if (openRisks.length > 0) subParts.push(`${openRisks.length} open`);
  if (risks.length - openRisks.length > 0) subParts.push(`${risks.length - openRisks.length} resolved`);
  const unscoredOpen = openRisks.filter((r) => riskScore(r) === null).length;
  if (unscoredOpen > 0) subParts.push(`${unscoredOpen} not scored yet`);
  const unownedOpen = openRisks.filter((r) => !(r.owner_name ?? "").trim()).length;
  if (unownedOpen > 0) subParts.push(`${unownedOpen} without an owner`);
  const subLine = subParts.join(" · ");

  const q = query.trim().toLowerCase();
  const visibleRisks = sortedRisks.filter((r) => {
    if (chip === "high" && !isHighExposureRisk(r)) return false;
    if (chip === "need" && !needsLook.some((n) => n.id === r.id)) return false;
    if (chip === "resolved" && r.status !== "resolved") return false;
    if (q && !`${r.title} ${r.owner_name || ""} ${r.mitigation || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const sel = (selId ? risks.find((r) => r.id === selId) : undefined) || visibleRisks[0] || null;
  const selLinks = sel ? riskLinks.filter((l) => l.risk_id === sel.id) : [];
  const selUnlinked = sel ? tasks.filter((t) => !selLinks.some((l) => l.task_id === t.id)) : [];

  // v202 (collapse pattern): one row renderer for the flat list and the
  // sectioned browse below, so the two never drift.
  function renderRiskRow(r: Risk) {
    const exposure = riskExposureFor(r);
    const score = riskScore(r);
    return (
      <li
        key={r.id}
        ref={(el) => { setRowRef(r.id, el); }}
        className={`tk-row${sel?.id === r.id ? " tk-row-selected" : ""}`}
      >
        <div className="tk-row-main">
          <button type="button" className="tk-row-title" aria-current={sel?.id === r.id || undefined} onClick={() => setSelId(r.id)}>{r.title}</button>
          <div className="tk-row-meta">
            {r.owner_name || "No owner"} · {RISK_STATUS_LABEL[r.status]}
            {r.mitigation ? ` · ${r.mitigation}` : ""}
            {` · Logged ${fmtMoment(r.created_at, null, { dayOnly: true })}`}
          </div>
        </div>
        {score !== null && <span className="pill pill-navy">Score {score}</span>}
        <span className={`pill ${EXPOSURE_PILL[exposure]}`}>{LEVEL_LABEL[exposure]}</span>
        <RowActionsMenu
          label={`More actions for ${r.title}`}
          items={[
            ...(r.status !== "resolved" ? [{ label: "This became an issue", onSelect: () => promoteToIssue(r) }] : []),
            { label: "Delete", danger: true, onSelect: () => removeRisk(r) },
          ]}
        />
      </li>
    );
  }

  // v202: in the default browse (no chip, no search) the list groups
  // into collapse-pattern sections -- Needs a look open, the rest one
  // tap away. Any chip or search flattens back to the one list.
  const sectionedRisks = chip === "all" && !q;
  const needIds = new Set(needsLook.map((r) => r.id));
  const riskSections = [
    { id: "risks-need", title: "Needs a look", rows: visibleRisks.filter((r) => needIds.has(r.id)), defaultOpen: true },
    { id: "risks-open", title: "Open and monitoring", rows: visibleRisks.filter((r) => !needIds.has(r.id) && r.status !== "resolved"), defaultOpen: false },
    { id: "risks-resolved", title: "Resolved", rows: visibleRisks.filter((r) => r.status === "resolved"), defaultOpen: false },
  ];

  useEffect(() => {
    setEditField(null);
    setStatusEditing(false);
  }, [sel?.id]);

  function beginEdit(field: NonNullable<typeof editField>) {
    if (!sel) return;
    if (field === "title") setDTitle(sel.title);
    if (field === "rating") {
      setDProb(sel.probability_score != null ? String(sel.probability_score) : "");
      setDImp(sel.impact_score != null ? String(sel.impact_score) : "");
    }
    if (field === "description") setDDesc(sel.description || "");
    if (field === "mitigation") setDMit(sel.mitigation || "");
    if (field === "owner") setDOwner(sel.owner_name || "");
    setEditField(field);
  }

  async function saveField(field: NonNullable<typeof editField>) {
    if (!sel) return;
    try {
      if (field === "title") {
        if (!dTitle.trim()) return;
        await api.updateRisk(sel.id, { title: dTitle.trim() });
      } else if (field === "rating") {
        // Scores stay a pair, exactly as in the old drawer: both set,
        // or both cleared (clearing the scores keeps the earlier
        // low/medium/high rating).
        if ((dProb === "") !== (dImp === "")) {
          setError("Score both probability and impact, or leave both unscored.");
          return;
        }
        await api.updateRisk(sel.id, {
          probability_score: dProb === "" ? null : Number(dProb),
          impact_score: dImp === "" ? null : Number(dImp),
        });
      } else if (field === "description") {
        // v188: an emptied description clears it (the risks function is
        // set-or-clear for description now, like mitigation).
        await api.updateRisk(sel.id, { description: dDesc.trim() === "" ? null : dDesc } as any);
      } else if (field === "mitigation") {
        await api.updateRisk(sel.id, { mitigation: dMit.trim() === "" ? null : dMit } as any);
      } else if (field === "owner") {
        await api.updateRisk(sel.id, { owner_name: dOwner.trim() === "" ? null : dOwner.trim() } as any);
      }
      setError("");
      setEditField(null);
      announce("Saved.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't save that change.");
    }
  }

  // Delete + 10-second Undo (the Phase 4 standard): no confirm dialog;
  // the Undo bar is the safety net, and Trash keeps the risk after that.
  async function removeRisk(r: Risk) {
    try {
      await api.deleteRisk(r.id);
      if (selId === r.id) setSelId(null);
      setUndo({ id: r.id, label: r.title });
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndo(null), 10000);
      announce("Risk deleted. You have 10 seconds to undo.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't delete that risk.");
    }
  }

  async function undoDelete() {
    if (!undo) return;
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    const id = undo.id;
    setUndo(null);
    await api.restoreRisk(id);
    announce("Risk restored.");
    load();
  }

  // "Blocks tasks" -- the task(s) this risk would block if it hits, set
  // from this panel and reflected read-only in the task's own panel.
  async function addTaskLink() {
    if (!sel || !linkTaskId) return;
    await api.linkRaidToTask(projectId, "risk", sel.id, linkTaskId);
    setLinkTaskId("");
    load();
  }

  async function removeTaskLink(linkId: string) {
    await api.unlinkRaidFromTask(linkId, "risk");
    load();
  }

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
      </div>
    );
  }

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  const selExposure = sel ? riskExposureFor(sel) : null;
  const selScore = sel ? riskScore(sel) : null;

  const quickAdd = (
    <QuickAddForm
      storageKey="risks"
      hasRows={risks.length > 0}
      startExpanded={false}
      onSubmit={addRisk}
      quick={
        <>
          <label htmlFor="f-projecthome-1962" className="sr-only">Risk</label>
          <input id="f-projecthome-1962" className="quick-add-title" aria-required="true" placeholder="What could go wrong?" value={title} onChange={(e) => setTitle(e.target.value)} />
          <select aria-label="Probability" value={probabilityScore} onChange={(e) => setProbabilityScore(e.target.value)}>
            <option value="">Not scored</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>{n} · {SCORE_LABEL[n]} probability</option>
            ))}
          </select>
          <select aria-label="Impact" value={impactScore} onChange={(e) => setImpactScore(e.target.value)}>
            <option value="">Not scored</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>{n} · {SCORE_LABEL[n]} impact</option>
            ))}
          </select>
          <button className="btn btn-primary">Log risk</button>
        </>
      }
      more={
        <>
          <label htmlFor="f-projecthome-1964">Description (optional)</label>
          <textarea id="f-projecthome-1964" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          <label htmlFor="f-projecthome-1966">Mitigation plan (optional)</label>
          <textarea id="f-projecthome-1966" value={mitigation} onChange={(e) => setMitigation(e.target.value)} rows={2} />
          <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
            <input aria-label="Owner (optional)" placeholder="Owner (optional)" value={owner} onChange={(e) => setOwner(e.target.value)} />
            <select value={newStatus} onChange={(e) => setNewStatus(e.target.value as Risk["status"])} title="Status" aria-label="Status">
              {Object.entries(RISK_STATUS_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        </>
      }
    />
  );

  return (
    <div>
      <p className="tk-eyebrow">{projectName} · Track · Risks</p>
      <h1 className="tk-headline">{headline}</h1>
      {subLine && <p className="tk-sub">{subLine}</p>}
      <div style={{ margin: "10px 0 16px" }}>
        <p className="muted" style={{ margin: "0 0 6px", maxWidth: 640 }}>
          Things that might go wrong, rated by how likely they are and how much they would hurt.
        </p>
        <HowItWorks label="How risks work" article="risks">
          Score each risk on probability and impact, 1 to 5. The exposure band (low, medium, high) follows
          from the two scores. Write down what you will do about each one before it happens, that is the
          mitigation, and give it an owner. When a risk actually happens, turn it into an issue from its
          panel so the history carries over.
        </HowItWorks>
      </div>
      {error && <p className="form-error">{error}</p>}

      <StatCards>
        <StatCard label="Open" value={String(openRisks.length)} />
        <StatCard
          label="High exposure"
          value={String(highRisks.length)}
          tone={highRisks.length > 0 ? "bad" : undefined}
        />
        <StatCard label="Resolved" value={String(risks.length - openRisks.length)} />
        <StatCard
          label="Needs a look"
          value={String(needsLook.length)}
          tone={needsLook.length > 0 ? "warn" : undefined}
        />
      </StatCards>
      {delight && openRisks.length > 0 && openRisks.every((r) => riskScore(r) !== null && (r.owner_name ?? "").trim() !== "") && (
        <p className="muted layer-note">Fully loaded register, every open risk scored and owned.</p>
      )}
      {delight && risks.length > 0 && openRisks.length === 0 && (
        <p className="muted layer-note">All quiet on the risk front.</p>
      )}

      {risks.length === 0 ? (
        <section className="tk-panel" aria-label="Risks">
          {quickAdd}
          <TeachEmpty
            title="No risks logged yet"
            body="Add one above if something is worth tracking. A risk is anything that might go wrong, written down before it does, with a plan for what you will do about it."
            article="risks"
          />
        </section>
      ) : (
        <div className="tk-work">
          <section className="tk-panel" aria-label="Risks">
            {quickAdd}
            <div className="tk-toolbar">
              <input
                className="tk-search"
                type="search"
                aria-label="Search risks"
                placeholder="Search risks"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="tk-chips" role="group" aria-label="Filter risks">
                {([["all", "All"], ["high", "High exposure"], ["need", "Needs a look"], ["resolved", "Resolved"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={`tk-chip${chip === key ? " on" : ""}`} aria-pressed={chip === key} onClick={() => setChip(key)}>{label}</button>
                ))}
              </div>
              <div className="tk-seg" role="group" aria-label="View">
                {([["list", "List"], ["board", "Board"], ["matrix", "Matrix"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={view === key ? "on" : ""} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>
                ))}
              </div>
            </div>

            {view === "list" && (
              visibleRisks.length === 0 ? (
                <p className="tk-empty">
                  No risks match.{" "}
                  <button type="button" className="tk-action" onClick={() => { setChip("all"); setQuery(""); }}>Clear the search and filters</button>
                </p>
              ) : sectionedRisks ? (
                <div>
                  {riskSections.filter((sec) => sec.rows.length > 0).map((sec) => (
                    <RegisterSection
                      key={sec.id}
                      id={sec.id}
                      title={sec.title}
                      count={sec.rows.length}
                      attention={sec.rows.filter((r) => isHighExposureRisk(r)).length}
                      defaultOpen={sec.defaultOpen}
                    >
                      <ul className="tk-list">{sec.rows.map(renderRiskRow)}</ul>
                    </RegisterSection>
                  ))}
                </div>
              ) : (
                <ul className="tk-list">
                  {visibleRisks.map(renderRiskRow)}
                </ul>
              )
            )}

            {view === "board" && (
              <div className="kanban-board kanban-board-3">
                {(Object.keys(RISK_STATUS_LABEL) as Risk["status"][]).map((status) => (
                  <div
                    key={status}
                    className={dragOverStatus === status ? "kanban-column kanban-column-over" : "kanban-column"}
                    onDragOver={(e) => { e.preventDefault(); setDragOverStatus(status); }}
                    onDragLeave={() => setDragOverStatus(null)}
                    onDrop={(e) => onDropOnColumn(e, status)}
                  >
                    <div className="kanban-column-head">
                      {RISK_STATUS_LABEL[status]}
                      <span className="kanban-column-count">{visibleRisks.filter((r) => r.status === status).length}</span>
                    </div>
                    {visibleRisks.filter((r) => r.status === status).map((r) => {
                      const exposure = riskExposureFor(r);
                      return (
                        <div
                          key={r.id}
                          className="kanban-card"
                          draggable
                          onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)}
                          onClick={() => setSelId(r.id)}
                        >
                          <span className={`pill ${EXPOSURE_PILL[exposure]}`} style={{ marginBottom: 6, display: "inline-block" }}>
                            {LEVEL_LABEL[exposure]} exposure
                          </span>
                          <div>{r.title}</div>
                          <div className="muted">{r.owner_name || "unassigned"}</div>
                          {r.status !== "resolved" && (
                            <button className="btn-link" type="button" onClick={(e) => { e.stopPropagation(); promoteToIssue(r); }} style={{ marginTop: 6 }}>
                              This became an issue &rarr;
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {visibleRisks.filter((r) => r.status === status).length === 0 && (
                      <div className="muted kanban-empty">Drop risks here</div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {view === "matrix" && (
              <div>
                <p className="muted" style={{ marginBottom: 12, fontSize: 13 }}>
                  Open and monitoring risks only, placed by probability and impact. Exposure (low/medium/high)
                  is the same read used everywhere else in RAID. Click a risk to open it in the panel.
                </p>
                <RiskMatrix
                  risks={visibleRisks.filter((r) => r.status !== "resolved")}
                  onSelect={(r) => { if (r.id) setSelId(r.id); }}
                />
                <p style={{ marginTop: 12 }}>
                  <Link to={`/app/projects/${projectId}/print/risks`}>Print or share the matrix and register →</Link>
                </p>
              </div>
            )}

            {view !== "matrix" && (
              <div className="tk-foot">
                <label className="tk-sort">
                  Sorted by
                  <select aria-label="Sort risks by" value={riskSort} onChange={(e) => changeRiskSort(e.target.value)}>
                    {(Object.keys(RISK_SORT_LABEL) as RiskSort[]).map((k) => (
                      <option key={k} value={k}>{RISK_SORT_LABEL[k]}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </section>

          <section className="tk-panel tk-detail" aria-label="Risk detail">
            <p className="tk-eyebrow">Risk detail</p>
            {!sel ? (
              <p className="tk-empty">Pick a risk and its details land here — every field can be changed or cleared, nothing is saved by accident.</p>
            ) : (
              <>
                {editField === "title" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Risk title" value={dTitle} onChange={(e) => setDTitle(e.target.value)} autoFocus />
                    <button className="btn btn-primary btn-small" type="button" disabled={!dTitle.trim()} onClick={() => saveField("title")}>Save</button>
                    <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                  </div>
                ) : (
                  <h2 className="tk-detail-title">
                    {sel.title}{" "}
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit title" title="Edit title" onClick={() => beginEdit("title")}><PencilIcon /></button>
                  </h2>
                )}

                {fieldRow(
                  "Status",
                  RISK_STATUS_LABEL[sel.status],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change status" title="Change status" onClick={() => setStatusEditing(!statusEditing)}><PencilIcon /></button>,
                  statusEditing && (
                    <select aria-label="Status" className={`status-select status-select-${sel.status}`} value={sel.status} onChange={async (e) => { await setStatus(sel.id, e.target.value as Risk["status"]); setStatusEditing(false); }}>
                      {Object.entries(RISK_STATUS_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ),
                )}

                {fieldRow(
                  "Rating",
                  selExposure ? (
                    <>
                      {LEVEL_LABEL[selExposure]} exposure
                      {selScore !== null
                        ? ` · P${sel.probability_score} · I${sel.impact_score} · Score ${selScore}`
                        : ` · P ${LEVEL_LABEL[sel.probability]} · I ${LEVEL_LABEL[sel.impact]}`}
                    </>
                  ) : "",
                  <button type="button" className="tk-action pencil-btn" aria-label="Change rating" title="Change rating" onClick={() => beginEdit("rating")}><PencilIcon /></button>,
                  editField === "rating" && (
                    <>
                      <span className="tk-field-edit">
                        <select aria-label="Probability" value={dProb} onChange={(e) => setDProb(e.target.value)}>
                          <option value="">Not scored</option>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n} value={n}>{n} · {SCORE_LABEL[n]} probability</option>
                          ))}
                        </select>
                        <select aria-label="Impact" value={dImp} onChange={(e) => setDImp(e.target.value)}>
                          <option value="">Not scored</option>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n} value={n}>{n} · {SCORE_LABEL[n]} impact</option>
                          ))}
                        </select>
                        <button className="btn btn-primary btn-small" type="button" onClick={() => saveField("rating")}>Save</button>
                        <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                      </span>
                      {sel.probability_score == null && (
                        <p className="tk-note">
                          This risk still carries its earlier rating: {LEVEL_LABEL[sel.probability]} probability,{" "}
                          {LEVEL_LABEL[sel.impact]} impact. Picking 1-5 scores re-rates it; leaving both
                          unscored keeps that rating.
                        </p>
                      )}
                    </>
                  ),
                )}

                {fieldRow(
                  "Mitigation plan",
                  sel.mitigation ? sel.mitigation : <span className="tk-notset">No mitigation written</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.mitigation ? "Edit mitigation plan" : "Add mitigation plan"} title={sel.mitigation ? "Edit mitigation plan" : "Add mitigation plan"} onClick={() => beginEdit("mitigation")}><PencilIcon /></button>,
                  editField === "mitigation" && (
                    <span className="tk-field-edit tk-field-edit-block">
                      <textarea aria-label="Mitigation plan" rows={3} value={dMit} onChange={(e) => setDMit(e.target.value)} />
                      <span className="tk-field-edit">
                        <button className="btn btn-primary btn-small" type="button" onClick={() => saveField("mitigation")}>Save</button>
                        <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                      </span>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Owner",
                  sel.owner_name ? sel.owner_name : <span className="tk-notset">No owner</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.owner_name ? "Change owner" : "Assign owner"} title={sel.owner_name ? "Change owner" : "Assign owner"} onClick={() => beginEdit("owner")}><PencilIcon /></button>,
                  editField === "owner" && (
                    <span className="tk-field-edit">
                      <input aria-label="Owner" value={dOwner} onChange={(e) => setDOwner(e.target.value)} placeholder="Unassigned" />
                      <button className="btn btn-primary btn-small" type="button" onClick={() => saveField("owner")}>Save</button>
                      <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Description",
                  sel.description ? sel.description : <span className="tk-notset">No description</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.description ? "Edit description" : "Add description"} title={sel.description ? "Edit description" : "Add description"} onClick={() => beginEdit("description")}><PencilIcon /></button>,
                  editField === "description" && (
                    <span className="tk-field-edit tk-field-edit-block">
                      <textarea aria-label="Description" rows={4} value={dDesc} onChange={(e) => setDDesc(e.target.value)} />
                      <span className="tk-field-edit">
                        <button className="btn btn-primary btn-small" type="button" onClick={() => saveField("description")}>Save</button>
                        <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                      </span>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Blocks tasks",
                  selLinks.length === 0
                    ? <span className="tk-notset">Not linked to any task yet</span>
                    : `${selLinks.length} linked task${selLinks.length === 1 ? "" : "s"}`,
                  null,
                  (selLinks.length > 0 || selUnlinked.length > 0) && (
                    <>
                      {selLinks.length > 0 && (
                        <div className="link-chip-list">
                          {selLinks.map((l) => (
                            <div key={l.id} className="link-chip">
                              <button type="button" className="link-chip-label link-chip-label-btn" onClick={() => jumpToTask(l.task_id)}>
                                <span>{l.task_title}</span>
                              </button>
                              <button className="link-chip-remove" type="button" onClick={() => removeTaskLink(l.id)} title="Unlink" aria-label="Unlink">&times;</button>
                            </div>
                          ))}
                        </div>
                      )}
                      {selUnlinked.length > 0 && (
                        <span className="link-add-row">
                          <select aria-label="Task to link" value={linkTaskId} onChange={(e) => setLinkTaskId(e.target.value)}>
                            <option value="">Link a task...</option>
                            {selUnlinked.map((t) => (
                              <option key={t.id} value={t.id}>{t.title}</option>
                            ))}
                          </select>
                          <button className="btn btn-ghost btn-small" type="button" onClick={addTaskLink} disabled={!linkTaskId}>Link</button>
                        </span>
                      )}
                    </>
                  ),
                )}

                {sel.status !== "resolved" && fieldRow(
                  "Turn into an issue",
                  "If this risk has happened, turn it into an issue with the same details. The risk is marked resolved.",
                  <button type="button" className="tk-action" onClick={() => promoteToIssue(sel)}>Turn into an issue</button>,
                  null,
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeRisk(sel)}>Delete risk</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {undo && (
        <div className="tk-undo" role="status">
          <span>“{undo.label}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setUndo(null); if (undoTimer.current) window.clearTimeout(undoTimer.current); }}>&times;</button>
        </div>
      )}
    </div>
  );
}

const ASSUMPTION_STATUS_LABEL: Record<Assumption["status"], string> = {
  unconfirmed: "Unconfirmed",
  confirmed: "Confirmed",
  invalidated: "Invalidated",
};

function AssumptionsTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [assumptions, setAssumptions] = useState<Assumption[]>([]);
  const [statement, setStatement] = useState("");
  const [notes, setNotes] = useState("");
  const [owner, setOwner] = useState("");
  const [checkBy, setCheckBy] = useState("");
  const [newStatus, setNewStatus] = useState<Assumption["status"]>("unconfirmed");
  const [view, setView] = useState<"list" | "board">("list");
  const [dragOverStatus, setDragOverStatus] = useState<Assumption["status"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // v191 (Phase 5): the panel-template state -- search + chips over one
  // list, the selected assumption in the detail panel, per-field
  // editors, and delete with the 10-second Undo.
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | Assumption["status"]>("all");
  const [selId, setSelId] = useState<string | null>(null);
  const [editField, setEditField] = useState<null | "statement" | "notes" | "owner" | "checkby">(null);
  const [statusEditing, setStatusEditing] = useState(false);
  const [dStatement, setDStatement] = useState("");
  const [dNotes, setDNotes] = useState("");
  const [dOwner, setDOwner] = useState("");
  const [dCheckBy, setDCheckBy] = useState("");
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);

  async function load() {
    const { assumptions } = await api.listAssumptions(projectId);
    setAssumptions(assumptions);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  async function addAssumption(e: React.FormEvent) {
    e.preventDefault();
    if (!statement.trim()) return;
    setError("");
    try {
      await api.createAssumption(projectId, statement.trim(), notes || undefined, owner || undefined, newStatus, checkBy || undefined);
      setStatement("");
      setNotes("");
      setOwner("");
      setCheckBy("");
      setNewStatus("unconfirmed");
      announce("Assumption added.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't log that assumption.");
    }
  }

  async function setStatus(id: string, status: Assumption["status"]) {
    await api.updateAssumption(id, { status });
    load();
  }

  function onDropOnColumn(e: React.DragEvent, status: Assumption["status"]) {
    e.preventDefault();
    setDragOverStatus(null);
    const assumptionId = e.dataTransfer.getData("text/plain");
    if (assumptionId) setStatus(assumptionId, status);
  }

  // v191: per-field saves from the panel. Notes, owner, and check-by
  // clear with an explicit null (assumptions.mts is set-or-clear for
  // all three as of v191).
  function beginEdit(field: NonNullable<typeof editField>, a: Assumption) {
    if (field === "statement") setDStatement(a.statement);
    if (field === "notes") setDNotes(a.notes || "");
    if (field === "owner") setDOwner(a.owner_name || "");
    if (field === "checkby") setDCheckBy(a.check_by ? a.check_by.slice(0, 10) : "");
    setEditField(editField === field ? null : field);
  }

  async function saveField(a: Assumption, field: NonNullable<typeof editField>) {
    try {
      if (field === "statement") {
        if (!dStatement.trim()) return;
        await api.updateAssumption(a.id, { statement: dStatement.trim() });
      } else if (field === "notes") {
        await api.updateAssumption(a.id, { notes: dNotes.trim() || null });
      } else if (field === "owner") {
        await api.updateAssumption(a.id, { owner_name: dOwner.trim() || null });
      } else if (field === "checkby") {
        await api.updateAssumption(a.id, { check_by: dCheckBy || null });
      }
      setEditField(null);
      announce("Assumption updated.");
      noteProjectChanged(projectId);
      load();
    } catch {
      setError("Could not save that change. Try again.");
    }
  }

  // v191: delete is immediate, with the 10-second Undo (the app-wide
  // standard from Phase 4).
  async function removeAssumption(a: Assumption) {
    try {
      await api.deleteAssumption(a.id);
    } catch {
      setError("Could not delete that assumption. Try again.");
      return;
    }
    setAssumptions((cur) => cur.filter((x) => x.id !== a.id));
    if (selId === a.id) setSelId(null);
    setUndo({ id: a.id, label: a.statement });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 10000);
    announce("Deleted.");
  }

  async function undoDelete() {
    if (!undo) return;
    const target = undo;
    setUndo(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    try {
      await api.restoreAssumption(target.id);
      announce("Restored.");
      load();
    } catch {
      setError("Could not restore that assumption. It is still in Trash.");
    }
  }

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
      </div>
    );
  }

  const toCheck = assumptions.filter((a) => a.status === "unconfirmed");
  const pastDue = assumptions.filter((a) => a.status === "unconfirmed" && (daysUntil(a.check_by) ?? 1) < 0);
  const confirmed = assumptions.filter((a) => a.status === "confirmed");
  const invalidated = assumptions.filter((a) => a.status === "invalidated");
  const q = query.trim().toLowerCase();
  const visible = assumptions.filter((a) =>
    (chip === "all" || a.status === chip) &&
    (!q || a.statement.toLowerCase().includes(q) || (a.notes || "").toLowerCase().includes(q) || (a.owner_name || "").toLowerCase().includes(q))
  );
  const sel = assumptions.find((a) => a.id === selId) ?? visible[0] ?? null;

  const headline = `${assumptions.length} assumption${assumptions.length === 1 ? "" : "s"}${toCheck.length > 0 ? `, ${toCheck.length} to check` : ""}`;
  const subParts: string[] = [];
  if (toCheck.length > 0) subParts.push(`${toCheck.length} still to check`);
  if (pastDue.length > 0) subParts.push(`${pastDue.length} past their check date`);
  if (confirmed.length > 0) subParts.push(`${confirmed.length} confirmed`);
  if (invalidated.length > 0) subParts.push(`${invalidated.length} invalidated`);
  if (assumptions.length > 0 && toCheck.length === 0) subParts.push("nothing waiting on a check");

  const statusPill = (s: Assumption["status"]) =>
    s === "confirmed" ? "pill pill-green" : s === "invalidated" ? "pill pill-red" : "pill pill-gold";

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <section className="tk-panel">
      <p className="tk-eyebrow">{projectName} · Plan · Assumptions</p>
      <h1 className="tk-headline">{headline}</h1>
      {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
      <p className="muted" style={{ marginBottom: 16, maxWidth: 640 }}>
        Things you're treating as true for planning purposes. Write them down so the plan gets
        revisited if one turns out wrong.
      </p>
      <HowItWorks label="How assumptions work" article="assumptions">
        Each assumption gets a check date, the day someone confirms it still holds. When one turns out wrong, revisit the plan in the same sitting, because it usually moves dates, money, or scope.
      </HowItWorks>

      {assumptions.length > 0 && (
        <StatCards>
          <StatCard label="To check" value={String(assumptions.filter((a) => a.status === "unconfirmed").length)} />
          <StatCard label="Past check date" value={String(assumptions.filter((a) => a.status === "unconfirmed" && (daysUntil(a.check_by) ?? 1) < 0).length)} tone={assumptions.some((a) => a.status === "unconfirmed" && (daysUntil(a.check_by) ?? 1) < 0) ? "warn" : undefined} />
          <StatCard label="Confirmed" value={String(assumptions.filter((a) => a.status === "confirmed").length)} />
        </StatCards>
      )}

      <QuickAddForm
        storageKey="assumptions"
        hasRows={assumptions.length > 0}
        startExpanded={false}
        onSubmit={addAssumption}
        quick={
          <>
            <label htmlFor="f-projecthome-2302" className="sr-only">Assumption</label>
            <input className="quick-add-title" aria-required="true" id="f-projecthome-2302" placeholder="What are you assuming is true?" value={statement} onChange={(e) => setStatement(e.target.value)} />
            <button className="btn btn-primary">Log assumption</button>
          </>
        }
        more={
          <>
            <label htmlFor="f-projecthome-2304">Notes (optional)</label>
            <textarea id="f-projecthome-2304" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
              <input aria-label="Owner (optional)" placeholder="Owner (optional)" value={owner} onChange={(e) => setOwner(e.target.value)} />
              <DateField ariaLabel="Check by" value={checkBy} onChange={setCheckBy} />
              <select value={newStatus} onChange={(e) => setNewStatus(e.target.value as Assumption["status"])} title="Status" aria-label="Status">
                {Object.entries(ASSUMPTION_STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </>
        }
      />
      {error && <p className="form-error">{error}</p>}

      {assumptions.length === 0 ? (
        <TeachEmpty title="No assumptions logged yet" body="Add one above to track what you are taking for granted. Give each assumption a check date so it gets re-tested before it quietly becomes a problem." article="assumptions" />
      ) : (
        <div className="tk-work">
          <section className="tk-panel" aria-label="Assumptions">
            <div className="tk-toolbar">
              <input
                className="tk-search"
                type="search"
                placeholder="Search assumptions"
                aria-label="Search assumptions"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="tk-chips" role="group" aria-label="Filter assumptions">
                {([["all", "All"], ["unconfirmed", "Unconfirmed"], ["confirmed", "Confirmed"], ["invalidated", "Invalidated"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={`tk-chip${chip === key ? " on" : ""}`} aria-pressed={chip === key} onClick={() => setChip(key)}>{label}</button>
                ))}
              </div>
              <div className="tk-seg" role="group" aria-label="View">
                {([["list", "List"], ["board", "Board"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={view === key ? "on" : ""} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>
                ))}
              </div>
            </div>

            {view === "board" ? (
              <div className="kanban-board kanban-board-3">
                {(Object.keys(ASSUMPTION_STATUS_LABEL) as Assumption["status"][]).map((status) => (
                  <div
                    key={status}
                    className={dragOverStatus === status ? "kanban-column kanban-column-over" : "kanban-column"}
                    onDragOver={(e) => { e.preventDefault(); setDragOverStatus(status); }}
                    onDragLeave={() => setDragOverStatus(null)}
                    onDrop={(e) => onDropOnColumn(e, status)}
                  >
                    <div className="kanban-column-head">
                      {ASSUMPTION_STATUS_LABEL[status]}
                      <span className="kanban-column-count">{assumptions.filter((a) => a.status === status).length}</span>
                    </div>
                    {assumptions.filter((a) => a.status === status).map((a) => (
                      <div
                        key={a.id}
                        className="kanban-card"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/plain", a.id)}
                        onClick={() => { setSelId(a.id); setEditField(null); }}
                      >
                        <div>{a.statement}</div>
                        <div className="muted">
                          {a.owner_name || "unassigned"}{a.check_by ? ` -- ${fmtDay(a.check_by)}` : ""}
                        </div>
                      </div>
                    ))}
                    {assumptions.filter((a) => a.status === status).length === 0 && (
                      <div className="muted kanban-empty">Drop assumptions here</div>
                    )}
                  </div>
                ))}
              </div>
            ) : visible.length === 0 ? (
              <p className="tk-empty">
                No assumptions match.{" "}
                <button type="button" className="tk-action" onClick={() => { setChip("all"); setQuery(""); }}>Clear the search and filters</button>
              </p>
            ) : (
              <ul className="tk-list">
                {visible.map((a) => {
                  const flag = lateFlag(a.check_by, a.status === "unconfirmed");
                  return (
                    <li
                      key={a.id}
                      className={`tk-row${sel?.id === a.id ? " tk-row-selected" : ""}`}
                    >
                      <button type="button" className="tk-row-title" aria-current={sel?.id === a.id || undefined} onClick={() => { setSelId(a.id); setEditField(null); }}>
                        {a.statement}
                      </button>
                      <span className="tk-row-meta">
                        {a.owner_name || "No owner"}
                        {a.notes ? ` · ${a.notes}` : ""}
                        {flag ? ` · ${flag.text}` : ""}
                      </span>
                      <span className={statusPill(a.status)}>{ASSUMPTION_STATUS_LABEL[a.status]}</span>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="tk-foot">
              <span className="muted">Showing {view === "board" ? assumptions.length : visible.length} of {assumptions.length}</span>
            </div>
          </section>

          <section className="tk-panel tk-detail" aria-label="Assumption detail">
            <p className="tk-eyebrow">Assumption detail</p>
            {!sel ? (
              <p className="tk-empty">Pick an assumption and its details land here — every field can be changed or cleared, nothing is saved by accident.</p>
            ) : (
              <>
                {editField === "statement" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Assumption statement" value={dStatement} onChange={(e) => setDStatement(e.target.value)} autoFocus />
                    <button className="btn btn-primary btn-small" type="button" disabled={!dStatement.trim()} onClick={() => saveField(sel, "statement")}>Save</button>
                    <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                  </div>
                ) : (
                  <h2 className="tk-detail-title">
                    {sel.statement}{" "}
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit statement" title="Edit statement" onClick={() => beginEdit("statement", sel)}><PencilIcon /></button>
                  </h2>
                )}

                {fieldRow(
                  "Status",
                  ASSUMPTION_STATUS_LABEL[sel.status],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change status" title="Change status" onClick={() => setStatusEditing(!statusEditing)}><PencilIcon /></button>,
                  statusEditing && (
                    <select aria-label="Status" className={`status-select status-select-${sel.status}`} value={sel.status} onChange={async (e) => { await setStatus(sel.id, e.target.value as Assumption["status"]); setStatusEditing(false); }}>
                      {Object.entries(ASSUMPTION_STATUS_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ),
                )}

                {fieldRow(
                  "Owner",
                  sel.owner_name ? sel.owner_name : <span className="tk-notset">No owner</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.owner_name ? "Change owner" : "Assign owner"} title={sel.owner_name ? "Change owner" : "Assign owner"} onClick={() => beginEdit("owner", sel)}><PencilIcon /></button>,
                  editField === "owner" && (
                    <span className="tk-field-edit">
                      <input aria-label="Owner" value={dOwner} onChange={(e) => setDOwner(e.target.value)} placeholder="Unassigned" />
                      <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "owner")}>Save</button>
                      <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Check by",
                  sel.check_by ? fmtDay(sel.check_by) : <span className="tk-notset">No check date</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.check_by ? "Change check-by name" : "Set check-by name"} title={sel.check_by ? "Change check-by name" : "Set check-by name"} onClick={() => beginEdit("checkby", sel)}><PencilIcon /></button>,
                  editField === "checkby" && (
                    <span className="tk-field-edit">
                      <DateField ariaLabel="Check by" value={dCheckBy} onChange={setDCheckBy} />
                      <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "checkby")}>Save</button>
                      <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Notes",
                  sel.notes ? sel.notes : <span className="tk-notset">No notes</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.notes ? "Edit notes" : "Add notes"} title={sel.notes ? "Edit notes" : "Add notes"} onClick={() => beginEdit("notes", sel)}><PencilIcon /></button>,
                  editField === "notes" && (
                    <span className="tk-field-edit tk-field-edit-block">
                      <textarea aria-label="Notes" rows={3} value={dNotes} onChange={(e) => setDNotes(e.target.value)} />
                      <span className="tk-field-edit">
                        <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "notes")}>Save</button>
                        <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                      </span>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Logged",
                  fmtMoment(sel.created_at, null, { dayOnly: true }),
                  null,
                  null,
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeAssumption(sel)}>Delete assumption</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {undo && (
        <div className="tk-undo" role="status">
          <span>“{undo.label}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setUndo(null); if (undoTimer.current) window.clearTimeout(undoTimer.current); }}>&times;</button>
        </div>
      )}
    </section>
  );
}
const DEPENDENCY_STATUS_LABEL: Record<Dependency["status"], string> = {
  blocked: "Waiting",
  in_progress: "In progress",
  resolved: "Cleared",
};

const DEPENDENCY_DIRECTION_LABEL: Record<Dependency["direction"], string> = {
  internal: "Internal",
  external: "External",
};

function DependenciesTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [direction, setDirection] = useState<Dependency["direction"]>("internal");
  const [owner, setOwner] = useState("");
  const [neededBy, setNeededBy] = useState("");
  const [newStatus, setNewStatus] = useState<Dependency["status"]>("blocked");
  const [view, setView] = useState<"list" | "board">("list");
  const [dragOverStatus, setDragOverStatus] = useState<Dependency["status"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // v192 (Phase 5): the panel-template state -- search + chips over one
  // list, the selected dependency in the detail panel, per-field
  // editors, and delete with the 10-second Undo.
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | Dependency["status"]>("all");
  const [selId, setSelId] = useState<string | null>(null);
  const [editField, setEditField] = useState<null | "title" | "description" | "owner" | "neededby">(null);
  const [statusEditing, setStatusEditing] = useState(false);
  const [directionEditing, setDirectionEditing] = useState(false);
  const [dTitle, setDTitle] = useState("");
  const [dDesc, setDDesc] = useState("");
  const [dOwner, setDOwner] = useState("");
  const [dNeededBy, setDNeededBy] = useState("");
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);

  async function load() {
    const { dependencies } = await api.listDependencies(projectId);
    setDependencies(dependencies);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  async function addDependency(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    try {
      await api.createDependency(projectId, title.trim(), description || undefined, direction, owner || undefined, neededBy || undefined, newStatus);
      setTitle("");
      setDescription("");
      setDirection("internal");
      setOwner("");
      setNeededBy("");
      setNewStatus("blocked");
      announce("Dependency added.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't log that dependency.");
    }
  }

  async function setStatus(id: string, status: Dependency["status"]) {
    await api.updateDependency(id, { status });
    load();
  }

  async function changeDirection(id: string, next: Dependency["direction"]) {
    await api.updateDependency(id, { direction: next });
    load();
  }

  function onDropOnColumn(e: React.DragEvent, status: Dependency["status"]) {
    e.preventDefault();
    setDragOverStatus(null);
    const dependencyId = e.dataTransfer.getData("text/plain");
    if (dependencyId) setStatus(dependencyId, status);
  }

  // v192: per-field saves from the panel. Description, owner, and
  // needed-by clear with an explicit null (dependencies.mts is
  // set-or-clear for all three as of v192).
  function beginEdit(field: NonNullable<typeof editField>, d: Dependency) {
    if (field === "title") setDTitle(d.title);
    if (field === "description") setDDesc(d.description || "");
    if (field === "owner") setDOwner(d.owner_name || "");
    if (field === "neededby") setDNeededBy(d.needed_by ? d.needed_by.slice(0, 10) : "");
    setEditField(editField === field ? null : field);
  }

  async function saveField(d: Dependency, field: NonNullable<typeof editField>) {
    try {
      if (field === "title") {
        if (!dTitle.trim()) return;
        await api.updateDependency(d.id, { title: dTitle.trim() });
      } else if (field === "description") {
        await api.updateDependency(d.id, { description: dDesc.trim() || null });
      } else if (field === "owner") {
        await api.updateDependency(d.id, { owner_name: dOwner.trim() || null });
      } else if (field === "neededby") {
        await api.updateDependency(d.id, { needed_by: dNeededBy || null });
      }
      setEditField(null);
      announce("Dependency updated.");
      noteProjectChanged(projectId);
      load();
    } catch {
      setError("Could not save that change. Try again.");
    }
  }

  // v192: delete is immediate, with the 10-second Undo (the app-wide
  // standard from Phase 4).
  async function removeDependency(d: Dependency) {
    try {
      await api.deleteDependency(d.id);
    } catch {
      setError("Could not delete that dependency. Try again.");
      return;
    }
    setDependencies((cur) => cur.filter((x) => x.id !== d.id));
    if (selId === d.id) setSelId(null);
    setUndo({ id: d.id, label: d.title });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 10000);
    announce("Deleted.");
  }

  async function undoDelete() {
    if (!undo) return;
    const target = undo;
    setUndo(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    try {
      await api.restoreDependency(target.id);
      announce("Restored.");
      load();
    } catch {
      setError("Could not restore that dependency. It is still in Trash.");
    }
  }

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
      </div>
    );
  }

  const waiting = dependencies.filter((d) => d.status !== "resolved");
  const late = dependencies.filter((d) => d.status !== "resolved" && (daysUntil(d.needed_by) ?? 1) < 0);
  const cleared = dependencies.filter((d) => d.status === "resolved");
  const q = query.trim().toLowerCase();
  const visible = dependencies.filter((d) =>
    (chip === "all" || d.status === chip) &&
    (!q || d.title.toLowerCase().includes(q) || (d.description || "").toLowerCase().includes(q) || (d.owner_name || "").toLowerCase().includes(q))
  );
  const sel = dependencies.find((d) => d.id === selId) ?? visible[0] ?? null;

  const headline = `${dependencies.length} dependenc${dependencies.length === 1 ? "y" : "ies"}${waiting.length > 0 ? `, ${waiting.length} waiting` : ""}`;
  const subParts: string[] = [];
  if (waiting.length > 0) subParts.push(`${waiting.length} still waiting`);
  if (late.length > 0) subParts.push(`${late.length} late`);
  if (cleared.length > 0) subParts.push(`${cleared.length} cleared`);
  if (dependencies.length > 0 && waiting.length === 0) subParts.push("nothing waiting");

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <section className="tk-panel">
      <p className="tk-eyebrow">{projectName} · Plan · Dependencies</p>
      <h1 className="tk-headline">{headline}</h1>
      {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
      <p className="muted" style={{ marginBottom: 16, maxWidth: 640 }}>
        Work that can't start or finish until something else does -- internal (another task) or
        external (a vendor, client, or regulatory step).
      </p>
      <HowItWorks label="How dependencies work" article="dependencies">
        Log what you are waiting on and the date you need it by. A dependency drifting past that date shows up as late in the counts before it stops the work, while there is still time to chase it.
      </HowItWorks>

      {dependencies.length > 0 && (
        <StatCards>
          <StatCard label="Waiting" value={String(dependencies.filter((d) => d.status !== "resolved").length)} />
          <StatCard label="Late" value={String(dependencies.filter((d) => d.status !== "resolved" && (daysUntil(d.needed_by) ?? 1) < 0).length)} tone={dependencies.some((d) => d.status !== "resolved" && (daysUntil(d.needed_by) ?? 1) < 0) ? "bad" : undefined} />
          <StatCard label="Resolved" value={String(dependencies.filter((d) => d.status === "resolved").length)} />
        </StatCards>
      )}

      <QuickAddForm
        storageKey="dependencies"
        hasRows={dependencies.length > 0}
        startExpanded={false}
        onSubmit={addDependency}
        quick={
          <>
            <label htmlFor="f-projecthome-2526" className="sr-only">Dependency</label>
            <input className="quick-add-title" aria-required="true" id="f-projecthome-2526" placeholder="What's this waiting on?" value={title} onChange={(e) => setTitle(e.target.value)} />
            <select aria-label="Direction" value={direction} onChange={(e) => setDirection(e.target.value as Dependency["direction"])}>
              {Object.entries(DEPENDENCY_DIRECTION_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button className="btn btn-primary">Log dependency</button>
          </>
        }
        more={
          <>
            <label htmlFor="f-projecthome-2528">Description (optional)</label>
            <textarea id="f-projecthome-2528" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
            <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
              <input aria-label="Owner (optional)" placeholder="Owner (optional)" value={owner} onChange={(e) => setOwner(e.target.value)} />
              <DateField ariaLabel="Needed by" value={neededBy} onChange={setNeededBy} />
              <select value={newStatus} onChange={(e) => setNewStatus(e.target.value as Dependency["status"])} title="Status" aria-label="Status">
                {Object.entries(DEPENDENCY_STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </>
        }
      />
      {error && <p className="form-error">{error}</p>}

      {dependencies.length === 0 ? (
        <TeachEmpty title="No dependencies logged yet" body="Add one above if this project is waiting on something. Mark what you are waiting on and when you need it by, so a late arrival is visible before it stops the work." article="dependencies" />
      ) : (
        <div className="tk-work">
          <section className="tk-panel" aria-label="Dependencies">
            <div className="tk-toolbar">
              <input
                className="tk-search"
                type="search"
                placeholder="Search dependencies"
                aria-label="Search dependencies"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="tk-chips" role="group" aria-label="Filter dependencies">
                {([["all", "All"], ["blocked", "Waiting"], ["in_progress", "In progress"], ["resolved", "Cleared"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={`tk-chip${chip === key ? " on" : ""}`} aria-pressed={chip === key} onClick={() => setChip(key)}>{label}</button>
                ))}
              </div>
              <div className="tk-seg" role="group" aria-label="View">
                {([["list", "List"], ["board", "Board"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={view === key ? "on" : ""} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>
                ))}
              </div>
            </div>

            {view === "board" ? (
              <div className="kanban-board kanban-board-3">
                {(Object.keys(DEPENDENCY_STATUS_LABEL) as Dependency["status"][]).map((status) => (
                  <div
                    key={status}
                    className={dragOverStatus === status ? "kanban-column kanban-column-over" : "kanban-column"}
                    onDragOver={(e) => { e.preventDefault(); setDragOverStatus(status); }}
                    onDragLeave={() => setDragOverStatus(null)}
                    onDrop={(e) => onDropOnColumn(e, status)}
                  >
                    <div className="kanban-column-head">
                      {DEPENDENCY_STATUS_LABEL[status]}
                      <span className="kanban-column-count">{dependencies.filter((d) => d.status === status).length}</span>
                    </div>
                    {dependencies.filter((d) => d.status === status).map((d) => (
                      <div
                        key={d.id}
                        className="kanban-card"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/plain", d.id)}
                        onClick={() => { setSelId(d.id); setEditField(null); }}
                      >
                        <span className="pill pill-navy" style={{ marginBottom: 6, display: "inline-block" }}>
                          {DEPENDENCY_DIRECTION_LABEL[d.direction]}
                        </span>
                        <div>{d.title}</div>
                        <div className="muted">
                          {d.owner_name || "unassigned"}{d.needed_by ? ` -- ${fmtDay(d.needed_by)}` : ""}
                        </div>
                      </div>
                    ))}
                    {dependencies.filter((d) => d.status === status).length === 0 && (
                      <div className="muted kanban-empty">Drop dependencies here</div>
                    )}
                  </div>
                ))}
              </div>
            ) : visible.length === 0 ? (
              <p className="tk-empty">
                No dependencies match.{" "}
                <button type="button" className="tk-action" onClick={() => { setChip("all"); setQuery(""); }}>Clear the search and filters</button>
              </p>
            ) : (
              <ul className="tk-list">
                {visible.map((d) => {
                  const flag = lateFlag(d.needed_by, d.status !== "resolved");
                  return (
                    <li
                      key={d.id}
                      className={`tk-row${sel?.id === d.id ? " tk-row-selected" : ""}`}
                    >
                      <button type="button" className="tk-row-title" aria-current={sel?.id === d.id || undefined} onClick={() => { setSelId(d.id); setEditField(null); }}>
                        {d.title}
                      </button>
                      <span className="tk-row-meta">
                        {d.owner_name || "No owner"}
                        {d.description ? ` · ${d.description}` : ""}
                        {flag ? ` · ${flag.text}` : ""}
                      </span>
                      <span className="pill pill-navy">{DEPENDENCY_DIRECTION_LABEL[d.direction]}</span>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="tk-foot">
              <span className="muted">Showing {view === "board" ? dependencies.length : visible.length} of {dependencies.length}</span>
            </div>
          </section>

          <section className="tk-panel tk-detail" aria-label="Dependency detail">
            <p className="tk-eyebrow">Dependency detail</p>
            {!sel ? (
              <p className="tk-empty">Pick a dependency and its details land here — every field can be changed or cleared, nothing is saved by accident.</p>
            ) : (
              <>
                {editField === "title" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Dependency title" value={dTitle} onChange={(e) => setDTitle(e.target.value)} autoFocus />
                    <button className="btn btn-primary btn-small" type="button" disabled={!dTitle.trim()} onClick={() => saveField(sel, "title")}>Save</button>
                    <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                  </div>
                ) : (
                  <h2 className="tk-detail-title">
                    {sel.title}{" "}
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit title" title="Edit title" onClick={() => beginEdit("title", sel)}><PencilIcon /></button>
                  </h2>
                )}

                {fieldRow(
                  "Status",
                  DEPENDENCY_STATUS_LABEL[sel.status],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change status" title="Change status" onClick={() => setStatusEditing(!statusEditing)}><PencilIcon /></button>,
                  statusEditing && (
                    <select aria-label="Status" className={`status-select status-select-${sel.status}`} value={sel.status} onChange={async (e) => { await setStatus(sel.id, e.target.value as Dependency["status"]); setStatusEditing(false); }}>
                      {Object.entries(DEPENDENCY_STATUS_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ),
                )}

                {fieldRow(
                  "Direction",
                  DEPENDENCY_DIRECTION_LABEL[sel.direction],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change direction" title="Change direction" onClick={() => setDirectionEditing(!directionEditing)}><PencilIcon /></button>,
                  directionEditing && (
                    <select aria-label="Direction" value={sel.direction} onChange={async (e) => { await changeDirection(sel.id, e.target.value as Dependency["direction"]); setDirectionEditing(false); }}>
                      {Object.entries(DEPENDENCY_DIRECTION_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ),
                )}

                {fieldRow(
                  "Owner",
                  sel.owner_name ? sel.owner_name : <span className="tk-notset">No owner</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.owner_name ? "Change owner" : "Assign owner"} title={sel.owner_name ? "Change owner" : "Assign owner"} onClick={() => beginEdit("owner", sel)}><PencilIcon /></button>,
                  editField === "owner" && (
                    <span className="tk-field-edit">
                      <input aria-label="Owner" value={dOwner} onChange={(e) => setDOwner(e.target.value)} placeholder="Unassigned" />
                      <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "owner")}>Save</button>
                      <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Needed by",
                  sel.needed_by ? fmtDay(sel.needed_by) : <span className="tk-notset">No date set</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.needed_by ? "Change needed-by date" : "Set needed-by date"} title={sel.needed_by ? "Change needed-by date" : "Set needed-by date"} onClick={() => beginEdit("neededby", sel)}><PencilIcon /></button>,
                  editField === "neededby" && (
                    <span className="tk-field-edit">
                      <DateField ariaLabel="Needed by" value={dNeededBy} onChange={setDNeededBy} />
                      <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "neededby")}>Save</button>
                      <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Description",
                  sel.description ? sel.description : <span className="tk-notset">No description</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.description ? "Edit description" : "Add description"} title={sel.description ? "Edit description" : "Add description"} onClick={() => beginEdit("description", sel)}><PencilIcon /></button>,
                  editField === "description" && (
                    <span className="tk-field-edit tk-field-edit-block">
                      <textarea aria-label="Description" rows={3} value={dDesc} onChange={(e) => setDDesc(e.target.value)} />
                      <span className="tk-field-edit">
                        <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "description")}>Save</button>
                        <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                      </span>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Logged",
                  fmtMoment(sel.created_at, null, { dayOnly: true }),
                  null,
                  null,
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeDependency(sel)}>Delete dependency</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {undo && (
        <div className="tk-undo" role="status">
          <span>“{undo.label}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setUndo(null); if (undoTimer.current) window.clearTimeout(undoTimer.current); }}>&times;</button>
        </div>
      )}
    </section>
  );
}
const OBJECTIVE_STATUS_LABEL: Record<Objective["status"], string> = {
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
  achieved: "Achieved",
};

// Same reserved status tokens as everywhere else in the app (see the
// .progress-fill-* rules in index.css) -- an objective's progress bar reads
// the same "on track" green as its own status pill, never an independent
// color scale.
const OBJECTIVE_PROGRESS_FILL: Record<Objective["status"], string> = {
  on_track: "progress-fill-success",
  at_risk: "progress-fill-warning",
  off_track: "progress-fill-danger",
  achieved: "progress-fill-success",
};

const METRIC_TYPE_LABEL: Record<KeyResult["metric_type"], string> = {
  percent: "Percent",
  number: "Number",
  currency: "Currency",
  boolean: "Yes / no",
};

function fmtKeyResultValue(kr: Pick<KeyResult, "metric_type" | "unit">, value: number): string {
  if (kr.metric_type === "boolean") return value >= 1 ? "Yes" : "No";
  if (kr.metric_type === "currency") return fmtMoney(value);
  if (kr.metric_type === "percent") return `${value}%`;
  return kr.unit ? `${value} ${kr.unit}` : `${value}`;
}

function OkrsTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [objectives, setObjectives] = useState<Objective[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [status, setStatus] = useState<Objective["status"]>("on_track");

  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | Objective["status"]>("all");
  const [selId, setSelId] = useState<string | null>(null);

  const [editingField, setEditingField] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editOwnerName, setEditOwnerName] = useState("");
  const [editTargetDate, setEditTargetDate] = useState("");
  const [statusEditing, setStatusEditing] = useState(false);

  const [deleted, setDeleted] = useState<{ kind: "objective" | "key result"; id: string; label: string } | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);

  const [krTitle, setKrTitle] = useState("");
  const [krMetricType, setKrMetricType] = useState<KeyResult["metric_type"]>("percent");
  const [krStart, setKrStart] = useState("0");
  const [krCurrent, setKrCurrent] = useState("0");
  const [krTarget, setKrTarget] = useState("100");
  const [krUnit, setKrUnit] = useState("");
  const [krAchieved, setKrAchieved] = useState(false);
  const [krError, setKrError] = useState("");

  const [editingKrId, setEditingKrId] = useState<string | null>(null);
  const [editKrTitle, setEditKrTitle] = useState("");
  const [editKrStart, setEditKrStart] = useState("0");
  const [editKrCurrent, setEditKrCurrent] = useState("0");
  const [editKrTarget, setEditKrTarget] = useState("0");
  const [editKrUnit, setEditKrUnit] = useState("");

  async function load() {
    const { objectives } = await api.listObjectives(projectId);
    setObjectives(objectives);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
        {fieldError && editor ? <p className="form-error" style={{ marginTop: 6 }}>{fieldError}</p> : null}
      </div>
    );
  }

  async function addObjective(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    try {
      const { objective } = await api.createObjective(projectId, title.trim(), {
        description: description || undefined, ownerName: ownerName || undefined,
        targetDate: targetDate || undefined, status,
      });
      setTitle("");
      setDescription("");
      setOwnerName("");
      setTargetDate("");
      setStatus("on_track");
      announce("Objective added.");
      setSelId(objective.id);
      setChip("all");
      setQuery("");
      await load();
    } catch (err: any) {
      setError(err.message || "Couldn't add that objective.");
    }
  }

  async function saveField(patch: Parameters<typeof api.updateObjective>[1]) {
    if (!sel) return;
    setFieldError("");
    try {
      await api.updateObjective(sel.id, patch);
      setEditingField(null);
      setStatusEditing(false);
      await load();
    } catch (err: any) {
      setFieldError(err.message || "Couldn't save that change.");
    }
  }

  function armUndo(kind: "objective" | "key result", id: string, label: string) {
    window.clearTimeout(undoTimer.current);
    setDeleted({ kind, id, label });
    undoTimer.current = window.setTimeout(() => setDeleted(null), 10000);
  }

  async function removeObjective(o: Objective) {
    await api.deleteObjective(o.id);
    announce("Deleted.");
    if (selId === o.id) setSelId(null);
    armUndo("objective", o.id, o.title);
    await load();
  }

  async function undoDelete() {
    if (!deleted) return;
    const d = deleted;
    setDeleted(null);
    window.clearTimeout(undoTimer.current);
    if (d.kind === "objective") await api.restoreObjective(d.id);
    else await api.restoreKeyResult(d.id);
    announce("Restored.");
    await load();
  }

  async function addKeyResult(objectiveId: string) {
    if (!krTitle.trim()) return;
    setKrError("");
    try {
      if (krMetricType === "boolean") {
        await api.createKeyResult(objectiveId, krTitle.trim(), { metricType: "boolean", currentValue: krAchieved ? 1 : 0 });
      } else {
        await api.createKeyResult(objectiveId, krTitle.trim(), {
          metricType: krMetricType,
          startValue: Number(krStart) || 0,
          currentValue: Number(krCurrent) || 0,
          targetValue: Number(krTarget) || 0,
          unit: krMetricType === "number" ? (krUnit || undefined) : undefined,
        });
      }
      setKrTitle("");
      setKrStart("0");
      setKrCurrent("0");
      setKrTarget("100");
      setKrUnit("");
      setKrAchieved(false);
      await load();
    } catch (err: any) {
      setKrError(err.message || "Couldn't add that key result.");
    }
  }

  function startEditKr(kr: KeyResult) {
    setEditingKrId(kr.id);
    setEditKrTitle(kr.title);
    setEditKrStart(String(kr.start_value));
    setEditKrCurrent(String(kr.current_value));
    setEditKrTarget(String(kr.target_value));
    setEditKrUnit(kr.unit || "");
    setKrError("");
  }

  async function saveEditKr(kr: KeyResult) {
    if (!editKrTitle.trim()) return;
    setKrError("");
    try {
      await api.updateKeyResult(kr.id, {
        title: editKrTitle.trim(),
        start_value: kr.metric_type === "boolean" ? undefined : Number(editKrStart) || 0,
        current_value: kr.metric_type === "boolean" ? (Number(editKrCurrent) >= 1 ? 1 : 0) : Number(editKrCurrent) || 0,
        target_value: kr.metric_type === "boolean" ? undefined : Number(editKrTarget) || 0,
        unit: kr.metric_type === "number" ? (editKrUnit.trim() || null) : undefined,
      } as any);
      setEditingKrId(null);
      await load();
    } catch (err: any) {
      setKrError(err.message || "Couldn't save that key result.");
    }
  }

  async function removeKeyResult(kr: KeyResult) {
    await api.deleteKeyResult(kr.id);
    announce("Deleted.");
    if (editingKrId === kr.id) setEditingKrId(null);
    armUndo("key result", kr.id, kr.title);
    await load();
  }

  const onTrack = objectives.filter((o) => o.status === "on_track");
  const atRisk = objectives.filter((o) => o.status === "at_risk");
  const offTrack = objectives.filter((o) => o.status === "off_track");
  const achieved = objectives.filter((o) => o.status === "achieved");
  const totalKrs = objectives.reduce((t, o) => t + o.key_results.length, 0);
  const needAttention = atRisk.length + offTrack.length;

  const q = query.trim().toLowerCase();
  const visibleObjectives = objectives.filter((o) =>
    (chip === "all" || o.status === chip) &&
    (!q || o.title.toLowerCase().includes(q) || (o.description || "").toLowerCase().includes(q) || (o.owner_name || "").toLowerCase().includes(q))
  );
  const sel = objectives.find((o) => o.id === selId) ?? visibleObjectives[0] ?? null;

  const headline = `${objectives.length} objective${objectives.length === 1 ? "" : "s"}${needAttention > 0 ? `, ${needAttention} need attention` : achieved.length > 0 ? `, ${achieved.length} achieved` : ""}`;
  const subParts: string[] = [];
  if (onTrack.length > 0) subParts.push(`${onTrack.length} on track`);
  if (atRisk.length > 0) subParts.push(`${atRisk.length} at risk`);
  if (offTrack.length > 0) subParts.push(`${offTrack.length} off track`);
  if (achieved.length > 0) subParts.push(`${achieved.length} achieved`);
  if (totalKrs > 0) subParts.push(`${totalKrs} key result${totalKrs === 1 ? "" : "s"}`);
  if (objectives.length > 0 && totalKrs === 0) subParts.push("no key results yet");

  const STATUS_PILL: Record<Objective["status"], string> = {
    on_track: "pill pill-green",
    at_risk: "pill pill-gold",
    off_track: "pill pill-red",
    achieved: "pill pill-navy",
  };

  const CHIPS: { id: "all" | Objective["status"]; label: string }[] = [
    { id: "all", label: "All" },
    { id: "on_track", label: "On track" },
    { id: "at_risk", label: "At risk" },
    { id: "off_track", label: "Off track" },
    { id: "achieved", label: "Achieved" },
  ];

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <div>
      <section className="tk-panel">
        <p className="tk-eyebrow">{projectName} · Plan · Goals (OKRs)</p>
        <h1 className="tk-headline">{headline}</h1>
        {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
        <div style={{ marginBottom: 16 }}>
          <p className="muted" style={{ margin: "0 0 6px", maxWidth: 640 }}>
            The handful of outcomes this project is actually driving toward, each broken into measurable key results.
          </p>
          <HowItWorks label="How OKRs work" article="okrs">
            OKRs sit apart from the day-to-day work in Tasks: objectives say where the project is going,
            key results say whether it is getting there. Charter objectives can become OKRs in one click
            from the Charter, and progress rolls up onto the portfolio Dashboard across every project.
          </HowItWorks>
        </div>

        <QuickAddForm
          storageKey="objectives"
          hasRows={objectives.length > 0}
          startExpanded={false}
          onSubmit={addObjective}
          quick={
            <>
              <label htmlFor="f-projecthome-3353" className="sr-only">Objective</label>
              <input id="f-projecthome-3353" className="quick-add-title" aria-required="true" placeholder="What outcome are you driving toward?" value={title} onChange={(e) => setTitle(e.target.value)} />
              <span className="quick-add-datefield">
                <span className="quick-add-datefield-label" aria-hidden="true">Target date</span>
                <DateField title="Target date" ariaLabel="Target date" value={targetDate} onChange={setTargetDate} />
              </span>
              <button className="btn btn-primary">Add objective</button>
            </>
          }
          more={
            <>
              <label htmlFor="f-projecthome-3355">Description (optional)</label>
              <textarea id="f-projecthome-3355" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
              <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
                <input aria-label="Owner (optional)" placeholder="Owner (optional)" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
                <select value={status} onChange={(e) => setStatus(e.target.value as Objective["status"])} title="Status" aria-label="Status">
                  {Object.entries(OBJECTIVE_STATUS_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
            </>
          }
        />
        {error && <p className="form-error">{error}</p>}
      </section>

      {objectives.length === 0 ? (
        <section className="tk-panel" aria-label="Objectives">
          <p className="tk-empty">No objectives yet. Add one above to start tracking what this project is actually driving toward.</p>
        </section>
      ) : (
        <>
          <StatCards>
            <StatCard label="Objectives" value={String(objectives.length)} />
            <StatCard label="On track" value={String(onTrack.length)} />
            <StatCard label="Achieved" value={String(achieved.length)} />
          </StatCards>

          <div className="tk-work">
            <section className="tk-panel" aria-label="Objectives">
              <div className="tk-toolbar">
                <input
                  className="tk-search"
                  type="search"
                  placeholder="Search objectives"
                  aria-label="Search objectives"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="tk-chips">
                  {CHIPS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={chip === c.id ? "tk-chip on" : "tk-chip"}
                      aria-pressed={chip === c.id}
                      onClick={() => setChip(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              {visibleObjectives.length === 0 ? (
                <p className="tk-empty">
                  Nothing matches that search and filter.{" "}
                  <button type="button" className="tk-action" onClick={() => { setQuery(""); setChip("all"); }}>
                    Clear the search and filters
                  </button>
                </p>
              ) : (
                <ul className="tk-list">
                  {visibleObjectives.map((o) => (
                    <li key={o.id} className={sel && sel.id === o.id ? "tk-row tk-row-selected" : "tk-row"}>
                      <button type="button" className="tk-row-title" onClick={() => { setSelId(o.id); setEditingField(null); setStatusEditing(false); setEditingKrId(null); }}>
                        {o.title}
                      </button>
                      <span className="tk-row-meta">
                        {o.owner_name || "No owner"}
                        {o.target_date && <> · Target {fmtDay(o.target_date)}</>}
                        {` · ${o.key_results.length} key result${o.key_results.length === 1 ? "" : "s"}`}
                        {o.progress !== null && o.progress !== undefined && <> · {o.progress}% average</>}
                      </span>
                      <span className={STATUS_PILL[o.status]}>{OBJECTIVE_STATUS_LABEL[o.status]}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="tk-foot">
                <span>Showing {visibleObjectives.length} of {objectives.length}</span>
              </div>
            </section>

            {sel && (
              <section className="tk-panel tk-detail">
                <p className="tk-eyebrow">Objective detail</p>
                {editingField === "title" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Objective" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    <button type="button" className="btn btn-primary btn-small" onClick={() => { if (editTitle.trim()) saveField({ title: editTitle.trim() }); }}>Save</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    {fieldError && <p className="form-error" style={{ marginTop: 6 }}>{fieldError}</p>}
                  </div>
                ) : (
                  <div className="tk-field-val" style={{ marginBottom: 4 }}>
                    <h2 className="tk-detail-title">{sel.title}</h2>
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit title" title="Edit title" onClick={() => { setEditTitle(sel.title); setFieldError(""); setEditingField("title"); }}><PencilIcon /></button>
                  </div>
                )}

                {fieldRow(
                  "Status",
                  OBJECTIVE_STATUS_LABEL[sel.status],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change status" title="Change status" onClick={() => { setFieldError(""); setStatusEditing(!statusEditing); }}><PencilIcon /></button>,
                  statusEditing ? (
                    <select aria-label="Status" className={`status-select status-select-${sel.status}`} value={sel.status} onChange={(e) => saveField({ status: e.target.value as Objective["status"] })}>
                      {Object.entries(OBJECTIVE_STATUS_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ) : null
                )}

                <div className="tk-field">
                  <div className="tk-field-lab">Progress</div>
                  {sel.progress === null || sel.progress === undefined ? (
                    <span className="tk-notset">No key results yet — add some below</span>
                  ) : (
                    <div style={{ maxWidth: 320 }}>
                      <div className="progress-track">
                        <div className={`progress-fill ${OBJECTIVE_PROGRESS_FILL[sel.status]}`} style={{ width: `${sel.progress}%` }} />
                      </div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                        {sel.progress}% average across {sel.key_results.length} key result{sel.key_results.length === 1 ? "" : "s"}
                      </div>
                    </div>
                  )}
                </div>

                {fieldRow(
                  "Owner",
                  sel.owner_name ? sel.owner_name : <span className="tk-notset">No owner</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.owner_name ? "Edit owner" : "Add owner"} title={sel.owner_name ? "Edit owner" : "Add owner"} onClick={() => { setEditOwnerName(sel.owner_name || ""); setFieldError(""); setEditingField(editingField === "owner" ? null : "owner"); }}><PencilIcon /></button>,
                  editingField === "owner" ? (
                    <span className="tk-field-edit">
                      <input aria-label="Owner" value={editOwnerName} onChange={(e) => setEditOwnerName(e.target.value)} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ owner_name: editOwnerName.trim() || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Target date",
                  sel.target_date ? fmtDay(sel.target_date) : <span className="tk-notset">No target date</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.target_date ? "Edit target date" : "Add target date"} title={sel.target_date ? "Edit target date" : "Add target date"} onClick={() => { setEditTargetDate(sel.target_date ? sel.target_date.slice(0, 10) : ""); setFieldError(""); setEditingField(editingField === "target" ? null : "target"); }}><PencilIcon /></button>,
                  editingField === "target" ? (
                    <span className="tk-field-edit">
                      <DateField title="Target date" ariaLabel="Target date" value={editTargetDate} onChange={setEditTargetDate} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ target_date: editTargetDate || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Description",
                  sel.description ? sel.description : <span className="tk-notset">Not written yet</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.description ? "Edit description" : "Add description"} title={sel.description ? "Edit description" : "Add description"} onClick={() => { setEditDescription(sel.description || ""); setFieldError(""); setEditingField(editingField === "description" ? null : "description"); }}><PencilIcon /></button>,
                  editingField === "description" ? (
                    <span className="tk-field-edit-block">
                      <textarea aria-label="Description" value={editDescription} onChange={(e) => setEditDescription(e.target.value)} rows={3} />
                      <span style={{ display: "flex", gap: 8, marginTop: 6 }}>
                        <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ description: editDescription.trim() || null })}>Save</button>
                        <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                      </span>
                    </span>
                  ) : null
                )}

                <div className="tk-field">
                  <div className="tk-field-lab">Key results</div>
                  {sel.key_results.length === 0 && <p className="muted" style={{ margin: "0 0 10px" }}>No key results yet.</p>}
                  {sel.key_results.map((kr) => (
                    <div key={kr.id} style={{ marginBottom: 12 }}>
                      {editingKrId === kr.id ? (
                        <div className="inline-form" style={{ marginBottom: 0, flexWrap: "wrap" }}>
                          <input aria-label="Key result" value={editKrTitle} onChange={(e) => setEditKrTitle(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
                          {kr.metric_type === "boolean" ? (
                            <select aria-label="Key result current value" value={editKrCurrent} onChange={(e) => setEditKrCurrent(e.target.value)}>
                              <option value="0">Not yet</option>
                              <option value="1">Achieved</option>
                            </select>
                          ) : (
                            <>
                              <input aria-label="Start" type="number" value={editKrStart} onChange={(e) => setEditKrStart(e.target.value)} style={{ width: 80 }} />
                              <input aria-label="Current" type="number" value={editKrCurrent} onChange={(e) => setEditKrCurrent(e.target.value)} style={{ width: 80 }} />
                              <input aria-label="Target" type="number" value={editKrTarget} onChange={(e) => setEditKrTarget(e.target.value)} style={{ width: 80 }} />
                              {kr.metric_type === "number" && (
                                <input aria-label="Unit" placeholder="Unit" value={editKrUnit} onChange={(e) => setEditKrUnit(e.target.value)} style={{ width: 90 }} />
                              )}
                            </>
                          )}
                          <button className="btn btn-primary" type="button" onClick={() => saveEditKr(kr)}>Save</button>
                          <button className="btn btn-ghost" type="button" onClick={() => setEditingKrId(null)}>Cancel</button>
                        </div>
                      ) : (
                        <>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                            <div style={{ flex: 1 }}>{kr.title}</div>
                            <div className="muted" style={{ fontSize: 13, whiteSpace: "nowrap" }}>
                              {kr.metric_type === "boolean"
                                ? fmtKeyResultValue(kr, kr.current_value)
                                : `${fmtKeyResultValue(kr, kr.current_value)} of ${fmtKeyResultValue(kr, kr.target_value)}`}
                            </div>
                            <button className="tk-action pencil-btn" aria-label="Edit key result" title="Edit key result" type="button" onClick={() => startEditKr(kr)}><PencilIcon /></button>
                            <button className="tk-action" type="button" onClick={() => removeKeyResult(kr)}>Delete</button>
                          </div>
                          <div className="progress-track" style={{ marginTop: 6 }}>
                            <div className={`progress-fill ${OBJECTIVE_PROGRESS_FILL[sel.status]}`} style={{ width: `${kr.progress ?? 0}%` }} />
                          </div>
                        </>
                      )}
                    </div>
                  ))}

                  <div className="inline-form" style={{ marginTop: 4, marginBottom: 0, flexWrap: "wrap" }}>
                    <input aria-label="New key result" placeholder="New key result" value={krTitle} onChange={(e) => setKrTitle(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
                    <select aria-label="Key result type" value={krMetricType} onChange={(e) => setKrMetricType(e.target.value as KeyResult["metric_type"])}>
                      {Object.entries(METRIC_TYPE_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                    {krMetricType === "boolean" ? (
                      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
                        <input type="checkbox" checked={krAchieved} onChange={(e) => setKrAchieved(e.target.checked)} />
                        Already achieved
                      </label>
                    ) : (
                      <>
                        <input aria-label="Start" type="number" placeholder="Start" value={krStart} onChange={(e) => setKrStart(e.target.value)} style={{ width: 80 }} />
                        <input aria-label="Current" type="number" placeholder="Current" value={krCurrent} onChange={(e) => setKrCurrent(e.target.value)} style={{ width: 80 }} />
                        <input aria-label="Target" type="number" placeholder="Target" value={krTarget} onChange={(e) => setKrTarget(e.target.value)} style={{ width: 80 }} />
                        {krMetricType === "number" && (
                          <input aria-label="Unit" placeholder="Unit" value={krUnit} onChange={(e) => setKrUnit(e.target.value)} style={{ width: 90 }} />
                        )}
                      </>
                    )}
                    <button className="btn btn-ghost" type="button" onClick={() => addKeyResult(sel.id)}>Add</button>
                  </div>
                  {krError && <p className="form-error" style={{ marginTop: 6 }}>{krError}</p>}
                </div>

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeObjective(sel)}>Delete objective</button>
                  <span>Its key results go with it · restorable</span>
                </div>
              </section>
            )}
          </div>
        </>
      )}

      {deleted && (
        <div className="tk-undo" role="status">
          <span>“{deleted.label}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setDeleted(null); window.clearTimeout(undoTimer.current); }}>×</button>
        </div>
      )}
    </div>
  );
}

const FREQUENCY_LABEL: Record<CommPlanItem["frequency"], string> = {
  daily: "Daily",
  weekly: "Weekly",
  biweekly: "Every 2 weeks",
  monthly: "Monthly",
  milestone: "At milestones",
  as_needed: "As needed",
};

const CHANNEL_LABEL: Record<CommPlanItem["channel"], string> = {
  email: "Email",
  meeting: "Meeting",
  chat: "Chat",
  report: "Report",
  other: "Other",
};

function CommsPlanTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [items, setItems] = useState<CommPlanItem[]>([]);
  const [audience, setAudience] = useState("");
  const [topic, setTopic] = useState("");
  const [frequency, setFrequency] = useState<CommPlanItem["frequency"]>("weekly");
  const [channel, setChannel] = useState<CommPlanItem["channel"]>("email");
  const [owner, setOwner] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | CommPlanItem["frequency"]>("all");
  const [selId, setSelId] = useState<string | null>(null);

  const [editingField, setEditingField] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState("");
  const [editAudience, setEditAudience] = useState("");
  const [editTopic, setEditTopic] = useState("");
  const [editOwner, setEditOwner] = useState("");
  const [editNotes, setEditNotes] = useState("");

  const [deleted, setDeleted] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);

  async function load() {
    const { commPlanItems } = await api.listCommPlan(projectId);
    setItems(commPlanItems);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
        {fieldError && editor ? <p className="form-error" style={{ marginTop: 6 }}>{fieldError}</p> : null}
      </div>
    );
  }

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!audience.trim() || !topic.trim()) return;
    setError("");
    try {
      const { commPlanItem } = await api.createCommPlanItem(projectId, audience.trim(), topic.trim(), frequency, channel, owner || undefined, notes || undefined);
      setAudience("");
      setTopic("");
      setFrequency("weekly");
      setChannel("email");
      setOwner("");
      setNotes("");
      announce("Plan item added.");
      setSelId(commPlanItem.id);
      setChip("all");
      setQuery("");
      await load();
    } catch (err: any) {
      setError(err.message || "Couldn't add that to the plan.");
    }
  }

  async function saveField(patch: Parameters<typeof api.updateCommPlanItem>[1]) {
    if (!sel) return;
    setFieldError("");
    try {
      await api.updateCommPlanItem(sel.id, patch);
      setEditingField(null);
      await load();
    } catch (err: any) {
      setFieldError(err.message || "Couldn't save that change.");
    }
  }

  async function changeFrequency(value: CommPlanItem["frequency"]) {
    if (!sel) return;
    setFieldError("");
    try {
      await api.updateCommPlanItem(sel.id, { frequency: value });
      await load();
    } catch (err: any) {
      setFieldError(err.message || "Couldn't save that change.");
    }
  }

  async function changeChannel(value: CommPlanItem["channel"]) {
    if (!sel) return;
    setFieldError("");
    try {
      await api.updateCommPlanItem(sel.id, { channel: value });
      await load();
    } catch (err: any) {
      setFieldError(err.message || "Couldn't save that change.");
    }
  }

  async function removeItem(item: CommPlanItem) {
    await api.deleteCommPlanItem(item.id);
    announce("Deleted.");
    if (selId === item.id) setSelId(null);
    window.clearTimeout(undoTimer.current);
    setDeleted({ id: item.id, label: `${item.audience}: ${item.topic}` });
    undoTimer.current = window.setTimeout(() => setDeleted(null), 10000);
    await load();
  }

  async function undoDelete() {
    if (!deleted) return;
    const d = deleted;
    setDeleted(null);
    window.clearTimeout(undoTimer.current);
    await api.restoreCommPlanItem(d.id);
    announce("Restored.");
    await load();
  }

  const weeklyOrMore = items.filter((i) => i.frequency === "weekly" || i.frequency === "daily");
  const ownerless = items.filter((i) => !i.owner_name);
  const channelCounts = (Object.keys(CHANNEL_LABEL) as CommPlanItem["channel"][])
    .map((c) => ({ channel: c, n: items.filter((i) => i.channel === c).length }))
    .filter((c) => c.n > 0);

  const q = query.trim().toLowerCase();
  const visibleItems = items.filter((i) =>
    (chip === "all" || i.frequency === chip) &&
    (!q || i.audience.toLowerCase().includes(q) || i.topic.toLowerCase().includes(q) || (i.owner_name || "").toLowerCase().includes(q))
  );
  const sel = items.find((i) => i.id === selId) ?? visibleItems[0] ?? null;

  const headline = `${items.length} audience${items.length === 1 ? "" : "s"}${weeklyOrMore.length > 0 ? `, ${weeklyOrMore.length} weekly or more` : ""}`;
  const subParts: string[] = [];
  for (const c of channelCounts) subParts.push(`${c.n} by ${CHANNEL_LABEL[c.channel].toLowerCase()}`);
  if (ownerless.length > 0) subParts.push(`${ownerless.length} without an owner`);

  const CHIPS: { id: "all" | CommPlanItem["frequency"]; label: string }[] = [
    { id: "all", label: "All" },
    ...(Object.entries(FREQUENCY_LABEL) as [CommPlanItem["frequency"], string][]).map(([id, label]) => ({ id, label })),
  ];

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <div>
      <section className="tk-panel">
        <p className="tk-eyebrow">{projectName} · People · Communication plan</p>
        <h1 className="tk-headline">{headline}</h1>
        {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
        <div style={{ marginBottom: 16 }}>
          <p className="muted" style={{ margin: "0 0 6px", maxWidth: 640 }}>
            Who needs what information, how often, and by what channel -- a reference plan rather than
            a tracked workflow, so entries don't have a status; edit or remove one when the arrangement
            changes.
          </p>
          <HowItWorks label="How the comms plan works" article="comms">
            One row per audience. The plan carries no statuses on purpose: when the arrangement changes, edit the row, and when an audience stops mattering, remove it.
          </HowItWorks>
        </div>

        <QuickAddForm
          storageKey="comms-plan"
          hasRows={items.length > 0}
          startExpanded={false}
          onSubmit={addItem}
          quick={
            <>
              <label htmlFor="f-projecthome-3608" className="sr-only">Audience</label>
              <input id="f-projecthome-3608" className="quick-add-title" aria-required="true" placeholder="Who needs it?" value={audience} onChange={(e) => setAudience(e.target.value)} />
              <label htmlFor="f-projecthome-3610" className="sr-only">What they need</label>
              <input id="f-projecthome-3610" className="quick-add-title" aria-required="true" placeholder="What do they need?" value={topic} onChange={(e) => setTopic(e.target.value)} />
              <select aria-label="Frequency" value={frequency} onChange={(e) => setFrequency(e.target.value as CommPlanItem["frequency"])}>
                {Object.entries(FREQUENCY_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <button className="btn btn-primary">Add to plan</button>
            </>
          }
          more={
            <>
              <div className="inline-form" style={{ marginBottom: 0 }}>
                <select aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value as CommPlanItem["channel"])}>
                  {Object.entries(CHANNEL_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                <input aria-label="Owner (optional)" placeholder="Owner (optional)" value={owner} onChange={(e) => setOwner(e.target.value)} />
              </div>
              <label htmlFor="f-projecthome-3612">Notes (optional)</label>
              <textarea id="f-projecthome-3612" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            </>
          }
        />
        {error && <p className="form-error">{error}</p>}
      </section>

      {items.length === 0 ? (
        <section className="tk-panel" aria-label="Communications plan">
          <TeachEmpty title="No communications plan yet" body="Add a row for who needs to hear what, and how often. A comms plan is a reference, not a workflow: one row per audience, with the channel and the rhythm." article="comms" />
        </section>
      ) : (
        <>
          <StatCards>
            <StatCard label="Audiences" value={String(items.length)} />
            <StatCard label="Weekly or more" value={String(weeklyOrMore.length)} sub="Hear from you weekly or daily" />
          </StatCards>

          <div className="tk-work">
            <section className="tk-panel" aria-label="Communications plan">
              <div className="tk-toolbar">
                <input
                  className="tk-search"
                  type="search"
                  placeholder="Search the plan"
                  aria-label="Search the plan"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="tk-chips">
                  {CHIPS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={chip === c.id ? "tk-chip on" : "tk-chip"}
                      aria-pressed={chip === c.id}
                      onClick={() => setChip(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              {visibleItems.length === 0 ? (
                <p className="tk-empty">
                  Nothing matches that search and filter.{" "}
                  <button type="button" className="tk-action" onClick={() => { setQuery(""); setChip("all"); }}>
                    Clear the search and filters
                  </button>
                </p>
              ) : (
                <ul className="tk-list">
                  {visibleItems.map((item) => (
                    <li key={item.id} className={sel && sel.id === item.id ? "tk-row tk-row-selected" : "tk-row"}>
                      <button type="button" className="tk-row-title" onClick={() => { setSelId(item.id); setEditingField(null); }}>
                        {item.audience}
                      </button>
                      <span className="tk-row-meta">
                        {[item.topic, CHANNEL_LABEL[item.channel], item.owner_name || "No owner", item.notes].filter(Boolean).join(" · ")}
                      </span>
                      <span className="pill pill-navy">{FREQUENCY_LABEL[item.frequency]}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="tk-foot">
                <span>Showing {visibleItems.length} of {items.length}</span>
              </div>
            </section>

            {sel && (
              <section className="tk-panel tk-detail">
                <p className="tk-eyebrow">Plan detail</p>
                {editingField === "title" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Audience" value={editAudience} onChange={(e) => setEditAudience(e.target.value)} />
                    <button type="button" className="btn btn-primary btn-small" onClick={() => { if (editAudience.trim()) saveField({ audience: editAudience.trim() }); }}>Save</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    {fieldError && <p className="form-error" style={{ marginTop: 6 }}>{fieldError}</p>}
                  </div>
                ) : (
                  <div className="tk-field-val" style={{ marginBottom: 4 }}>
                    <h2 className="tk-detail-title">{sel.audience}</h2>
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit audience" title="Edit audience" onClick={() => { setEditAudience(sel.audience); setFieldError(""); setEditingField("title"); }}><PencilIcon /></button>
                  </div>
                )}

                {fieldRow(
                  "What they need",
                  sel.topic,
                  <button type="button" className="tk-action pencil-btn" aria-label="Edit what they need" title="Edit what they need" onClick={() => { setEditTopic(sel.topic); setFieldError(""); setEditingField(editingField === "topic" ? null : "topic"); }}><PencilIcon /></button>,
                  editingField === "topic" ? (
                    <span className="tk-field-edit">
                      <input aria-label="Topic" value={editTopic} onChange={(e) => setEditTopic(e.target.value)} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => { if (editTopic.trim()) saveField({ topic: editTopic.trim() }); }}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                <div className="tk-field">
                  <span className="tk-field-lab">Frequency</span>
                  <div className="tk-field-val">
                    <select aria-label="Frequency" value={sel.frequency} onChange={(e) => changeFrequency(e.target.value as CommPlanItem["frequency"])}>
                      {Object.entries(FREQUENCY_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="tk-field">
                  <span className="tk-field-lab">Channel</span>
                  <div className="tk-field-val">
                    <select aria-label="Channel" value={sel.channel} onChange={(e) => changeChannel(e.target.value as CommPlanItem["channel"])}>
                      {Object.entries(CHANNEL_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {fieldRow(
                  "Owner",
                  sel.owner_name ? sel.owner_name : <span className="tk-notset">No owner</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.owner_name ? "Edit owner" : "Add owner"} title={sel.owner_name ? "Edit owner" : "Add owner"} onClick={() => { setEditOwner(sel.owner_name || ""); setFieldError(""); setEditingField(editingField === "owner" ? null : "owner"); }}><PencilIcon /></button>,
                  editingField === "owner" ? (
                    <span className="tk-field-edit">
                      <input aria-label="Owner" value={editOwner} onChange={(e) => setEditOwner(e.target.value)} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ owner_name: editOwner.trim() || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Notes",
                  sel.notes ? sel.notes : <span className="tk-notset">No notes</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.notes ? "Edit notes" : "Add notes"} title={sel.notes ? "Edit notes" : "Add notes"} onClick={() => { setEditNotes(sel.notes || ""); setFieldError(""); setEditingField(editingField === "notes" ? null : "notes"); }}><PencilIcon /></button>,
                  editingField === "notes" ? (
                    <span className="tk-field-edit-block">
                      <textarea aria-label="Notes" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} rows={3} />
                      <span style={{ display: "flex", gap: 8, marginTop: 6 }}>
                        <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ notes: editNotes.trim() || null })}>Save</button>
                        <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                      </span>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Logged",
                  fmtMoment(sel.created_at, null, { dayOnly: true }),
                  null,
                  null
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeItem(sel)}>Remove from plan</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </section>
            )}
          </div>

          {deleted && (
            <div className="tk-undo" role="status">
              <span>“{deleted.label}” is in Trash.</span>
              <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
              <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setDeleted(null); window.clearTimeout(undoTimer.current); }}>×</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
const PROCUREMENT_CATEGORY_LABEL: Record<ProcurementItem["category"], string> = {
  vendor: "Vendor",
  contract: "Contract",
  purchase_order: "Purchase order",
};

const PROCUREMENT_STATUS_LABEL: Record<ProcurementItem["status"], string> = {
  requested: "Requested",
  in_progress: "Sourcing",
  active: "Active",
  completed: "Completed",
  cancelled: "Cancelled",
};

function ProcurementTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [items, setItems] = useState<ProcurementItem[]>([]);
  const [vendorName, setVendorName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<ProcurementItem["category"]>("vendor");
  const [owner, setOwner] = useState("");
  const [vendorCategory, setVendorCategory] = useState("");
  const [vendorSubcategory, setVendorSubcategory] = useState("");
  const [role, setRole] = useState("");
  const [newStatus, setNewStatus] = useState<ProcurementItem["status"]>("requested");
  const [cost, setCost] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [view, setView] = useState<"list" | "board">("list");
  const [dragOverStatus, setDragOverStatus] = useState<ProcurementItem["status"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | ProcurementItem["status"]>("all");
  const [selId, setSelId] = useState<string | null>(null);

  const [editingField, setEditingField] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState("");
  const [editVendorName, setEditVendorName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editOwner, setEditOwner] = useState("");
  const [editVendorCategory, setEditVendorCategory] = useState("");
  const [editVendorSubcategory, setEditVendorSubcategory] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editCost, setEditCost] = useState("");
  const [editStartDate, setEditStartDate] = useState("");
  const [editEndDate, setEditEndDate] = useState("");
  const [statusEditing, setStatusEditing] = useState(false);
  const [categoryEditing, setCategoryEditing] = useState(false);

  const [deleted, setDeleted] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);

  async function load() {
    const { procurementItems } = await api.listProcurement(projectId);
    setItems(procurementItems);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
        {fieldError && editor ? <p className="form-error" style={{ marginTop: 6 }}>{fieldError}</p> : null}
      </div>
    );
  }

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!vendorName.trim()) return;
    setError("");
    try {
      const { procurementItem } = await api.createProcurement(
        projectId, vendorName.trim(), description || undefined, category, owner || undefined,
        newStatus, cost.trim() ? Number(cost) : null, startDate || undefined, endDate || undefined,
        vendorCategory || undefined, vendorSubcategory || undefined, role || undefined,
      );
      setVendorName("");
      setDescription("");
      setCategory("vendor");
      setOwner("");
      setVendorCategory("");
      setVendorSubcategory("");
      setRole("");
      setNewStatus("requested");
      setCost("");
      setStartDate("");
      setEndDate("");
      announce("Vendor added.");
      setSelId(procurementItem.id);
      setChip("all");
      setQuery("");
      await load();
    } catch (err: any) {
      setError(err.message || "Couldn't log that vendor.");
    }
  }

  async function saveField(patch: Parameters<typeof api.updateProcurement>[1]) {
    if (!sel) return;
    setFieldError("");
    try {
      await api.updateProcurement(sel.id, patch);
      setEditingField(null);
      setStatusEditing(false);
      setCategoryEditing(false);
      await load();
    } catch (err: any) {
      setFieldError(err.message || "Couldn't save that change.");
    }
  }

  async function changeStatus(id: string, status: ProcurementItem["status"]) {
    await api.updateProcurement(id, { status });
    load();
  }

  function onDropOnColumn(e: React.DragEvent, status: ProcurementItem["status"]) {
    e.preventDefault();
    setDragOverStatus(null);
    const itemId = e.dataTransfer.getData("text/plain");
    if (itemId) changeStatus(itemId, status);
  }

  async function removeItem(p: ProcurementItem) {
    await api.deleteProcurement(p.id);
    announce("Deleted.");
    if (selId === p.id) setSelId(null);
    window.clearTimeout(undoTimer.current);
    setDeleted({ id: p.id, label: p.vendor_name });
    undoTimer.current = window.setTimeout(() => setDeleted(null), 10000);
    await load();
  }

  async function undoDelete() {
    if (!deleted) return;
    const d = deleted;
    setDeleted(null);
    window.clearTimeout(undoTimer.current);
    await api.restoreProcurement(d.id);
    announce("Restored.");
    await load();
  }

  const openItems = items.filter((p) => p.status === "active" || p.status === "in_progress" || p.status === "requested");
  const activeItems = items.filter((p) => p.status === "active");
  const finishedItems = items.filter((p) => p.status === "completed" || p.status === "cancelled");
  const requestedItems = items.filter((p) => p.status === "requested");
  const sourcingItems = items.filter((p) => p.status === "in_progress");
  const costedItems = items.filter((p) => p.status !== "cancelled" && p.cost !== null);
  const totalCost = costedItems.reduce((t, p) => t + Number(p.cost || 0), 0);

  const q = query.trim().toLowerCase();
  const visibleItems = items.filter((p) =>
    (chip === "all" || p.status === chip) &&
    (!q || p.vendor_name.toLowerCase().includes(q) || (p.description || "").toLowerCase().includes(q) || (p.owner_name || "").toLowerCase().includes(q))
  );
  const sel = items.find((p) => p.id === selId) ?? visibleItems[0] ?? null;

  const headline = `${items.length} vendor${items.length === 1 ? "" : "s"}${openItems.length > 0 ? `, ${openItems.length} open` : items.length > 0 ? ", all finished" : ""}`;
  const subParts: string[] = [];
  if (requestedItems.length > 0) subParts.push(`${requestedItems.length} requested`);
  if (sourcingItems.length > 0) subParts.push(`${sourcingItems.length} sourcing`);
  if (activeItems.length > 0) subParts.push(`${activeItems.length} active`);
  if (finishedItems.length > 0) subParts.push(`${finishedItems.length} finished`);
  if (costedItems.length > 0) subParts.push(`${fmtMoney(totalCost)} in vendor costs`);

  const STATUS_PILL: Record<ProcurementItem["status"], string> = {
    requested: "pill pill-gold",
    in_progress: "pill pill-navy",
    active: "pill pill-green",
    completed: "pill pill-neutral",
    cancelled: "pill pill-red",
  };

  const CHIPS: { id: "all" | ProcurementItem["status"]; label: string }[] = [
    { id: "all", label: "All" },
    { id: "requested", label: "Requested" },
    { id: "in_progress", label: "Sourcing" },
    { id: "active", label: "Active" },
    { id: "completed", label: "Completed" },
    { id: "cancelled", label: "Cancelled" },
  ];

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <div>
      <section className="tk-panel">
        <p className="tk-eyebrow">{projectName} · People · Vendors</p>
        <h1 className="tk-headline">{headline}</h1>
        {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
        <div style={{ marginBottom: 16 }}>
          <p className="muted" style={{ margin: "0 0 6px", maxWidth: 640 }}>
            Who you're buying from or contracting with, what it costs, and where it stands -- tracked
            the same way as the rest of RAID, since "do we have an agreement with this vendor" is a
            different question from "is this task done."
          </p>
          <HowItWorks label="How vendors work" article="vendors">
            Log a vendor when sourcing starts, not when the contract signs. The requested and in-progress states are where the delays live, and a register that only shows signed contracts hides exactly that part.
          </HowItWorks>
        </div>

        <QuickAddForm
          storageKey="vendors"
          hasRows={items.length > 0}
          startExpanded={false}
          onSubmit={addItem}
          quick={
            <>
              <label htmlFor="f-projecthome-3832" className="sr-only">Vendor or contract</label>
              <input id="f-projecthome-3832" className="quick-add-title" aria-required="true" placeholder="Who are you buying from, or what's the agreement?" value={vendorName} onChange={(e) => setVendorName(e.target.value)} />
              <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value as ProcurementItem["category"])}>
                {Object.entries(PROCUREMENT_CATEGORY_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <input className="quick-add-num" aria-label="Cost (optional)" type="number" step="0.01" placeholder="Cost (optional)" value={cost} onChange={(e) => setCost(e.target.value)} />
              <button className="btn btn-primary">Log vendor</button>
            </>
          }
          more={
            <>
              <label htmlFor="f-projecthome-3834">Description (optional)</label>
              <textarea id="f-projecthome-3834" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
              <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
                <input aria-label="Owner (optional)" placeholder="Owner (optional)" value={owner} onChange={(e) => setOwner(e.target.value)} />
                <select value={newStatus} onChange={(e) => setNewStatus(e.target.value as ProcurementItem["status"])} title="Status" aria-label="Status">
                  {Object.entries(PROCUREMENT_STATUS_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
                <input aria-label="Role (optional), e.g. Vendor for, Subcontractor to" placeholder="Role (optional), e.g. Vendor for, Subcontractor to" value={role} onChange={(e) => setRole(e.target.value)} />
                <input aria-label="Category (optional), e.g. Software, Catering" placeholder="Category (optional), e.g. Software, Catering" value={vendorCategory} onChange={(e) => setVendorCategory(e.target.value)} />
                <input aria-label="Sub-category (optional)" placeholder="Sub-category (optional)" value={vendorSubcategory} onChange={(e) => setVendorSubcategory(e.target.value)} />
              </div>
              <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
                <span className="datefield">
                  <span className="datefield-label" aria-hidden="true">Start</span>
                  <DateField title="Start date (optional)" ariaLabel="Start date (optional)" value={startDate} onChange={setStartDate} />
                </span>
                <span className="datefield">
                  <span className="datefield-label" aria-hidden="true">End</span>
                  <DateField title="End date (optional)" ariaLabel="End date (optional)" value={endDate} onChange={setEndDate} />
                </span>
              </div>
            </>
          }
        />
        {error && <p className="form-error">{error}</p>}
      </section>

      {items.length === 0 ? (
        <section className="tk-panel" aria-label="Vendors">
          <TeachEmpty title="No vendors or contracts logged yet" body="Add one above when you are sourcing or have an agreement in place. Vendors are tracked separately from tasks because having an agreement and finishing the work are different questions." article="vendors" />
        </section>
      ) : (
        <>
          <StatCards>
            <StatCard label="Open" value={String(openItems.length)} />
            <StatCard label="Active" value={String(activeItems.length)} />
            <StatCard label="Finished" value={String(finishedItems.length)} />
          </StatCards>

          <div className="tk-work">
            <section className="tk-panel" aria-label="Vendors">
              <div className="tk-toolbar">
                <input
                  className="tk-search"
                  type="search"
                  placeholder="Search vendors"
                  aria-label="Search vendors"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="tk-chips">
                  {CHIPS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={chip === c.id ? "tk-chip on" : "tk-chip"}
                      aria-pressed={chip === c.id}
                      onClick={() => setChip(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <div className="tk-seg" role="group" aria-label="View">
                  <button type="button" className={view === "list" ? "on" : ""} onClick={() => setView("list")}>List</button>
                  <button type="button" className={view === "board" ? "on" : ""} onClick={() => setView("board")}>Board</button>
                </div>
              </div>

              {view === "board" ? (
                <div className="kanban-board">
                  {(Object.keys(PROCUREMENT_STATUS_LABEL) as ProcurementItem["status"][]).map((status) => (
                    <div
                      key={status}
                      className={dragOverStatus === status ? "kanban-column kanban-column-over" : "kanban-column"}
                      onDragOver={(e) => { e.preventDefault(); setDragOverStatus(status); }}
                      onDragLeave={() => setDragOverStatus(null)}
                      onDrop={(e) => onDropOnColumn(e, status)}
                    >
                      <div className="kanban-column-head">
                        {PROCUREMENT_STATUS_LABEL[status]}
                        <span className="kanban-column-count">{visibleItems.filter((p) => p.status === status).length}</span>
                      </div>
                      {visibleItems.filter((p) => p.status === status).map((p) => (
                        <div
                          key={p.id}
                          className="kanban-card"
                          draggable
                          onDragStart={(e) => e.dataTransfer.setData("text/plain", p.id)}
                          onClick={() => { setSelId(p.id); setEditingField(null); setStatusEditing(false); setCategoryEditing(false); }}
                        >
                          <span className="pill pill-navy" style={{ marginBottom: 6, display: "inline-block" }}>
                            {PROCUREMENT_CATEGORY_LABEL[p.category]}
                          </span>
                          <div>{p.vendor_name}</div>
                          <div className="muted">{p.owner_name || "unassigned"}{p.cost !== null ? ` -- ${fmtMoney(p.cost)}` : ""}</div>
                          {p.role && <div className="muted">{p.role}</div>}
                        </div>
                      ))}
                      {visibleItems.filter((p) => p.status === status).length === 0 && (
                        <div className="muted kanban-empty">Drop vendors here</div>
                      )}
                    </div>
                  ))}
                </div>
              ) : visibleItems.length === 0 ? (
                <p className="tk-empty">
                  Nothing matches that search and filter.{" "}
                  <button type="button" className="tk-action" onClick={() => { setQuery(""); setChip("all"); }}>
                    Clear the search and filters
                  </button>
                </p>
              ) : (
                <ul className="tk-list">
                  {visibleItems.map((p) => {
                    const flag = expiryFlag(p.end_date, p.status === "active" || p.status === "in_progress");
                    return (
                      <li key={p.id} className={sel && sel.id === p.id ? "tk-row tk-row-selected" : "tk-row"}>
                        <button type="button" className="tk-row-title" onClick={() => { setSelId(p.id); setEditingField(null); setStatusEditing(false); setCategoryEditing(false); }}>
                          {p.vendor_name}
                        </button>
                        <span className="tk-row-meta">
                          {[
                            PROCUREMENT_CATEGORY_LABEL[p.category],
                            p.owner_name || "No owner",
                            p.role,
                            [p.vendor_category, p.vendor_subcategory].filter(Boolean).join(" \u203a ") || null,
                            p.cost !== null ? fmtMoney(p.cost) : null,
                            p.start_date ? `From ${fmtDay(p.start_date)}` : null,
                            p.end_date ? `Ends ${fmtDay(p.end_date)}` : null,
                            flag ? flag.text : null,
                            p.description,
                          ].filter(Boolean).join(" \u00b7 ")}
                        </span>
                        <span className={STATUS_PILL[p.status]}>{PROCUREMENT_STATUS_LABEL[p.status]}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="tk-foot">
                <span>Showing {visibleItems.length} of {items.length}</span>
              </div>
            </section>

            {sel && (
              <section className="tk-panel tk-detail">
                <p className="tk-eyebrow">Vendor detail</p>
                {editingField === "title" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Vendor name" value={editVendorName} onChange={(e) => setEditVendorName(e.target.value)} />
                    <button type="button" className="btn btn-primary btn-small" onClick={() => { if (editVendorName.trim()) saveField({ vendor_name: editVendorName.trim() }); }}>Save</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    {fieldError && <p className="form-error" style={{ marginTop: 6 }}>{fieldError}</p>}
                  </div>
                ) : (
                  <div className="tk-field-val" style={{ marginBottom: 4 }}>
                    <h2 className="tk-detail-title">{sel.vendor_name}</h2>
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit vendor name" title="Edit vendor name" onClick={() => { setEditVendorName(sel.vendor_name); setFieldError(""); setEditingField("title"); }}><PencilIcon /></button>
                  </div>
                )}

                {fieldRow(
                  "Status",
                  PROCUREMENT_STATUS_LABEL[sel.status],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change status" title="Change status" onClick={() => { setFieldError(""); setStatusEditing(!statusEditing); }}><PencilIcon /></button>,
                  statusEditing ? (
                    <select aria-label="Status" className={`status-select status-select-${sel.status}`} value={sel.status} onChange={(e) => saveField({ status: e.target.value as ProcurementItem["status"] })}>
                      {Object.entries(PROCUREMENT_STATUS_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ) : null
                )}

                {fieldRow(
                  "Type",
                  PROCUREMENT_CATEGORY_LABEL[sel.category],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change type" title="Change type" onClick={() => { setFieldError(""); setCategoryEditing(!categoryEditing); }}><PencilIcon /></button>,
                  categoryEditing ? (
                    <select aria-label="Type" value={sel.category} onChange={(e) => saveField({ category: e.target.value as ProcurementItem["category"] })}>
                      {Object.entries(PROCUREMENT_CATEGORY_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ) : null
                )}

                {fieldRow(
                  "Owner",
                  sel.owner_name ? sel.owner_name : <span className="tk-notset">No owner</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.owner_name ? "Edit owner" : "Add owner"} title={sel.owner_name ? "Edit owner" : "Add owner"} onClick={() => { setEditOwner(sel.owner_name || ""); setFieldError(""); setEditingField(editingField === "owner" ? null : "owner"); }}><PencilIcon /></button>,
                  editingField === "owner" ? (
                    <span className="tk-field-edit">
                      <input aria-label="Owner" value={editOwner} onChange={(e) => setEditOwner(e.target.value)} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ owner_name: editOwner.trim() || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Role",
                  sel.role ? sel.role : <span className="tk-notset">No role noted</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.role ? "Edit role" : "Add role"} title={sel.role ? "Edit role" : "Add role"} onClick={() => { setEditRole(sel.role || ""); setFieldError(""); setEditingField(editingField === "role" ? null : "role"); }}><PencilIcon /></button>,
                  editingField === "role" ? (
                    <span className="tk-field-edit">
                      <input aria-label="Role" value={editRole} onChange={(e) => setEditRole(e.target.value)} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ role: editRole.trim() || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Vendor category",
                  sel.vendor_category ? sel.vendor_category : <span className="tk-notset">No category</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.vendor_category ? "Edit vendor category" : "Add vendor category"} title={sel.vendor_category ? "Edit vendor category" : "Add vendor category"} onClick={() => { setEditVendorCategory(sel.vendor_category || ""); setFieldError(""); setEditingField(editingField === "vendorCategory" ? null : "vendorCategory"); }}><PencilIcon /></button>,
                  editingField === "vendorCategory" ? (
                    <span className="tk-field-edit">
                      <input aria-label="Vendor category" value={editVendorCategory} onChange={(e) => setEditVendorCategory(e.target.value)} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ vendor_category: editVendorCategory.trim() || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Sub-category",
                  sel.vendor_subcategory ? sel.vendor_subcategory : <span className="tk-notset">No sub-category</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.vendor_subcategory ? "Edit sub-category" : "Add sub-category"} title={sel.vendor_subcategory ? "Edit sub-category" : "Add sub-category"} onClick={() => { setEditVendorSubcategory(sel.vendor_subcategory || ""); setFieldError(""); setEditingField(editingField === "vendorSubcategory" ? null : "vendorSubcategory"); }}><PencilIcon /></button>,
                  editingField === "vendorSubcategory" ? (
                    <span className="tk-field-edit">
                      <input aria-label="Sub-category" value={editVendorSubcategory} onChange={(e) => setEditVendorSubcategory(e.target.value)} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ vendor_subcategory: editVendorSubcategory.trim() || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Cost",
                  sel.cost !== null ? fmtMoney(Number(sel.cost)) : <span className="tk-notset">No cost logged</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.cost !== null ? "Edit cost" : "Add cost"} title={sel.cost !== null ? "Edit cost" : "Add cost"} onClick={() => { setEditCost(sel.cost === null ? "" : String(sel.cost)); setFieldError(""); setEditingField(editingField === "cost" ? null : "cost"); }}><PencilIcon /></button>,
                  editingField === "cost" ? (
                    <span className="tk-field-edit">
                      <input aria-label="Cost" type="number" step="0.01" value={editCost} onChange={(e) => setEditCost(e.target.value)} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ cost: editCost.trim() ? Number(editCost) : null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Start date",
                  sel.start_date ? fmtDay(sel.start_date) : <span className="tk-notset">No start date</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.start_date ? "Edit start date" : "Add start date"} title={sel.start_date ? "Edit start date" : "Add start date"} onClick={() => { setEditStartDate(sel.start_date ? sel.start_date.slice(0, 10) : ""); setFieldError(""); setEditingField(editingField === "start" ? null : "start"); }}><PencilIcon /></button>,
                  editingField === "start" ? (
                    <span className="tk-field-edit">
                      <DateField title="Start date" ariaLabel="Start date" value={editStartDate} onChange={setEditStartDate} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ start_date: editStartDate || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "End date",
                  sel.end_date ? fmtDay(sel.end_date) : <span className="tk-notset">No end date</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.end_date ? "Edit end date" : "Add end date"} title={sel.end_date ? "Edit end date" : "Add end date"} onClick={() => { setEditEndDate(sel.end_date ? sel.end_date.slice(0, 10) : ""); setFieldError(""); setEditingField(editingField === "end" ? null : "end"); }}><PencilIcon /></button>,
                  editingField === "end" ? (
                    <span className="tk-field-edit">
                      <DateField title="End date" ariaLabel="End date" value={editEndDate} onChange={setEditEndDate} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ end_date: editEndDate || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Description",
                  sel.description ? sel.description : <span className="tk-notset">Not written yet</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.description ? "Edit description" : "Add description"} title={sel.description ? "Edit description" : "Add description"} onClick={() => { setEditDescription(sel.description || ""); setFieldError(""); setEditingField(editingField === "description" ? null : "description"); }}><PencilIcon /></button>,
                  editingField === "description" ? (
                    <span className="tk-field-edit-block">
                      <textarea aria-label="Description" value={editDescription} onChange={(e) => setEditDescription(e.target.value)} rows={3} />
                      <span style={{ display: "flex", gap: 8, marginTop: 6 }}>
                        <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ description: editDescription.trim() || null })}>Save</button>
                        <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                      </span>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Logged",
                  fmtMoment(sel.created_at, null, { dayOnly: true }),
                  null,
                  null
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeItem(sel)}>Delete vendor</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </section>
            )}
          </div>

          {deleted && (
            <div className="tk-undo" role="status">
              <span>“{deleted.label}” is in Trash.</span>
              <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
              <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setDeleted(null); window.clearTimeout(undoTimer.current); }}>×</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
function BudgetTab({ projectId, onOpenTab }: { projectId: string; onOpenTab: (tab: string) => void }) {
  const confirmDialog = useConfirm();
  const costDescRef = useRef<HTMLInputElement>(null);
  const [baseline, setBaseline] = useState<BaselineData | null>(null);
  const [data, setData] = useState<BudgetData | null>(null);
  const [bacInput, setBacInput] = useState("");
  const [reserveInput, setReserveInput] = useState("");
  const [editingBac, setEditingBac] = useState(false);
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [incurredDate, setIncurredDate] = useState("");
  const [editingCostId, setEditingCostId] = useState<string | null>(null);
  const [editDesc, setEditDesc] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editIncurredDate, setEditIncurredDate] = useState("");

  async function load() {
    const d = await api.getBudget(projectId);
    setData(d);
    setBacInput(d.budgetAtCompletion !== null ? String(d.budgetAtCompletion) : "");
    setReserveInput(d.contingencyReserve !== null ? String(d.contingencyReserve) : "");
  }

  useEffect(() => {
    load();
    api.getBaseline(projectId).then(setBaseline).catch(() => {});
  }, [projectId]);

  async function saveBac(e: React.FormEvent) {
    e.preventDefault();
    const bacValue = bacInput.trim() === "" ? null : Number(bacInput);
    if (bacValue !== null && (Number.isNaN(bacValue) || bacValue < 0)) return;
    const reserveValue = reserveInput.trim() === "" ? null : Number(reserveInput);
    if (reserveValue !== null && (Number.isNaN(reserveValue) || reserveValue < 0)) return;
    // Once the baseline is locked, a budget change is a baseline change. Ask
    // whether a change request should come first, but never block the edit.
    const changed = bacValue !== (data?.budgetAtCompletion ?? null) || reserveValue !== (data?.contingencyReserve ?? null);
    if (baseline?.baseline && changed) {
      const proceed = await confirmDialog("The baseline is locked, so this budget change is a change to the plan. Consider logging a change request first. Save the change anyway?");
      if (!proceed) return;
    }
    await api.setBudget(projectId, bacValue, reserveValue);
    setEditingBac(false);
    load();
    api.getBaseline(projectId).then(setBaseline).catch(() => {});
  }

  async function addCost(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(amount);
    if (!desc.trim() || Number.isNaN(value) || value <= 0) return;
    // R4: no date picked means "today" in the MEMBER's zone, sent
    // explicitly — the server's fallback day is UTC, which for an
    // evening entry is already tomorrow (the costs DEFAULT CURRENT_DATE
    // class). An explicit pick goes as picked.
    await api.addCostEntry(projectId, desc.trim(), value, incurredDate || localDateKey(new Date()));
    setDesc("");
    setAmount("");
    setIncurredDate("");
    announce("Cost added.");
    load();
  }

  function startCostEdit(c: CostEntry) {
    setEditingCostId(c.id);
    setEditDesc(c.description);
    setEditAmount(String(Number(c.amount)));
    setEditIncurredDate(String(c.incurred_date).slice(0, 10));
  }

  async function saveCostEdit(id: string) {
    const value = Number(editAmount);
    if (!editDesc.trim() || Number.isNaN(value) || value <= 0) return;
    await api.updateCostEntry(id, {
      description: editDesc.trim(),
      amount: value,
      incurredDate: editIncurredDate || undefined,
    });
    setEditingCostId(null);
    announce("Cost updated.");
    load();
  }

  async function removeCost(id: string, label: string) {
    if (!(await confirmDialog(`Delete cost "${label}"? You can restore it from Trash.`))) return;
    await api.deleteCostEntry(id);
    announce("Deleted.");
    load();
  }

  if (!data) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  const { metrics, taskStats, costEntries, budgetAtCompletion, contingencyReserve } = data;
  const favorable = (n: number | null, goodIsPositive = true) =>
    n === null ? "" : (goodIsPositive ? n >= 0 : n >= 1) ? "evm-good" : "evm-bad";
  // v156: with nothing planned due and nothing earned yet (PV and EV both
  // zero), a $0 variance is arithmetic, not performance -- the CV/SV cards
  // must not call it "Under budget" / "Ahead of schedule" or paint it
  // green. Real variances (either figure nonzero) keep their labels.
  const noEvmSignal = metrics.pv !== null && metrics.ev !== null && metrics.pv === 0 && metrics.ev === 0;
  // Sparse-project rule (v153): the EVM grid is scaffolding until there is
  // something to measure -- a budget figure or at least one task. The
  // "add tasks" hint above stays as the guide in the empty case.
  const hasEvmData = budgetAtCompletion !== null || taskStats.totalTasks > 0;
  // v158: a budget and a task list alone are not EVM data. Until a cost is
  // logged or a task is completed, every index computes to $0 or "--" (and
  // TCPI to a meaningless 1.00), so the grid stays hidden behind one
  // sentence saying what unlocks it.
  const hasEvmActivity = costEntries.length > 0 || taskStats.doneTasks > 0;

  return (
    <div>
      <div className="evm-baseline">
        {editingBac || budgetAtCompletion === null ? (
          <form className="inline-form" onSubmit={saveBac}>
            <input aria-label="Work budget, e.g. 50000"
              placeholder="Work budget, e.g. 50000"
              value={bacInput}
              onChange={(e) => setBacInput(e.target.value)}
              type="number" min="0" step="0.01"
            />
            <input aria-label="Contingency reserve (optional)"
              placeholder="Contingency reserve (optional), e.g. 5000"
              value={reserveInput}
              onChange={(e) => setReserveInput(e.target.value)}
              type="number" min="0" step="0.01"
              title="Money set aside for known risks -- tracked separately from the work budget, not counted in the EVM metrics below. Work budget plus this reserve is the cost baseline."
            />
            <button className="btn btn-primary">Save budget</button>
            {budgetAtCompletion !== null && (
              <button className="btn btn-ghost" type="button" onClick={() => setEditingBac(false)}>Cancel</button>
            )}
          </form>
        ) : (
          <div className="stat-row">
            <div className="stat"><strong>{fmtMoney(budgetAtCompletion)}</strong> work budget</div>
            {contingencyReserve !== null && (
              <div className="stat"><strong>{fmtMoney(contingencyReserve)}</strong> contingency reserve</div>
            )}
            {contingencyReserve !== null && (
              <div className="stat"><strong>{fmtMoney(budgetAtCompletion + contingencyReserve)}</strong> cost baseline</div>
            )}
            <button className="btn-link pencil-btn" aria-label="Edit budget at completion" title="Edit budget at completion" type="button" onClick={() => setEditingBac(true)}><PencilIcon /></button>
          </div>
        )}
      </div>

      {baseline?.baseline && baseline.variance && (
        <p className="baseline-note">
          Baseline locked {fmtMoment(baseline.baseline.lockedAt, null, { dayOnly: true })}: budget {fmtMoney(baseline.baseline.budget)}
          {baseline.variance.budget.delta ? ` (now ${fmtMoney(baseline.variance.budget.current)}, ${baseline.variance.budget.delta > 0 ? "+" : "-"}${fmtMoney(Math.abs(baseline.variance.budget.delta))})` : ", unchanged"}.{" "}
          <button type="button" className="view-banner-link" onClick={() => onOpenTab("roadmap")}>See what moved</button>
        </p>
      )}

      {/* v172: the budget summary tier — the four numbers that answer
          "where do we stand?" lead; the earned value grid is the detail
          layer below. */}
      <StatCards>
        <StatCard label="Work budget" value={budgetAtCompletion !== null ? fmtMoney(budgetAtCompletion) : "Not set"} />
        <StatCard
          label="Spent so far"
          value={fmtMoney(costEntries.reduce((n, c) => n + Number(c.amount), 0))}
          sub={`${costEntries.length} logged ${costEntries.length === 1 ? "cost" : "costs"}`}
        />
        <StatCard
          label="Forecast final cost"
          value={metrics.eac !== null && metrics.eac !== undefined ? fmtMoney(metrics.eac) : "—"}
          sub={metrics.eac !== null && metrics.eac !== undefined ? "At the current pace" : "Once costs and tasks land"}
        />
        <StatCard
          label="Projected variance"
          value={metrics.vac !== null && metrics.vac !== undefined ? fmtMoney(metrics.vac) : "—"}
          tone={metrics.vac === null || metrics.vac === undefined ? undefined : metrics.vac >= 0 ? "ok" : "bad"}
        />
      </StatCards>
      {budgetAtCompletion !== null && budgetAtCompletion > 0 && (
        <div className="status-progress-row" style={{ marginBottom: 16 }}>
          <div
            className="progress-track status-progress-track"
            role="progressbar"
            aria-valuenow={Math.min(100, Math.round((costEntries.reduce((n, c) => n + Number(c.amount), 0) / budgetAtCompletion) * 100))}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Share of work budget spent"
          >
            <div
              className="progress-fill"
              style={{ width: `${Math.min(100, (costEntries.reduce((n, c) => n + Number(c.amount), 0) / budgetAtCompletion) * 100)}%` }}
            />
          </div>
          <span className="muted" style={{ fontSize: 13.5 }}>
            {Math.round((costEntries.reduce((n, c) => n + Number(c.amount), 0) / budgetAtCompletion) * 100)}% of the work budget spent
          </span>
        </div>
      )}
      <div style={{ marginBottom: 8 }}>
        <HowItWorks label="How the budget works" article="budget">
          The work budget is what the project itself may spend. A contingency reserve, if you set one, sits
          beside it for known risks and is not counted in the earned value figures. Earned value compares
          the work actually done (EV) with what was planned by now (PV) and what it really cost (AC). CPI
          above 1 means the work is costing less than planned, SPI above 1 means it is ahead of pace. The
          forecast (EAC) projects the final cost at the current efficiency.
        </HowItWorks>
      </div>

      {taskStats.totalTasks === 0 && (
        <p className="muted" style={{ marginTop: 12 }}>Add tasks with due dates to compute schedule-based metrics (PV, SPI, SV).</p>
      )}

      {hasEvmData && !hasEvmActivity && (
        <p className="muted" style={{ marginTop: 12 }}>Earned value appears here once you log a cost below or complete a task. Until then there is nothing to measure, so the grid stays hidden instead of showing zeros.</p>
      )}

      {hasEvmData && hasEvmActivity && (
      <LayerGroup id="budget-evm" title="Earned value detail" defaultOpen={false}>
      <div className="evm-grid">
        <div className="evm-card" title="Planned Value: % of tasks due by today x BAC">
          <div className="evm-label">PV</div>
          <div className="evm-value">{fmtMoney(metrics.pv)}</div>
          <div className="evm-sub">{fmtPct(metrics.pvPercent)} of scope due</div>
        </div>
        <div className="evm-card" title="Earned Value: % of tasks completed x BAC">
          <div className="evm-label">EV</div>
          <div className="evm-value">{fmtMoney(metrics.ev)}</div>
          <div className="evm-sub">{fmtPct(metrics.evPercent)} complete</div>
        </div>
        <div className="evm-card" title="Actual Cost: sum of logged cost entries">
          <div className="evm-label">AC</div>
          <div className="evm-value">{fmtMoney(metrics.ac)}</div>
          <div className="evm-sub">{costEntries.length} logged {costEntries.length === 1 ? "entry" : "entries"}</div>
        </div>
        <div className={`evm-card ${favorable(noEvmSignal ? null : metrics.cv)}`} title="Cost Variance: EV - AC. Positive is under budget.">
          <div className="evm-label">CV</div>
          <div className="evm-value">{fmtMoney(metrics.cv)}</div>
          <div className="evm-sub">{metrics.cv === null ? "--" : noEvmSignal ? "Not enough data yet" : metrics.cv >= 0 ? "Under budget" : "Over budget"}</div>
        </div>
        <div className={`evm-card ${favorable(noEvmSignal ? null : metrics.sv)}`} title="Schedule Variance: EV - PV. Positive is ahead of schedule.">
          <div className="evm-label">SV</div>
          <div className="evm-value">{fmtMoney(metrics.sv)}</div>
          <div className="evm-sub">{metrics.sv === null ? "--" : noEvmSignal ? "Not enough data yet" : metrics.sv >= 0 ? "Ahead of schedule" : "Behind schedule"}</div>
        </div>
        <div className={`evm-card ${favorable(metrics.cpi, false)}`} title="Cost Performance Index: EV / AC. Above 1.0 is efficient.">
          <div className="evm-label">CPI</div>
          <div className="evm-value">{fmtRatio(metrics.cpi)}</div>
          <div className="evm-sub">Cost efficiency</div>
        </div>
        <div className={`evm-card ${favorable(metrics.spi, false)}`} title="Schedule Performance Index: EV / PV. Above 1.0 is ahead of pace.">
          <div className="evm-label">SPI</div>
          <div className="evm-value">{fmtRatio(metrics.spi)}</div>
          <div className="evm-sub">Schedule pace</div>
        </div>
        <div className="evm-card" title="Estimate at Completion: BAC / CPI. Projected final cost at current efficiency.">
          <div className="evm-label">EAC</div>
          <div className="evm-value">{fmtMoney(metrics.eac)}</div>
          <div className="evm-sub">Forecast final cost</div>
        </div>
        <div className={`evm-card ${favorable(metrics.vac)}`} title="Variance at Completion: BAC - EAC. Positive means finishing under budget.">
          <div className="evm-label">VAC</div>
          <div className="evm-value">{fmtMoney(metrics.vac)}</div>
          <div className="evm-sub">Projected variance</div>
        </div>
        <div className="evm-card" title="To-Complete Performance Index: efficiency required on remaining work to land on budget.">
          <div className="evm-label">TCPI</div>
          <div className="evm-value">{fmtRatio(metrics.tcpi)}</div>
          <div className="evm-sub">Required efficiency</div>
        </div>
      </div>
      {metrics.eac !== null && taskStats.doneTasks < 3 && (
        <p className="muted" style={{ marginTop: 10 }}>
          Early forecast: only {taskStats.doneTasks} of {taskStats.totalTasks} tasks {taskStats.doneTasks === 1 ? "is" : "are"} done, so EAC and the other forecasts will swing a lot as more work completes. Treat them as a rough guide for now.
        </p>
      )}
      </LayerGroup>
      )}

      <h2 className="heading-sm" style={{ marginTop: 28 }}>Log actual cost</h2>
      <AddForm className="inline-form inline-form-wide" onSubmit={addCost}>
        <input ref={costDescRef} aria-label="Description" aria-required="true" placeholder="Description" value={desc} onChange={(e) => setDesc(e.target.value)} />
        <input aria-label="Amount" aria-required="true" data-positive="true" placeholder="Amount" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <DateField ariaLabel="Incurred date" value={incurredDate} onChange={setIncurredDate} />
        <button className="btn btn-primary">Add cost</button>
      </AddForm>

      {costEntries.length === 0 ? (
        <TeachEmpty
          title="No costs logged yet"
          body="Log one to start tracking spend. Each cost you log feeds the spent total and the earned value figures above."
          actionLabel="Log a cost"
          onAction={() => { costDescRef.current?.scrollIntoView({ block: "center" }); costDescRef.current?.focus(); }}
          article="budget"
        />
      ) : (
        <LayerGroup id="budget-costs" title="Logged costs" count={costEntries.length}>
        <ul className="rg-list" aria-label="Logged costs">
          {costEntries.map((c) => (
            editingCostId === c.id ? (
              <li key={c.id} className="rg-edit">
                <div className="rg-edit-fields">
                  <input aria-label="Description" aria-required="true" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
                  <input aria-label="Amount" aria-required="true" data-positive="true" type="number" min="0" step="0.01" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} />
                  <DateField ariaLabel="Incurred date" value={editIncurredDate} onChange={setEditIncurredDate} />
                </div>
                <div className="rg-edit-actions">
                  <button className="btn btn-primary" type="button" onClick={() => saveCostEdit(c.id)}>Save</button>
                  <button className="btn btn-ghost" type="button" onClick={() => setEditingCostId(null)}>Cancel</button>
                </div>
              </li>
            ) : (
              <RegisterRow
                key={c.id}
                title={c.description}
                pill={<strong className="rg-amount">{fmtMoney(Number(c.amount))}</strong>}
                date={fmtDay(c.incurred_date)}
                dateLabel="Incurred"
                actions={
                  <>
                    <button className="btn-link pencil-btn" aria-label="Edit cost entry" title="Edit cost entry" type="button" onClick={() => startCostEdit(c)}><PencilIcon /></button>
                    <RowActionsMenu
                      label={`More actions for ${c.description}`}
                      items={[{ label: "Delete", danger: true, onSelect: () => removeCost(c.id, c.description) }]}
                    />
                  </>
                }
              />
            )
          ))}
        </ul>
        </LayerGroup>
      )}
    </div>
  );
}

const MEETING_TYPE_LABEL: Record<Meeting["meeting_type"], string> = {
  kickoff: "Kickoff",
  status: "Status",
  steering: "Steering",
  retro: "Retro",
  ccb_review: "CCB review",
  other: "Other",
};

const MEETING_TEMPLATES: Record<Meeting["meeting_type"], string> = {
  kickoff: "Objectives & success criteria:\n\nScope (in / out):\n\nRoles & responsibilities:\n\nKey milestones:\n\nCommunication plan:\n\nRisks & assumptions to flag early:",
  status: "Progress since last update:\n\nBlockers:\n\nUpcoming milestones:\n\nDecisions needed:\n\nBudget / schedule health:",
  steering: "Executive summary:\n\nKey decisions needed from this group:\n\nRisks & issues escalated:\n\nBudget / schedule status:\n\nNext steps:",
  retro: "What went well:\n\nWhat went poorly:\n\nAction items for next iteration:",
  ccb_review: "Change requests under review:\n\nImpact assessment (schedule / budget / scope):\n\nBoard discussion notes:\n\nDecisions:",
  other: "",
};

// Mirrors the gantt-bar-<status> fill colors in index.css, so the status
// filter chips read as the same colors the chart already uses for status.
const ROADMAP_STATUS_COLOR: Record<RoadmapItem["status"], string> = {
  not_started: "var(--slate)",
  in_progress: "var(--navy)",
  blocked: "var(--red)",
  done: "var(--success)",
};

function RoadmapTab({ projectId, isOwner, showBudget }: { projectId: string; isOwner: boolean; showBudget: boolean }) {
  const confirmDialog = useConfirm();
  const [items, setItems] = useState<RoadmapItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [type, setType] = useState<RoadmapItemType>("milestone");
  const [title, setTitle] = useState("");
  const [swimlane, setSwimlane] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<RoadmapItem["status"]>("not_started");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editType, setEditType] = useState<RoadmapItemType>("milestone");
  const [editTitle, setEditTitle] = useState("");
  const [editSwimlane, setEditSwimlane] = useState("");
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [editStatus, setEditStatus] = useState<RoadmapItem["status"]>("not_started");
  const [editDescription, setEditDescription] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  // Type/status filter chips above the chart -- everything shown by default,
  // click a chip to hide that type or status from both the chart and the
  // list below. Local view state only, not persisted or sent to the API.
  const ALL_TYPES = Object.keys(ROADMAP_TYPE_LABEL) as RoadmapItemType[];
  const ALL_STATUSES = Object.keys(ROADMAP_STATUS_LABEL) as RoadmapItem["status"][];
  const [typeFilter, setTypeFilter] = useState<Set<RoadmapItemType>>(new Set(ALL_TYPES));
  const [statusFilter, setStatusFilter] = useState<Set<RoadmapItem["status"]>>(new Set(ALL_STATUSES));
  const filtersActive = typeFilter.size < ALL_TYPES.length || statusFilter.size < ALL_STATUSES.length;

  function toggleType(t: RoadmapItemType) {
    setTypeFilter((prev) => {
      const next = new Set(prev);
      if (next.has(t)) { if (next.size > 1) next.delete(t); } else next.add(t);
      return next;
    });
  }
  function toggleStatus(s: RoadmapItem["status"]) {
    setStatusFilter((prev) => {
      const next = new Set(prev);
      if (next.has(s)) { if (next.size > 1) next.delete(s); } else next.add(s);
      return next;
    });
  }
  function resetFilters() {
    setTypeFilter(new Set(ALL_TYPES));
    setStatusFilter(new Set(ALL_STATUSES));
  }

  // Manual zoom override -- "auto" keeps the chart's existing fit-to-span
  // scaling; picking a density pins pxPerDay instead, handy for a long
  // roadmap where auto-fit compresses everything into illegibility, or a
  // short one where auto-fit is more zoomed in than you want. Not persisted
  // -- a viewing preference, not project data.
  const ZOOM_PX_PER_DAY: Record<"week" | "month" | "quarter", number> = { week: 12, month: 5, quarter: 2 };
  const [zoom, setZoom] = useState<"auto" | "week" | "month" | "quarter">("auto");

  async function load() {
    const { items } = await api.listRoadmapItems(projectId);
    setItems(items);
    setLoading(false);
  }

  useEffect(() => { setLoading(true); load(); }, [projectId]);
  useEffect(() => {
    if (isOwner) api.getProject(projectId).then(({ project }) => setProject(project));
  }, [projectId, isOwner]);

  const swimlaneNames = Array.from(new Set(items.map((i) => i.swimlane))).sort();
  const visibleItems = items.filter((i) => typeFilter.has(i.type) && statusFilter.has(i.status));

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    try {
      await api.createRoadmapItem(projectId, {
        type,
        title: title.trim(),
        swimlane: swimlane.trim() || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        description: description.trim() || undefined,
        status,
      });
      setTitle(""); setSwimlane(""); setStartDate(""); setEndDate(""); setDescription(""); setType("milestone"); setStatus("not_started");
      setShowForm(false);
      announce("Roadmap item added.");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add that item.");
    }
  }

  function startEdit(item: RoadmapItem) {
    if (editingId === item.id) { setEditingId(null); return; }
    setEditingId(item.id);
    setEditType(item.type);
    setEditTitle(item.title);
    setEditSwimlane(item.swimlane);
    setEditStart((item.start_date || "").slice(0, 10));
    setEditEnd((item.end_date || "").slice(0, 10));
    setEditStatus(item.status);
    setEditDescription(item.description || "");
  }

  // Clicking a bar/marker in the chart jumps straight to that item's row in
  // the table below and opens its edit form -- the chart itself stays
  // read-only (no drag-to-reschedule), this just closes the gap between
  // "I can see it on the timeline" and "I have to go hunt for it in the
  // table to actually edit it."
  function selectFromChart(item: RoadmapItem) {
    startEdit(item);
    requestAnimationFrame(() => {
      rowRefs.current.get(item.id)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  async function saveEdit(id: string) {
    await api.updateRoadmapItem(id, {
      type: editType,
      title: editTitle.trim(),
      // Wave 2 (M5 rider): an emptied swimlane sends null; the server puts
      // the item back in the default "General" lane.
      swimlane: editSwimlane.trim() || null,
      startDate: editStart || null,
      endDate: editEnd || null,
      status: editStatus,
      description: editDescription,
    });
    setEditingId(null);
    load();
  }

  async function setItemStatus(id: string, status: RoadmapItem["status"]) {
    await api.updateRoadmapItem(id, { status });
    load();
  }

  async function removeItem(item: RoadmapItem) {
    if (!(await confirmDialog(`Delete "${item.title}"? You can restore it from Trash.`))) return;
    await api.deleteRoadmapItem(item.id);
    announce("Deleted.");
    load();
  }

  async function toggleShare() {
    if (!project) return;
    const next = !project.roadmap_share_enabled;
    setShareBusy(true);
    try {
      const { project: updated } = await api.setProjectRoadmapShareEnabled(projectId, next);
      setProject(updated);
    } finally {
      setShareBusy(false);
    }
  }

  async function regenerateLink() {
    if (!(await confirmDialog("Generate a new link? The old link will stop working right away."))) return;
    setShareBusy(true);
    try {
      const { project: updated } = await api.regenerateRoadmapShareToken(projectId);
      setProject(updated);
    } finally {
      setShareBusy(false);
    }
  }

  function copyLink() {
    if (!project?.roadmap_share_token) return;
    const url = `${window.location.origin}/r/${project.roadmap_share_token}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <div>
      <BaselineCard projectId={projectId} isOwner={isOwner} showBudget={showBudget} />
      <p className="muted" style={{ marginBottom: 20, maxWidth: 640 }}>
        The strategic view of this project -- phases, milestones, releases, events, and notes, grouped
        into swimlanes and laid out on a timeline. For day-to-day execution, use the Tasks section.
      </p>

      <button className="btn btn-primary" onClick={() => setShowForm((v) => !v)} type="button">
        {showForm ? "Cancel" : "New roadmap item"}
      </button>
      {isOwner && (
        <>
          {" "}
          <button className="btn btn-ghost" onClick={() => setShowTemplate(true)} type="button">Add from a template</button>
          <ApplyTemplateDrawer open={showTemplate} onClose={() => setShowTemplate(false)} projectId={projectId} onApplied={load} />
          {" "}
          <button className="btn btn-ghost" onClick={() => setShowSaveTemplate(true)} type="button">Save as a template</button>
          <SaveTemplateDrawer open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} projectId={projectId} />
        </>
      )}

      {showForm && (
        <AddForm className="stacked-form" onSubmit={addItem} style={{ marginTop: 16 }}>
          <label htmlFor="f-projecthome-4420">Title</label>
          <input id="f-projecthome-4420" aria-required="true" autoFocus placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="inline-form" style={{ marginTop: 8 }}>
            <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value as RoadmapItemType)}>
              {Object.entries(ROADMAP_TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <input aria-label="Swimlane (e.g. Platform)"
              list="roadmap-swimlane-options"
              placeholder="Swimlane (e.g. Platform)"
              value={swimlane}
              onChange={(e) => setSwimlane(e.target.value)}
            />
            <datalist id="roadmap-swimlane-options">
              {swimlaneNames.map((s) => <option key={s} value={s} />)}
            </datalist>
            <span className="datefield">
              <span className="datefield-label" aria-hidden="true">Start</span>
              <DateField title="Start date" ariaLabel="Start date" value={startDate} onChange={setStartDate} />
            </span>
            <span className="datefield">
              <span className="datefield-label" aria-hidden="true">End</span>
              <DateField title="End date (optional)" ariaLabel="End date (optional)" value={endDate} onChange={setEndDate} />
            </span>
            <select value={status} onChange={(e) => setStatus(e.target.value as RoadmapItem["status"])} title="Status" aria-label="Status">
              {Object.entries(ROADMAP_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <label htmlFor="f-projecthome-4441">Notes (optional)</label>
          <textarea id="f-projecthome-4441" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          <div style={{ marginTop: 8 }}>
            <button className="btn btn-primary">Add to roadmap</button>
          </div>
        </AddForm>
      )}
      {error && <p className="form-error">{error}</p>}

      <div className="roadmap-filter-bar" style={{ marginTop: 24 }}>
        <div className="roadmap-filter-group">
          <span className="roadmap-filter-label">Type</span>
          {ALL_TYPES.map((t) => {
            const active = typeFilter.has(t);
            return (
              <button
                key={t}
                type="button"
                className={`filter-chip${active ? " filter-chip-active" : ""}`}
                aria-pressed={active}
                onClick={() => toggleType(t)}
              >
                {ROADMAP_TYPE_LABEL[t]}
              </button>
            );
          })}
        </div>
        <div className="roadmap-filter-group">
          <span className="roadmap-filter-label">Status</span>
          {ALL_STATUSES.map((s) => {
            const active = statusFilter.has(s);
            const color = ROADMAP_STATUS_COLOR[s];
            return (
              <button
                key={s}
                type="button"
                className={`filter-chip${active ? " filter-chip-active" : ""}`}
                aria-pressed={active}
                style={active ? { color: `color-mix(in srgb, ${color} 62%, var(--navy))`, background: `color-mix(in srgb, ${color} 24%, transparent)` } : undefined}
                onClick={() => toggleStatus(s)}
              >
                {ROADMAP_STATUS_LABEL[s]}
              </button>
            );
          })}
        </div>
        {filtersActive && (
          <button type="button" className="btn-link" onClick={resetFilters}>Reset filters</button>
        )}
        <div className="view-toggle" style={{ marginBottom: 0, marginLeft: "auto" }}>
          {(["auto", "week", "month", "quarter"] as const).map((z) => (
            <button
              key={z}
              type="button"
              className={zoom === z ? "btn btn-primary" : "btn btn-ghost"}
              onClick={() => setZoom(z)}
            >
              {z === "auto" ? "Auto" : z[0].toUpperCase() + z.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div style={{ marginTop: 20 }}>
        {items.length > 0 && visibleItems.length === 0 ? (
          <p className="muted">
            No items match the current filters.{" "}
            <button type="button" className="btn-link" onClick={resetFilters}>Reset filters</button>
          </p>
        ) : (
          <RoadmapTimeline
            items={visibleItems}
            onSelect={selectFromChart}
            pxPerDayOverride={zoom === "auto" ? null : ZOOM_PX_PER_DAY[zoom]}
          />
        )}
      </div>

      <div style={{ marginTop: 28 }}>
        <ul className="rg-list" aria-label="Roadmap items">
          {visibleItems.map((item) => (
            <Fragment key={item.id}>
              <RegisterRow
                rowRef={(el) => { if (el) rowRefs.current.set(item.id, el); else rowRefs.current.delete(item.id); }}
                title={item.title}
                meta={<>{item.swimlane}
                    {item.type === "phase" && (() => {
                      // Every phase shows the same bar-and-count, so rows line up;
                      // a phase with no linked tasks shows an empty bar.
                      const progress = phaseProgress(item);
                      return (
                        <span
                          className="phase-progress"
                          role="img"
                          aria-label={progress ? `${progress.done} of ${progress.total} linked tasks done` : "No tasks linked yet"}
                          title={progress
                            ? `${progress.done} of ${progress.total} linked tasks are done`
                            : "No tasks linked yet. Pick this phase on a task to track it."}
                        >
                          <span className="progress-track">
                            <span
                              className={`progress-fill${progress?.pct === 100 ? " progress-fill-success" : ""}`}
                              style={{ width: `${progress?.pct ?? 0}%` }}
                            />
                          </span>
                          <span className="phase-progress-count">
                            {progress ? `${progress.done} of ${progress.total} tasks done` : "No tasks linked yet"}
                          </span>
                        </span>
                      );
                    })()}</>}
                pill={<span className="pill pill-navy">{ROADMAP_TYPE_LABEL[item.type]}</span>}
                date={fmtRoadmapRange(item.start_date, item.end_date)}
                dateLabel="Dates"
                control={
                  <select aria-label="Status"
                    className={`status-select status-select-${item.status}`}
                    value={item.status}
                    onChange={(e) => setItemStatus(item.id, e.target.value as RoadmapItem["status"])}
                  >
                    {Object.entries(ROADMAP_STATUS_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                }
                actions={
                  <>
                    <button className="btn-link" type="button" onClick={() => startEdit(item)}>
                      {editingId === item.id ? "Close" : "Edit"}
                    </button>
                    <RowActionsMenu
                      label={`More actions for ${item.title}`}
                      items={[{ label: "Delete", danger: true, onSelect: () => removeItem(item) }]}
                    />
                  </>
                }
              />
              {editingId === item.id && (
                <li className="rg-detail">
                  <div className="settings-card" style={{ margin: "6px 0 14px" }}>
                      <label>Title</label>
                      <input aria-label="Title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                      <div className="inline-form" style={{ marginTop: 8 }}>
                        <select aria-label="Type" value={editType} onChange={(e) => setEditType(e.target.value as RoadmapItemType)}>
                          {Object.entries(ROADMAP_TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                        <input aria-label="Swimlane" value={editSwimlane} onChange={(e) => setEditSwimlane(e.target.value)} placeholder="Swimlane" />
                        <select aria-label="Status" value={editStatus} onChange={(e) => setEditStatus(e.target.value as RoadmapItem["status"])}>
                          {Object.entries(ROADMAP_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </div>
                      <div className="inline-form" style={{ marginTop: 8 }}>
                        <span className="datefield">
                          <span className="datefield-label" aria-hidden="true">Start</span>
                          <DateField title="Start date" ariaLabel="Start date" value={editStart} onChange={setEditStart} />
                        </span>
                        <span className="datefield">
                          <span className="datefield-label" aria-hidden="true">End</span>
                          <DateField title="End date" ariaLabel="End date" value={editEnd} onChange={setEditEnd} />
                        </span>
                      </div>
                      <label style={{ marginTop: 8 }}>Notes</label>
                      <textarea aria-label="Notes" value={editDescription} onChange={(e) => setEditDescription(e.target.value)} rows={3} />
                      <div style={{ marginTop: 8 }}>
                        <button className="btn btn-primary" type="button" onClick={() => saveEdit(item.id)}>Save</button>
                      </div>
                    </div>
                </li>
              )}
            </Fragment>
          ))}
        </ul>
        {items.length === 0 && (
          <RegisterEmpty>No roadmap items yet. Add phases, milestones, releases, events, or notes above to sketch out the plan.</RegisterEmpty>
        )}
        {items.length > 0 && visibleItems.length === 0 && (
          <RegisterEmpty>
            No items match the current filters.{" "}
            <button type="button" className="btn-link" onClick={resetFilters}>Reset filters</button>
          </RegisterEmpty>
        )}
      </div>

      {isOwner && (
        <div className="template-card" style={{ marginTop: 28 }}>
          <h2 className="heading-sm">Share roadmap</h2>
          <p className="muted">
            Turn this on to get a read-only link for exec sponsors or stakeholders -- no Tasketra account needed.
          </p>
          <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
            <input type="checkbox" checked={!!project?.roadmap_share_enabled} disabled={shareBusy} onChange={toggleShare} />
            Sharing is {project?.roadmap_share_enabled ? "on" : "off"}
          </label>
          {project?.roadmap_share_enabled && project?.roadmap_share_token && (
            <div className="inline-form" style={{ marginTop: 10, marginBottom: 0 }}>
              <input aria-label="Public roadmap link"
                type="text"
                readOnly
                value={`${window.location.origin}/r/${project.roadmap_share_token}`}
                onFocus={(e) => e.target.select()}
                style={{ flex: 1, minWidth: 260 }}
              />
              <button className="btn btn-primary" type="button" onClick={copyLink}>{copied ? "Copied!" : "Copy link"}</button>
              <button className="btn-link" type="button" disabled={shareBusy} onClick={regenerateLink}>Generate new link</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MeetingsTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [title, setTitle] = useState("");
  const [meetingType, setMeetingType] = useState<Meeting["meeting_type"]>("status");
  const [meetingDate, setMeetingDate] = useState("");
  const [attendees, setAttendees] = useState("");
  const [notes, setNotes] = useState("");

  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | "open" | "done">("all");
  const [selId, setSelId] = useState<string | null>(null);

  const [editingField, setEditingField] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editAttendees, setEditAttendees] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [newItemText, setNewItemText] = useState("");
  const [convertingItemId, setConvertingItemId] = useState<string | null>(null);

  const [deleted, setDeleted] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);

  async function load() {
    const { meetings } = await api.listMeetings(projectId);
    setMeetings(meetings);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
        {fieldError && editor ? <p className="form-error" style={{ marginTop: 6 }}>{fieldError}</p> : null}
      </div>
    );
  }

  async function addMeeting(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    try {
      const { meeting } = await api.createMeeting(projectId, title.trim(), meetingType, meetingDate || undefined, attendees || undefined, notes || undefined);
      setTitle("");
      setMeetingDate("");
      setAttendees("");
      setNotes("");
      setMeetingType("status");
      announce("Meeting added.");
      setSelId(meeting.id);
      setChip("all");
      setQuery("");
      await load();
    } catch (err: any) {
      setError(err.message || "Couldn't log that meeting.");
    }
  }

  async function saveField(patch: Parameters<typeof api.updateMeeting>[1]) {
    if (!sel) return;
    setFieldError("");
    try {
      await api.updateMeeting(sel.id, patch);
      setEditingField(null);
      await load();
    } catch (err: any) {
      setFieldError(err.message || "Couldn't save that change.");
    }
  }

  async function changeType(value: Meeting["meeting_type"]) {
    if (!sel) return;
    setFieldError("");
    try {
      await api.updateMeeting(sel.id, { meeting_type: value });
      await load();
    } catch (err: any) {
      setFieldError(err.message || "Couldn't save that change.");
    }
  }

  async function addActionItem(m: Meeting) {
    if (!newItemText.trim()) return;
    const item: MeetingActionItem = { id: crypto.randomUUID(), text: newItemText.trim(), done: false };
    const nextItems = [...(m.action_items || []), item];
    setNewItemText("");
    await api.updateMeeting(m.id, { action_items: nextItems });
    await load();
  }

  async function toggleActionItem(m: Meeting, itemId: string) {
    const nextItems = (m.action_items || []).map((it) => (it.id === itemId ? { ...it, done: !it.done } : it));
    await api.updateMeeting(m.id, { action_items: nextItems });
    await load();
  }

  async function convertToTask(m: Meeting, item: MeetingActionItem) {
    setConvertingItemId(item.id);
    try {
      const { task } = await api.createTask(projectId, item.text);
      noteProjectActivity(projectId, "task");
      const nextItems = (m.action_items || []).map((it) => (it.id === item.id ? { ...it, taskId: task.id } : it));
      await api.updateMeeting(m.id, { action_items: nextItems });
      await load();
    } finally {
      setConvertingItemId(null);
    }
  }

  async function removeMeeting(m: Meeting) {
    await api.deleteMeeting(m.id);
    announce("Deleted.");
    if (selId === m.id) setSelId(null);
    window.clearTimeout(undoTimer.current);
    setDeleted({ id: m.id, label: m.title });
    undoTimer.current = window.setTimeout(() => setDeleted(null), 10000);
    await load();
  }

  async function undoDelete() {
    if (!deleted) return;
    const d = deleted;
    setDeleted(null);
    window.clearTimeout(undoTimer.current);
    await api.restoreMeeting(d.id);
    announce("Restored.");
    await load();
  }

  const openActions = meetings.reduce((n, m) => n + (m.action_items || []).filter((it) => !it.done).length, 0);
  const totalActions = meetings.reduce((n, m) => n + (m.action_items || []).length, 0);
  const doneActions = totalActions - openActions;
  const sentToTasks = meetings.reduce((n, m) => n + (m.action_items || []).filter((it) => it.taskId).length, 0);

  const q = query.trim().toLowerCase();
  const visibleMeetings = meetings.filter((m) => {
    const open = (m.action_items || []).some((it) => !it.done);
    if (chip === "open" && !open) return false;
    if (chip === "done" && open) return false;
    if (q && !m.title.toLowerCase().includes(q) && !(m.attendees || "").toLowerCase().includes(q)) return false;
    return true;
  });
  const sel = meetings.find((m) => m.id === selId) ?? visibleMeetings[0] ?? null;

  const headline = `${meetings.length} meeting${meetings.length === 1 ? "" : "s"}${openActions > 0 ? `, ${openActions} open action item${openActions === 1 ? "" : "s"}` : ""}`;
  const subParts: string[] = [];
  if (totalActions > 0) subParts.push(`${totalActions} action item${totalActions === 1 ? "" : "s"} in all`);
  if (doneActions > 0) subParts.push(`${doneActions} done`);
  if (sentToTasks > 0) subParts.push(`${sentToTasks} sent to Tasks`);
  if (totalActions > 0 && openActions === 0) subParts.push("all caught up");

  const CHIPS: { id: "all" | "open" | "done"; label: string }[] = [
    { id: "all", label: "All" },
    { id: "open", label: "Open action items" },
    { id: "done", label: "Caught up" },
  ];

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <div>
      <section className="tk-panel">
        <p className="tk-eyebrow">{projectName} · Plan · Meetings</p>
        <h1 className="tk-headline">{headline}</h1>
        {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
        <div style={{ marginBottom: 16 }}>
          <p className="muted" style={{ margin: "0 0 6px", maxWidth: 640 }}>
            A record of the meetings that actually drive a project -- who was there, what was decided,
            and action items that carry straight into Tasks so nothing gets lost between the call and the work.
          </p>
          <HowItWorks label="How meetings work" article="meetings">
            Action items logged here carry into the project's work instead of evaporating when the call ends. Ready-made agendas for the recurring meetings (kickoff, weekly status, steering, retro) live in Learn.
          </HowItWorks>
        </div>

        <AddForm className="stacked-form meeting-form" onSubmit={addMeeting}>
          <label htmlFor="f-projecthome-4748">Meeting</label>
          <input id="f-projecthome-4748" aria-required="true" placeholder="Meeting title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="inline-form" style={{ marginTop: 8 }}>
            <select aria-label="Meeting type" value={meetingType} onChange={(e) => setMeetingType(e.target.value as Meeting["meeting_type"])}>
              {Object.entries(MEETING_TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <span className="datefield">
              <span className="datefield-label" aria-hidden="true">Date</span>
              <DateField title="Meeting date" ariaLabel="Meeting date" value={meetingDate} onChange={setMeetingDate} />
            </span>
            <input aria-label="Attendees (optional)" placeholder="Attendees (optional)" value={attendees} onChange={(e) => setAttendees(e.target.value)} />
            <button
              type="button"
              className="btn-link"
              onClick={() => setNotes(MEETING_TEMPLATES[meetingType])}
            >
              Use {MEETING_TYPE_LABEL[meetingType]} template
            </button>
          </div>
          <label htmlFor="f-projecthome-4766">Notes (optional)</label>
          <textarea id="f-projecthome-4766" value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} />
          <div style={{ marginTop: 8 }}>
            <button className="btn btn-primary">Log meeting</button>
          </div>
        </AddForm>
        {error && <p className="form-error">{error}</p>}
      </section>

      {meetings.length === 0 ? (
        <section className="tk-panel" aria-label="Meetings">
          <TeachEmpty title="No meetings logged yet" body="Add one above to start a record. Note who was there, what was decided, and the action items, so nothing gets lost between the call and the work." article="meetings" />
        </section>
      ) : (
        <>
          <StatCards>
            <StatCard label="Meetings" value={String(meetings.length)} />
            <StatCard label="Open action items" value={String(openActions)} tone={openActions > 0 ? "warn" : undefined} />
          </StatCards>

          <div className="tk-work">
            <section className="tk-panel" aria-label="Meetings">
              <div className="tk-toolbar">
                <input
                  className="tk-search"
                  type="search"
                  placeholder="Search meetings"
                  aria-label="Search meetings"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="tk-chips">
                  {CHIPS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={chip === c.id ? "tk-chip on" : "tk-chip"}
                      aria-pressed={chip === c.id}
                      onClick={() => setChip(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              {visibleMeetings.length === 0 ? (
                <p className="tk-empty">
                  Nothing matches that search and filter.{" "}
                  <button type="button" className="tk-action" onClick={() => { setQuery(""); setChip("all"); }}>
                    Clear the search and filters
                  </button>
                </p>
              ) : (
                <ul className="tk-list">
                  {visibleMeetings.map((m) => {
                    const items = m.action_items || [];
                    const open = items.filter((it) => !it.done).length;
                    return (
                      <li key={m.id} className={sel && sel.id === m.id ? "tk-row tk-row-selected" : "tk-row"}>
                        <button type="button" className="tk-row-title" onClick={() => { setSelId(m.id); setEditingField(null); }}>
                          {m.title}
                        </button>
                        <span className="tk-row-meta">
                          {[
                            m.meeting_date ? `Held ${fmtDay(m.meeting_date)}` : null,
                            items.length ? `${items.length - open}/${items.length} action items done` : "No action items",
                            open > 0 ? `${open} open ${open === 1 ? "action" : "actions"}` : null,
                            m.attendees,
                          ].filter(Boolean).join(" · ")}
                        </span>
                        <span className="pill pill-navy">{MEETING_TYPE_LABEL[m.meeting_type]}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="tk-foot">
                <span>Showing {visibleMeetings.length} of {meetings.length}</span>
              </div>
            </section>

            {sel && (
              <section className="tk-panel tk-detail">
                <p className="tk-eyebrow">Meeting detail</p>
                {editingField === "title" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Meeting title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    <button type="button" className="btn btn-primary btn-small" onClick={() => { if (editTitle.trim()) saveField({ title: editTitle.trim() }); }}>Save</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    {fieldError && <p className="form-error" style={{ marginTop: 6 }}>{fieldError}</p>}
                  </div>
                ) : (
                  <div className="tk-field-val" style={{ marginBottom: 4 }}>
                    <h2 className="tk-detail-title">{sel.title}</h2>
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit title" title="Edit title" onClick={() => { setEditTitle(sel.title); setFieldError(""); setEditingField("title"); }}><PencilIcon /></button>
                  </div>
                )}

                <div className="tk-field">
                  <span className="tk-field-lab">Type</span>
                  <div className="tk-field-val">
                    <select aria-label="Meeting type" value={sel.meeting_type} onChange={(e) => changeType(e.target.value as Meeting["meeting_type"])}>
                      {Object.entries(MEETING_TYPE_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {fieldRow(
                  "Date",
                  sel.meeting_date ? fmtDay(sel.meeting_date) : <span className="tk-notset">No date set</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.meeting_date ? "Edit date" : "Add date"} title={sel.meeting_date ? "Edit date" : "Add date"} onClick={() => { setEditDate(sel.meeting_date || ""); setFieldError(""); setEditingField(editingField === "date" ? null : "date"); }}><PencilIcon /></button>,
                  editingField === "date" ? (
                    <span className="tk-field-edit">
                      <DateField title="Meeting date" ariaLabel="Meeting date" value={editDate} onChange={setEditDate} />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ meeting_date: editDate || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Attendees",
                  sel.attendees ? sel.attendees : <span className="tk-notset">Not recorded</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.attendees ? "Edit attendees" : "Add attendees"} title={sel.attendees ? "Edit attendees" : "Add attendees"} onClick={() => { setEditAttendees(sel.attendees || ""); setFieldError(""); setEditingField(editingField === "attendees" ? null : "attendees"); }}><PencilIcon /></button>,
                  editingField === "attendees" ? (
                    <span className="tk-field-edit">
                      <input aria-label="Attendees" value={editAttendees} onChange={(e) => setEditAttendees(e.target.value)} placeholder="Who was there" />
                      <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ attendees: editAttendees.trim() || null })}>Save</button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                    </span>
                  ) : null
                )}

                {fieldRow(
                  "Notes",
                  sel.notes ? sel.notes : <span className="tk-notset">No notes</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.notes ? "Edit notes" : "Add notes"} title={sel.notes ? "Edit notes" : "Add notes"} onClick={() => { setEditNotes(sel.notes || ""); setFieldError(""); setEditingField(editingField === "notes" ? null : "notes"); }}><PencilIcon /></button>,
                  editingField === "notes" ? (
                    <span className="tk-field-edit-block">
                      <textarea aria-label="Notes" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} rows={6} />
                      <span style={{ display: "flex", gap: 8, marginTop: 6 }}>
                        <button type="button" className="btn btn-primary btn-small" onClick={() => saveField({ notes: editNotes.trim() || null })}>Save</button>
                        <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
                      </span>
                    </span>
                  ) : null
                )}

                <div className="tk-field">
                  <span className="tk-field-lab">Action items</span>
                  <div className="checkbox-list" style={{ marginTop: 6 }}>
                    {(sel.action_items || []).map((item) => (
                      <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {/* R3 D-1: the checkbox and its text form ONE
                            label, so the whole row is the hit area
                            (44px, .action-check in index.css) — the
                            drawn box stays 16px, the target does not. */}
                        <label className="action-check">
                          <input aria-label={`Mark done: ${item.text}`} type="checkbox" checked={item.done} onChange={() => toggleActionItem(sel, item.id)} />
                          <span style={{ textDecoration: item.done ? "line-through" : "none", color: item.done ? "var(--slate)" : "inherit" }}>
                            {item.text}
                          </span>
                        </label>
                        {item.taskId ? (
                          <span className="pill pill-green">Sent to Tasks</span>
                        ) : (
                          <button
                            className="btn-link"
                            type="button"
                            disabled={convertingItemId === item.id}
                            onClick={() => convertToTask(sel, item)}
                          >
                            {convertingItemId === item.id ? "Sending..." : "Send to Tasks"}
                          </button>
                        )}
                      </div>
                    ))}
                    {(!sel.action_items || sel.action_items.length === 0) && (
                      <p className="muted" style={{ margin: 0 }}>No action items yet.</p>
                    )}
                  </div>
                  <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
                    <input aria-label="Add an action item"
                      placeholder="Add an action item"
                      value={newItemText}
                      onChange={(e) => setNewItemText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addActionItem(sel); } }}
                    />
                    <button className="btn btn-ghost" type="button" onClick={() => addActionItem(sel)}>Add</button>
                  </div>
                </div>

                {fieldRow(
                  "Logged",
                  fmtMoment(sel.created_at, null, { dayOnly: true }),
                  null,
                  null
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeMeeting(sel)}>Delete meeting</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </section>
            )}
          </div>

          {deleted && (
            <div className="tk-undo" role="status">
              <span>“{deleted.label}” is in Trash.</span>
              <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
              <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setDeleted(null); window.clearTimeout(undoTimer.current); }}>×</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ACCEPTED_DOC_EXT = ".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.gif,.webp";

// Storage is scoped to the project owner's account (shared across everyone
// on the project, not per-viewer) -- see billing.ts storageUsedBytes(). The
// bar turns gold past 80% used and red once the cap is hit, matching the
// pattern used for other soft/hard limit warnings in the app.
function StorageMeter({ storage }: { storage: StorageUsage }) {
  const pct = storage.capBytes > 0 ? Math.min(100, (storage.usedBytes / storage.capBytes) * 100) : 0;
  const atCap = storage.usedBytes >= storage.capBytes;
  const nearCap = pct >= 80;
  const fillColor = atCap ? "var(--red)" : nearCap ? "var(--lime)" : "var(--navy)";

  return (
    <div style={{ maxWidth: 360, marginBottom: 16 }}>
      <div className="muted" style={{ fontSize: 12, marginBottom: 4, display: "flex", justifyContent: "space-between" }}>
        <span>Storage</span>
        <span>{fmtBytes(storage.usedBytes)} of {fmtBytes(storage.capBytes)}</span>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: "var(--border)", overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${pct}%`, background: fillColor, borderRadius: 3, transition: "width 0.3s" }} />
      </div>
      {atCap && (
        <p className="muted" style={{ fontSize: 12, marginTop: 4, marginBottom: 0 }}>
          Storage limit reached. <Link to="/app/billing">Upgrade</Link> for more room, or delete some files.
        </p>
      )}
    </div>
  );
}

function DocumentsTab({ projectId }: { projectId: string }) {
  const confirmDialog = useConfirm();
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const [storage, setStorage] = useState<StorageUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [upgradeRequired, setUpgradeRequired] = useState(false);

  async function load() {
    const { documents, storage } = await api.listDocuments(projectId);
    setDocuments(documents);
    setStorage(storage);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setUpgradeRequired(false);
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("Files are limited to 5MB.");
      return;
    }
    setUploading(true);
    try {
      await api.uploadDocument(projectId, file);
      load();
    } catch (err) {
      if (err instanceof ApiError && err.upgradeRequired) setUpgradeRequired(true);
      setError(err instanceof Error ? err.message : "Couldn't upload that file.");
    } finally {
      setUploading(false);
    }
  }

  async function removeDocument(doc: ProjectDocument) {
    if (!(await confirmDialog(`Delete "${doc.filename}"? You can restore it from Trash.`))) return;
    await api.deleteDocument(doc.id);
    announce("Deleted.");
    load();
  }

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <div>
      <p className="muted" style={{ marginBottom: 16, maxWidth: 640 }}>
        Reference material for this project -- specs, contracts, and other documentation you need close at hand.
        PDF, Word, Excel, and image files up to 5MB. To update a document, delete the old copy and upload the new one.
      </p>
      <HowItWorks label="How documents work" article="documents">
        Documents are reference, not workflow. Decisions about a document belong in Decisions, and work on it belongs in Tasks. This shelf just keeps the current version one click away.
      </HowItWorks>

      {storage && <StorageMeter storage={storage} />}

      <div className="inline-form">
        <label className="btn btn-primary" style={{ cursor: uploading ? "default" : "pointer" }}>
          {uploading ? "Uploading..." : "Upload document"}
          <input
            type="file"
            accept={ACCEPTED_DOC_EXT}
            onChange={handleUpload}
            disabled={uploading}
            style={{ display: "none" }}
          />
        </label>
      </div>
      {error && (
        <p className="form-error">
          {error}
          {upgradeRequired && (
            <>
              {" "}
              <Link to="/app/billing">Upgrade</Link>
            </>
          )}
        </p>
      )}

      <StatCards>
        <StatCard label="Documents" value={String(documents.length)} />
      </StatCards>
      {documents.length === 0 ? (
        <TeachEmpty title="No documents uploaded yet" body="Add one above to start building a reference library. Specs, contracts, and other documentation you need close at hand live here." article="documents" />
      ) : (
        <ul className="rg-list" aria-label="Documents">
          {documents.map((doc) => {
            const ext = doc.filename.includes(".") ? doc.filename.split(".").pop()!.toUpperCase() : "FILE";
            return (
              <RegisterRow
                key={doc.id}
                title={
                  <a href={api.documentDownloadUrl(doc.id)} target="_blank" rel="noreferrer">
                    {doc.filename}
                  </a>
                }
                meta={`${fmtBytes(doc.size_bytes)} \u00b7 ${doc.uploaded_by_email || "Unknown uploader"}`}
                pill={<span className="pill pill-navy">{ext}</span>}
                date={fmtMoment(doc.created_at, null, { dayOnly: true })}
                dateLabel="Uploaded"
                actions={
                  <>
                    <a className="btn-link" href={api.documentDownloadUrl(doc.id)} target="_blank" rel="noreferrer">
                      {doc.previewable ? "Preview" : "Download"}
                    </a>
                    <button className="btn-link btn-link-danger" type="button" onClick={() => removeDocument(doc)}>
                      Delete
                    </button>
                  </>
                }
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}


const INTEREST_LABEL: Record<StakeholderInterest, string> = { low: "Low", medium: "Medium", high: "High" };
const CONTACT_METHOD_LABEL: Record<StakeholderContactMethod, string> = {
  email: "Email", phone: "Phone call", text: "Text message", chat: "Chat", in_person: "In person",
};

function StakeholdersTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [stakeholders, setStakeholders] = useState<Stakeholder[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("");
  // v157: power/interest can be set right in the quick add, not only later
  // in the panel -- the register header counts high-power stakeholders,
  // and quick-added people used to be invisible to it.
  const [power, setPower] = useState<StakeholderInterest | "">("");
  const [interest, setInterest] = useState<StakeholderInterest | "">("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // v195 (Phase 5): the panel-template state -- one list with search +
  // chips, the power/interest grid as the second view, and a detail panel
  // replacing the drawer. Every field saves on its own and can be
  // cleared; delete is immediate with a 10-second Undo (the Phase 4
  // standard).
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | "high" | "waiting" | "unrated">("all");
  const [view, setView] = useState<"list" | "grid">("list");
  const [selId, setSelId] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<string | null>(null);
  const [fieldDraft, setFieldDraft] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);

  async function load() {
    const { stakeholders } = await api.listStakeholders(projectId);
    setStakeholders(stakeholders);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  // Keep a selection: the first stakeholder, until the user picks another.
  useEffect(() => {
    if (stakeholders.length === 0) { setSelId(null); return; }
    if (!selId || !stakeholders.some((s) => s.id === selId)) setSelId(stakeholders[0].id);
  }, [stakeholders, selId]);

  useEffect(() => () => { if (undoTimer.current) window.clearTimeout(undoTimer.current); }, []);

  async function addStakeholder(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setError("");
    try {
      const { stakeholder } = await api.createStakeholder(projectId, name.trim(), email || undefined, role || undefined, phone || undefined, power || undefined, interest || undefined);
      setName("");
      setEmail("");
      setPhone("");
      setRole("");
      setPower("");
      setInterest("");
      announce("Stakeholder added.");
      if (stakeholder?.id) setSelId(stakeholder.id);
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't add that stakeholder.");
    }
  }

  const sel = stakeholders.find((s) => s.id === selId) || null;

  function startFieldEdit(field: string, current: string | null) {
    setEditingField(field);
    setFieldDraft(current || "");
    setFieldError("");
  }

  async function saveField(field: "role" | "email" | "phone" | "notes") {
    if (!sel) return;
    const value = fieldDraft.trim() || null;
    try {
      await api.updateStakeholder(sel.id, { [field]: value } as any);
      setEditingField(null);
      announce("Saved.");
      load();
    } catch (err: any) {
      setFieldError(err.message || "Couldn't save that change.");
    }
  }

  async function changePower(value: string) {
    if (!sel) return;
    try {
      await api.updateStakeholder(sel.id, { power_level: (value || null) as StakeholderInterest | null });
      announce("Saved.");
      load();
    } catch { /* the select keeps the server value on reload */ }
  }

  async function changeInterest(value: string) {
    if (!sel) return;
    try {
      await api.updateStakeholder(sel.id, { interest_level: (value || null) as StakeholderInterest | null });
      announce("Saved.");
      load();
    } catch { /* the select keeps the server value on reload */ }
  }

  async function changeContact(value: string) {
    if (!sel) return;
    try {
      await api.updateStakeholder(sel.id, { preferred_contact: (value || null) as StakeholderContactMethod | null });
      announce("Saved.");
      load();
    } catch { /* the select keeps the server value on reload */ }
  }

  async function saveTitle() {
    if (!sel || !titleDraft.trim()) return;
    try {
      await api.updateStakeholder(sel.id, { name: titleDraft.trim() });
      setTitleEditing(false);
      announce("Saved.");
      load();
    } catch (err: any) {
      setFieldError(err.message || "Couldn't save that change.");
    }
  }

  async function removeStakeholder(s: Stakeholder) {
    try {
      await api.deleteStakeholder(s.id);
      announce("Deleted.");
      setStakeholders((cur) => cur.filter((x) => x.id !== s.id));
      setUndo({ id: s.id, label: s.name });
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndo(null), 10000);
    } catch { /* the row stays if the delete failed */ }
  }

  async function undoDelete() {
    if (!undo) return;
    const id = undo.id;
    setUndo(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    try {
      await api.restoreStakeholder(id);
      announce("Restored.");
      load();
    } catch { /* nothing more to do */ }
  }

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  const waitingOf = (s: Stakeholder) => (s.decisions_sent ?? 0) - (s.decisions_resolved ?? 0);
  const highPower = stakeholders.filter((s) => s.power_level === "high").length;
  const awaitingTotal = stakeholders.reduce((t, s) => t + waitingOf(s), 0);
  const unrated = stakeholders.filter((s) => !s.power_level && !s.interest_level).length;

  const q = query.trim().toLowerCase();
  const visible = stakeholders.filter((s) => {
    if (chip === "high" && s.power_level !== "high") return false;
    if (chip === "waiting" && waitingOf(s) <= 0) return false;
    if (chip === "unrated" && (s.power_level || s.interest_level)) return false;
    if (q && !`${s.name} ${s.role || ""} ${s.email || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const subParts: string[] = [];
  if (stakeholders.length > 0) {
    if (highPower > 0) subParts.push(`${highPower} high power`);
    if (awaitingTotal > 0) subParts.push(`${awaitingTotal} decision${awaitingTotal === 1 ? "" : "s"} awaiting a response`);
    if (unrated > 0) subParts.push(`${unrated} not rated yet`);
    if (subParts.length === 0) subParts.push("everyone is rated, nothing waiting");
  }

  function fieldRow(label: string, field: "role" | "email" | "phone" | "notes", current: string | null, opts?: { block?: boolean; render?: (v: string) => React.ReactNode }) {
    if (!sel) return null;
    const isEditing = editingField === field;
    return (
      <div className="tk-field">
        <span className="tk-field-lab">{label}</span>
        <div className="tk-field-val">
          {current
            ? <span className="tk-field-value">{opts?.render ? opts.render(current) : current}</span>
            : <span className="tk-notset">Not set</span>}
          {!isEditing && (
            <button type="button" className="tk-action pencil-btn" aria-label={current ? `Edit ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`} title={current ? `Edit ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`} onClick={() => startFieldEdit(field, current)}>
              <PencilIcon />
            </button>
          )}
        </div>
        {isEditing && (
          <div className={opts?.block ? "tk-field-edit-block" : "tk-field-edit"}>
            {opts?.block ? (
              <textarea rows={5} aria-label={label} value={fieldDraft} onChange={(e) => setFieldDraft(e.target.value)} placeholder="What they care about, best times to reach them, anything worth remembering." />
            ) : (
              <input aria-label={label} value={fieldDraft} onChange={(e) => setFieldDraft(e.target.value)} />
            )}
            <button type="button" className="btn btn-primary btn-small" onClick={() => saveField(field)}>Save</button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditingField(null)}>Cancel</button>
            {fieldError && <p className="form-error">{fieldError}</p>}
            <p className="tk-note">Clear the field and save to remove it.</p>
          </div>
        )}
      </div>
    );
  }

  const chips: { id: typeof chip; label: string }[] = [
    { id: "all", label: "All" },
    { id: "high", label: "High power" },
    { id: "waiting", label: "Waiting" },
    { id: "unrated", label: "Not rated" },
  ];

  return (
    <div>
      <section className="tk-panel">
        <p className="tk-eyebrow">{projectName} · People · Stakeholders</p>
        <h1 className="tk-headline">
          {stakeholders.length} stakeholder{stakeholders.length === 1 ? "" : "s"}{highPower > 0 ? `, ${highPower} high power` : ""}
        </h1>
        {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
        <div style={{ marginBottom: 16 }}>
          <p className="muted" style={{ margin: "0 0 6px", maxWidth: 640 }}>
            Everyone with a stake in this project: sponsors, customers, teams, and anyone who can help or
            block it.
          </p>
          <HowItWorks label="How stakeholders work" article="stakeholders">
            Rate each person on power (how much they can affect the project) and interest (how much they
            care). High power and high interest means keep them closely involved. High power, low interest
            means keep them satisfied with short, high-level updates. The grid view places everyone on
            those two axes so the pattern is visible at a glance.
          </HowItWorks>
        </div>
        <AddForm className="inline-form inline-form-wide" onSubmit={addStakeholder}>
          <input aria-label="Name" aria-required="true" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <input aria-label="Email (optional)" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
          <HelpCircle
            label="Help: Email"
            what="Adding an email does not send anything."
            tip="Invites go out only when you choose Send invite."
          />
          <input aria-label="Phone (optional)" placeholder="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input aria-label="Role (optional)" placeholder="Role (optional)" value={role} onChange={(e) => setRole(e.target.value)} />
          <select aria-label="Power (optional)" value={power} onChange={(e) => setPower(e.target.value as StakeholderInterest | "")}>
            <option value="">Power: not set</option>
            {Object.entries(INTEREST_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label} power</option>
            ))}
          </select>
          <select aria-label="Interest (optional)" value={interest} onChange={(e) => setInterest(e.target.value as StakeholderInterest | "")}>
            <option value="">Interest: not set</option>
            {Object.entries(INTEREST_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label} interest</option>
            ))}
          </select>
          <button className="btn btn-primary">Add stakeholder</button>
        </AddForm>
        {error && <p className="form-error">{error}</p>}
      </section>

      {stakeholders.length === 0 ? (
        <TeachEmpty
          title="No stakeholders yet"
          body="Add one above to start your register. Sponsors, customers, teams, anyone who can help or block the project belongs here."
          article="stakeholders"
        />
      ) : (
        <>
          <StatCards>
            <StatCard label="People" value={String(stakeholders.length)} />
            <StatCard
              label="High power"
              value={String(stakeholders.filter((s) => s.power_level === "high").length)}
              sub="Keep these closest"
            />
            <StatCard
              label="Awaiting response"
              value={String(stakeholders.reduce((t, s) => t + (s.decisions_sent ?? 0) - (s.decisions_resolved ?? 0), 0))}
              tone={stakeholders.reduce((t, s) => t + (s.decisions_sent ?? 0) - (s.decisions_resolved ?? 0), 0) > 0 ? "warn" : undefined}
              sub="Decisions sent, not yet answered"
            />
          </StatCards>

          <div className="tk-work">
            <section className="tk-panel" aria-label="Stakeholders">
              <div className="tk-toolbar">
                <input
                  className="tk-search"
                  type="search"
                  aria-label="Search stakeholders"
                  placeholder="Search stakeholders"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="tk-chips">
                  {chips.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={"tk-chip" + (chip === c.id ? " on" : "")}
                      aria-pressed={chip === c.id}
                      onClick={() => setChip(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <div className="tk-seg" role="group" aria-label="View">
                  <button type="button" className={view === "list" ? "on" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
                  <button type="button" className={view === "grid" ? "on" : ""} aria-pressed={view === "grid"} onClick={() => setView("grid")}>Grid</button>
                </div>
              </div>

              {view === "grid" ? (
                <>
                  <StakeholderGrid stakeholders={stakeholders} />
                  <p><Link className="btn-link" to={`/app/projects/${projectId}/print/stakeholders`}>Print or save as PDF</Link></p>
                </>
              ) : visible.length === 0 ? (
                <p className="tk-empty">
                  No stakeholders match that search and filter.{" "}
                  <button type="button" className="tk-action" onClick={() => { setQuery(""); setChip("all"); }}>
                    Clear the search and filters
                  </button>
                </p>
              ) : (
                <ul className="tk-list">
                  {visible.map((s) => {
                    const mailto = mailtoHref(s.email);
                    const tel = telHref(s.phone);
                    const waiting = waitingOf(s);
                    return (
                      <li key={s.id} className={"tk-row" + (sel && s.id === sel.id ? " tk-row-selected" : "")}>
                        <span className="member-avatar" style={{ background: avatarColor(s.name) }} aria-hidden="true">{initials(s.name)}</span>
                        <button type="button" className="tk-row-title" onClick={() => setSelId(s.id)}>
                          {s.name}
                        </button>
                        <span className="tk-row-meta">
                          {[s.role, s.interest_level ? `${INTEREST_LABEL[s.interest_level]} interest` : null, s.preferred_contact ? `Prefers ${CONTACT_METHOD_LABEL[s.preferred_contact]}` : null, (s.decisions_sent ?? 0) > 0 ? `${s.decisions_resolved ?? 0} / ${s.decisions_sent} decisions resolved` : null].filter(Boolean).join(" · ") || "No role yet"}
                          {s.email && <>{" · "}{mailto ? <a className="contact-link" href={mailto}>{s.email}</a> : s.email}</>}
                          {s.phone && <>{" · "}{tel ? <a className="contact-link" href={tel}>{s.phone}</a> : s.phone}</>}
                          {waiting > 0 && <>{" · "}{waiting} {waiting === 1 ? "decision" : "decisions"} waiting</>}
                        </span>
                        {s.power_level && <span className="pill pill-navy">{INTEREST_LABEL[s.power_level]} power</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="tk-foot">
                <span>Showing {view === "grid" ? stakeholders.length : visible.length} of {stakeholders.length}</span>
              </div>
            </section>

            {sel && (
              <section className="tk-panel tk-detail" aria-label="Stakeholder detail">
                <p className="tk-eyebrow">Stakeholder detail</p>
                {titleEditing ? (
                  <div className="tk-title-edit">
                    <input aria-label="Name" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} />
                    <button type="button" className="btn btn-primary btn-small" onClick={saveTitle}>Save</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setTitleEditing(false)}>Cancel</button>
                    {fieldError && <p className="form-error">{fieldError}</p>}
                  </div>
                ) : (
                  <div className="tk-field-val" style={{ marginBottom: 12 }}>
                    <h2 className="tk-detail-title">{sel.name}</h2>
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit name" title="Edit name" onClick={() => { setTitleDraft(sel.name); setTitleEditing(true); setFieldError(""); }}><PencilIcon /></button>
                  </div>
                )}

                {fieldRow("Role", "role", sel.role)}
                {fieldRow("Email", "email", sel.email, { render: (v) => { const m = mailtoHref(v); return m ? <a className="contact-link" href={m}>{v}</a> : v; } })}
                {fieldRow("Phone", "phone", sel.phone, { render: (v) => { const t = telHref(v); return t ? <a className="contact-link" href={t}>{v}</a> : v; } })}

                <div className="tk-field">
                  <span className="tk-field-lab">Power</span>
                  <div className="tk-field-val">
                    <select aria-label="Power" value={sel.power_level || ""} onChange={(e) => changePower(e.target.value)}>
                      <option value="">Not set</option>
                      {Object.entries(INTEREST_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                </div>

                <div className="tk-field">
                  <span className="tk-field-lab">Interest</span>
                  <div className="tk-field-val">
                    <select aria-label="Interest" value={sel.interest_level || ""} onChange={(e) => changeInterest(e.target.value)}>
                      <option value="">Not set</option>
                      {Object.entries(INTEREST_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                </div>

                <div className="tk-field">
                  <span className="tk-field-lab">Prefers contact by</span>
                  <div className="tk-field-val">
                    <select aria-label="Preferred contact" value={sel.preferred_contact || ""} onChange={(e) => changeContact(e.target.value)}>
                      <option value="">Not set</option>
                      {Object.entries(CONTACT_METHOD_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                </div>

                {fieldRow("Notes", "notes", sel.notes, { block: true })}

                <div className="tk-field">
                  <span className="tk-field-lab">Decisions</span>
                  <div className="tk-field-val">
                    {(sel.decisions_sent ?? 0) > 0
                      ? <span className="tk-field-value">{sel.decisions_resolved ?? 0} of {sel.decisions_sent} resolved{waitingOf(sel) > 0 ? ` · ${waitingOf(sel)} waiting` : ""}</span>
                      : <span className="tk-notset">None sent yet</span>}
                  </div>
                </div>

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeStakeholder(sel)}>
                    Delete stakeholder
                  </button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </section>
            )}
          </div>
        </>
      )}

      {undo && (
        <div className="tk-undo" role="status">
          <span>“{undo.label}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => setUndo(null)}>×</button>
        </div>
      )}
    </div>
  );
}
function DecisionsTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [view, setView] = useState<"decisions" | "change_requests">("decisions");
  return (
    <div>
      <div className="view-toggle">
        <button
          className={view === "decisions" ? "btn btn-primary" : "btn btn-ghost"}
          type="button"
          onClick={() => setView("decisions")}
        >
          Decisions
        </button>
        <button
          className={view === "change_requests" ? "btn btn-primary" : "btn btn-ghost"}
          type="button"
          onClick={() => setView("change_requests")}
        >
          Change requests
        </button>
      </div>
      {view === "decisions" && <StakeholderDecisionsTab projectId={projectId} projectName={projectName} />}
      {view === "change_requests" && <ChangeRequestsTab projectId={projectId} projectName={projectName} />}
    </div>
  );
}

function StakeholderDecisionsTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const confirmDialog = useConfirm();
  // v163: Egg 7 (answered within the hour) rides the Delight toggle.
  const { enabled: delight } = useDelight();
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [stakeholders, setStakeholders] = useState<Stakeholder[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [options, setOptions] = useState("Approve, Reject");
  const [deadline, setDeadline] = useState("");
  const [selectedStakeholders, setSelectedStakeholders] = useState<string[]>([]);
  // v162 (F-11): the accountable owner -- one stakeholder or role -- next
  // to the Send-to list. Empty = no owner named, as before v162.
  const [ownerStakeholder, setOwnerStakeholder] = useState("");
  const [lastShareUrl, setLastShareUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nudgedId, setNudgedId] = useState<string | null>(null);
  const [ownOption, setOwnOption] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // v189 (Phase 5): the panel-template state -- search + chips over one
  // list, the selected decision in the detail panel, per-field editors
  // (the server's edit action is key-presence based, so each field saves
  // on its own), and delete with the 10-second Undo.
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | "waiting" | "decided">("all");
  const [selId, setSelId] = useState<string | null>(null);
  const [editField, setEditField] = useState<null | "title" | "context" | "notes" | "options" | "deadline" | "recipients" | "owner">(null);
  const [dTitle, setDTitle] = useState("");
  const [dContext, setDContext] = useState("");
  const [dNotes, setDNotes] = useState("");
  const [dOptions, setDOptions] = useState("");
  const [dDeadline, setDDeadline] = useState("");
  const [dRecipients, setDRecipients] = useState<string[]>([]);
  const [dOwner, setDOwner] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);

  async function load() {
    const [d, s] = await Promise.all([api.listDecisions(projectId), api.listStakeholders(projectId)]);
    setDecisions(d.decisions);
    setStakeholders(s.stakeholders);
    setLoading(false);
  }

  // v151 (Part D): copy the public link from a select-on-focus field, the
  // same pattern as the share box, instead of a raw printed URL.
  function copyShareLink(d: Decision) {
    const url = `${window.location.origin}/d/${d.public_token}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedId(d.id);
      setTimeout(() => setCopiedId((cur) => (cur === d.id ? null : cur)), 2000);
    });
  }

  // v160 (F-16): a nudge is a ready-to-paste reminder -- the decider's
  // name, how long they have had it, the needed-by date and the link --
  // copied to the clipboard for the PM to send however they reach the
  // person. There is no outbound channel to stakeholders from the app,
  // so copying the words is the honest form of the action, the same
  // pattern as Copy link.
  function copyNudge(d: Decision) {
    const url = `${window.location.origin}/d/${d.public_token}`;
    const names = (d.recipients ?? []).map((r) => r.name).join(", ");
    const waited = daysAgo(d.created_at);
    const waitPart = waited <= 0 ? "sent today" : `waiting ${waited} day${waited === 1 ? "" : "s"}`;
    const text = `Hi ${names}, a quick nudge on "${d.title}" (${waitPart}${d.deadline ? `, needed by ${fmtDay(d.deadline)}` : ""}). You can answer here, no account needed: ${url}`;
    navigator.clipboard.writeText(text).then(() => {
      setNudgedId(d.id);
      setTimeout(() => setNudgedId((cur) => (cur === d.id ? null : cur)), 2000);
    });
  }

  // v175: "Stop sharing" rotates the public token. The link already sent
  // out dies immediately; the panel updates in place to the fresh one, so
  // sharing can resume whenever the owner copies it again.
  async function stopSharing(d: Decision) {
    if (!(await confirmDialog("Stop sharing this decision? The link you have already sent out will stop working right away. The decision itself stays as it is, with a new link.", "Stop sharing"))) return;
    try {
      const res = await api.rotateDecisionShareLink(d.id);
      // The just-created callout may still be showing the now-dead link.
      setLastShareUrl((cur) => (cur === `/d/${d.public_token}` ? null : cur));
      setDecisions((cur) => cur.map((x) => (x.id === d.id ? { ...x, public_token: res.public_token } : x)));
      announce("Sharing stopped. The old link no longer works.");
    } catch {
      setError("Could not stop sharing. Try again.");
    }
  }

  // v151 (Part D): responses collect until the owner confirms the outcome.
  async function confirmResponse(d: Decision, recordId: string) {
    try {
      await api.confirmDecision(d.id, { recordId });
      announce("Decision confirmed.");
      noteProjectChanged(projectId);
      load();
    } catch {
      setError("Could not confirm that response. Try again.");
    }
  }

  async function confirmOwnOption(d: Decision) {
    const chosen = ownOption[d.id] ?? d.options[0];
    if (!chosen) return;
    try {
      await api.confirmDecision(d.id, { chosenOption: chosen });
      announce("Decision recorded.");
      noteProjectChanged(projectId);
      load();
    } catch {
      setError("Could not record that decision. Try again.");
    }
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  async function createDecision(e: React.FormEvent) {
    e.preventDefault();
    const opts = options.split(",").map((o) => o.trim()).filter(Boolean);
    if (!title.trim()) return;
    if (opts.length < 2) {
      setError("Add at least two options, separated by commas.");
      document.getElementById("f-projecthome-5353")?.focus();
      return;
    }
    setError("");
    try {
      const { decision, shareUrl } = await api.createDecision(
        projectId, title.trim(), context.trim(), opts, deadline || undefined, selectedStakeholders,
        ownerStakeholder || undefined
      );
      setLastShareUrl(shareUrl);
      // v150: the new decision appears at the top of the list (newest first)
      // the moment it saves. The create response has no recipients join, so
      // fill it from the stakeholders just picked; load() reconciles after.
      // v162: the same fill for the owner, from the stakeholder just picked.
      const ownerFill = ownerStakeholder
        ? stakeholders.find((s) => s.id === ownerStakeholder)
        : undefined;
      const withRecipients: Decision = {
        ...decision,
        recipients: decision.recipients?.length
          ? decision.recipients
          : stakeholders.filter((s) => selectedStakeholders.includes(s.id)).map((s) => ({ id: s.id, name: s.name })),
        owner: decision.owner ?? (ownerFill ? { id: ownerFill.id, name: ownerFill.name, role: ownerFill.role } : null),
      };
      setDecisions((cur) => (cur.some((d) => d.id === withRecipients.id) ? cur : [withRecipients, ...cur]));
      setSelId(withRecipients.id);
      noteProjectChanged(projectId);
      setTitle("");
      setContext("");
      setOptions("Approve, Reject");
      setDeadline("");
      setSelectedStakeholders([]);
      setOwnerStakeholder("");
      setShowForm(false);
      announce("Decision added.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't create that decision request.");
    }
  }

  // v189: delete is immediate, with the 10-second Undo (the app-wide
  // standard from Phase 4) -- the soft delete means Undo restores the
  // decision with its responses intact.
  async function removeDecision(d: Decision) {
    try {
      await api.deleteDecision(d.id);
    } catch {
      setError("Could not delete that decision. Try again.");
      return;
    }
    setDecisions((cur) => cur.filter((x) => x.id !== d.id));
    if (selId === d.id) setSelId(null);
    setUndo({ id: d.id, label: d.title });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 10000);
    announce("Deleted.");
  }

  async function undoDelete() {
    if (!undo) return;
    const target = undo;
    setUndo(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    try {
      await api.restoreDecision(target.id);
      announce("Restored.");
      load();
    } catch {
      setError("Could not restore that decision. It is still in Trash.");
    }
  }

  // Wave 2 (M2): reopen a decided decision. The confirm says exactly what
  // happens: the confirmed outcome is cleared and the same link accepts
  // responses again.
  async function reopenDecision(d: Decision) {
    if (!(await confirmDialog("Reopen this decision? The confirmed outcome will be cleared, the response stays as a normal response, and the decision will accept responses again at the same link.", "Reopen decision"))) return;
    try {
      await api.reopenDecision(d.id);
      announce("Decision reopened.");
      noteProjectChanged(projectId);
      load();
    } catch {
      setError("Could not reopen that decision. Try again.");
    }
  }

  // Wave 2 (M2): remove one response from an open decision -- the fix for
  // a stray click or a duplicate.
  async function removeResponse(d: Decision, r: DecisionRecord) {
    if (!(await confirmDialog(`Remove response from ${r.responder_name}? They answered "${r.chosen_option}". This takes it out of the responses and the count.`, "Remove response"))) return;
    try {
      await api.deleteDecisionRecord(d.id, r.id);
      announce("Response removed.");
      noteProjectChanged(projectId);
      load();
    } catch {
      setError("Could not remove that response. Try again.");
    }
  }

  // v189: per-field editing in the panel. The server's edit action reads
  // each field by key presence, so one field saves at a time and an
  // explicit empty value clears it -- the same contract the create form's
  // bundled save used, split per field.
  function beginEdit(field: NonNullable<typeof editField>, d: Decision) {
    setFieldError("");
    if (field === "title") setDTitle(d.title);
    if (field === "context") setDContext(d.context || "");
    if (field === "notes") setDNotes(d.notes || "");
    if (field === "options") setDOptions((d.options ?? []).join(", "));
    if (field === "deadline") setDDeadline((d.deadline || "").slice(0, 10));
    if (field === "recipients") setDRecipients((d.recipients ?? []).map((r) => r.id));
    if (field === "owner") setDOwner(d.owner_stakeholder_id || "");
    setEditField(editField === field ? null : field);
  }

  async function saveField(d: Decision, field: NonNullable<typeof editField>) {
    // v206: notes save through their own action -- the edit action below
    // refuses resolved decisions, but notes are added after a decision too.
    if (field === "notes") {
      setFieldError("");
      try {
        await api.updateDecisionNotes(d.id, dNotes.trim() || null);
        setEditField(null);
        announce("Decision updated.");
        noteProjectChanged(projectId);
        load();
      } catch (err: any) {
        setFieldError(err.message || "Couldn't save those changes. Try again.");
      }
      return;
    }
    let patch: Parameters<typeof api.updateDecision>[1] | null = null;
    if (field === "title") {
      if (!dTitle.trim()) { setFieldError("A title is required."); return; }
      patch = { title: dTitle.trim() };
    } else if (field === "context") {
      patch = { context: dContext.trim() || null };
    } else if (field === "options") {
      const opts = dOptions.split(",").map((o) => o.trim()).filter(Boolean);
      if (opts.length < 2) { setFieldError("Add at least two options, separated by commas."); return; }
      patch = { options: opts };
    } else if (field === "deadline") {
      patch = { deadline: dDeadline || null };
    } else if (field === "recipients") {
      patch = { stakeholderIds: dRecipients };
    } else if (field === "owner") {
      patch = { ownerStakeholderId: dOwner || null };
    }
    if (!patch) return;
    setFieldError("");
    try {
      await api.updateDecision(d.id, patch);
      setEditField(null);
      announce("Decision updated.");
      noteProjectChanged(projectId);
      load();
    } catch (err: any) {
      // The server's plain messages land here -- e.g. an option that
      // already has a response can't be removed or renamed.
      setFieldError(err.message || "Couldn't save those changes. Try again.");
    }
  }

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
      </div>
    );
  }

  const waitingDecisions = decisions.filter((d) => d.status === "open");
  const decidedDecisions = decisions.filter((d) => d.status !== "open");
  const q = query.trim().toLowerCase();
  const matchesQuery = (d: Decision) =>
    !q || d.title.toLowerCase().includes(q) || (d.context || "").toLowerCase().includes(q) ||
    (d.recipients ?? []).some((r) => r.name.toLowerCase().includes(q));
  // The list leads with what is still waiting (v172's order, kept):
  // waiting first, then decided, each in the API's order.
  const visibleDecisions = [...waitingDecisions, ...decidedDecisions].filter(
    (d) => (chip === "all" || (chip === "waiting" ? d.status === "open" : d.status !== "open")) && matchesQuery(d)
  );
  const sel = decisions.find((d) => d.id === selId) ?? visibleDecisions[0] ?? null;

  const headline = `${decisions.length} decision${decisions.length === 1 ? "" : "s"}${waitingDecisions.length > 0 ? `, ${waitingDecisions.length} waiting` : ""}`;
  const subParts: string[] = [];
  if (waitingDecisions.length > 0) subParts.push(`${waitingDecisions.length} awaiting a response`);
  if (decidedDecisions.length > 0) subParts.push(`${decidedDecisions.length} decided`);
  if (waitingDecisions.length > 0) {
    const oldest = waitingDecisions.reduce((a, b) => (a.created_at <= b.created_at ? a : b));
    const waited = daysAgo(oldest.created_at);
    subParts.push(waited <= 0 ? "the oldest was sent today" : `the oldest has waited ${waited} day${waited === 1 ? "" : "s"}`);
  }

  const selFast = sel && delight ? fastAnswerMinutes(sel.created_at, sel.records?.[0]?.responded_at) : null;

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <section className="tk-panel">
      <p className="tk-eyebrow">{projectName} · Track · Decisions</p>
      <h1 className="tk-headline">{headline}</h1>
      {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}

      <div style={{ margin: "4px 0 14px" }}>
        <button className="btn btn-primary" onClick={() => setShowForm((v) => !v)} type="button">
          {showForm ? "Cancel" : "New decision request"}
        </button>
      </div>

      {error && <p id="decision-error" className="form-error" role="alert">{error}</p>}

      {lastShareUrl && (
        <div className="callout">
          Share this link with the stakeholder. No account needed to respond:
          <br />
          <input
            className="share-url"
            type="text"
            readOnly
            value={`${window.location.origin}${lastShareUrl}`}
            onFocus={(e) => e.target.select()}
            aria-label="Decision share link"
          />
          <p className="muted decision-share-note">
            Anyone with this link can see the decision's title, context, and options, and the decider's name once it's decided.
          </p>
        </div>
      )}

      {showForm && (
        <AddForm className="stacked-form" onSubmit={createDecision}>
          <label htmlFor="f-projecthome-5349">Title</label>
          <input id="f-projecthome-5349" value={title} onChange={(e) => setTitle(e.target.value)} aria-required="true" autoFocus />
          <label htmlFor="f-projecthome-5351">Context</label>
          <textarea id="f-projecthome-5351" value={context} onChange={(e) => setContext(e.target.value)} rows={3} />
          <label htmlFor="f-projecthome-5353">Options (comma separated)</label>
          <input id="f-projecthome-5353" value={options} onChange={(e) => { setOptions(e.target.value); if (error) setError(""); }} aria-required="true" aria-describedby={error ? "decision-error" : undefined} aria-invalid={error ? true : undefined} />
          <label htmlFor="f-projecthome-5355">Deadline (optional)</label>
          <DateField id="f-projecthome-5355" value={deadline} onChange={setDeadline} />
          <label>Send to</label>
          <div className="checkbox-list">
            {stakeholders.map((s) => (
              <label key={s.id} className="checkbox-row">
                <input
                  type="checkbox"
                  checked={selectedStakeholders.includes(s.id)}
                  onChange={(e) => {
                    setSelectedStakeholders((prev) =>
                      e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                    );
                  }}
                />
                {s.name}
              </label>
            ))}
            {stakeholders.length === 0 && <p className="muted">Add stakeholders first to route this to someone.</p>}
          </div>
          {/* v162 (F-11): the accountable owner -- one stakeholder or role --
              distinct from the Send-to list above: the list is who gets
              asked, the owner is whose call it is. Optional, as it always
              was implicitly. */}
          <label htmlFor="f-decision-owner">Decision owner (optional)</label>
          <select id="f-decision-owner" value={ownerStakeholder} onChange={(e) => setOwnerStakeholder(e.target.value)}>
            <option value="">No owner</option>
            {stakeholders.map((s) => (
              <option key={s.id} value={s.id}>{stakeholderOptionLabel(s)}</option>
            ))}
          </select>
          {/* v161 (F-09): the decider's-eye preview. It mirrors the public
              decision page (DecisionPublic) field for field -- same title,
              context, "Needed by" line, and option rows -- and updates
              live as the form is filled, so the sender sees exactly what
              the decider will see before the link exists. */}
          <div className="decision-preview" aria-label="Preview of what the decider sees">
            <p className="decision-preview-label">What they'll see</p>
            <p className="decision-preview-title">{title.trim() || "Your decision title"}</p>
            {context.trim() && <p className="decision-preview-context">{context.trim()}</p>}
            {deadline && <p className="muted">Needed by: {deadline}</p>}
            <div className="option-list">
              {options
                .split(",")
                .map((o) => o.trim())
                .filter(Boolean)
                .map((opt) => (
                  <span key={opt} className="option-row decision-preview-option">
                    {/* A drawn radio dot, not a real input: the preview is
                        a picture of the decider's page, not a form. */}
                    <span className="decision-preview-radio" aria-hidden="true" />
                    {opt}
                  </span>
                ))}
            </div>
            <p className="muted decision-preview-note">
              They pick one, add their name, and submit -- no account needed. You confirm the final call.
            </p>
          </div>
          <button className="btn btn-primary" type="submit">Create decision request</button>
        </AddForm>
      )}

      {showForm && stakeholders.length === 0 && (
        <StakeholderQuickAdd
          projectId={projectId}
          onAdded={(s) => {
            setStakeholders((cur) => [...cur, s]);
            setSelectedStakeholders((cur) => [...cur, s.id]);
          }}
        />
      )}

      {decisions.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <StatCards>
            <StatCard
              label="Waiting"
              value={String(decisions.filter((d) => d.status === "open").length)}
              tone={decisions.some((d) => d.status === "open") ? "warn" : undefined}
              sub="Awaiting a response"
            />
            <StatCard label="Decided" value={String(decisions.filter((d) => d.status !== "open").length)} />
          </StatCards>
        </div>
      )}

      {decisions.length === 0 ? (
        <TeachEmpty
          title="No decisions requested yet"
          body="Use New decision request above to ask for one. A decision request names who decides, what the options are, and when you need the answer, so approvals stop living in chat threads."
          article="decisions"
        />
      ) : (
        <div className="tk-work">
          <section className="tk-panel" aria-label="Decisions list">
            <div className="tk-toolbar">
              <input
                className="tk-search"
                type="search"
                placeholder="Search decisions"
                aria-label="Search decisions"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="tk-chips" role="group" aria-label="Filter decisions">
                {([["all", "All"], ["waiting", "Waiting"], ["decided", "Decided"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={`tk-chip${chip === key ? " on" : ""}`} aria-pressed={chip === key} onClick={() => setChip(key)}>{label}</button>
                ))}
              </div>
            </div>

            {visibleDecisions.length === 0 ? (
              <p className="tk-empty">
                No decisions match.{" "}
                <button type="button" className="tk-action" onClick={() => { setChip("all"); setQuery(""); }}>Clear the search and filters</button>
              </p>
            ) : (
              <ul className="tk-list">
                {visibleDecisions.map((d) => (
                  <li key={d.id} className={`tk-row${sel?.id === d.id ? " tk-row-selected" : ""}`}>
                    {/* v205: the standard register row -- title with its
                        meta line underneath inside tk-row-main, so the
                        waiting line starts at the same place on every
                        row instead of wherever the title ends. */}
                    <div className="tk-row-main">
                      <button type="button" className="tk-row-title" aria-current={sel?.id === d.id || undefined} onClick={() => { setSelId(d.id); setEditField(null); }}>
                        {d.title}
                      </button>
                      <div className="tk-row-meta">
                        {d.status === "open"
                          ? (d.recipients?.length ? `Waiting on ${d.recipients.map((r) => r.name).join(", ")}` : "Not sent to anyone yet")
                          : `Decided: ${d.chosen_option ?? ""}${d.responder_name ? ` · ${d.responder_name}` : ""}`}
                        {d.status === "open" && d.deadline ? ` · Needed by ${fmtDay(d.deadline)}` : ""}
                      </div>
                    </div>
                    <span className={`pill ${d.status === "open" ? "pill-gold" : "pill-green"}`}>
                      {d.status === "open" ? "Awaiting response" : "Decided"}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="tk-foot">
              <span className="muted">Showing {visibleDecisions.length} of {decisions.length}</span>
            </div>
          </section>

          <section className="tk-panel tk-detail" aria-label="Decision detail">
            <p className="tk-eyebrow">Decision detail</p>
            {!sel ? (
              <p className="tk-empty">Pick a decision and its details land here — every field can be changed or cleared, nothing is saved by accident.</p>
            ) : (
              <>
                {editField === "title" && sel.status === "open" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Decision title" value={dTitle} onChange={(e) => setDTitle(e.target.value)} autoFocus />
                    <button className="btn btn-primary btn-small" type="button" disabled={!dTitle.trim()} onClick={() => saveField(sel, "title")}>Save</button>
                    <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                  </div>
                ) : (
                  <h2 className="tk-detail-title">
                    {sel.title}{" "}
                    {sel.status === "open" && (
                      <button type="button" className="tk-action pencil-btn" aria-label="Edit title" title="Edit title" onClick={() => beginEdit("title", sel)}><PencilIcon /></button>
                    )}
                  </h2>
                )}
                {fieldError && editField === "title" && <p className="form-error" role="alert">{fieldError}</p>}

                {sel.status === "open" && (
                  // v160 (F-16): the panel leads with who the decision is
                  // waiting on, how long they have had it, and the
                  // needed-by date -- the facts a PM chases.
                  <p className="decision-wait">
                    {sel.recipients?.length
                      ? <>Waiting on <strong>{sel.recipients.map((r) => r.name).join(", ")}</strong> · {waitWords(sel.created_at)}</>
                      : "Not sent to anyone yet — copy the link to ask."}
                    {sel.deadline && <> · Needed by {fmtDay(sel.deadline)}</>}
                  </p>
                )}
                {/* v163, Egg 7: a first answer inside the hour earns one
                    quiet line. records are oldest first, so records[0] is
                    the answer that beat the clock. */}
                {selFast !== null && (
                  <p className="muted decision-fast">
                    Answered in {selFast} {selFast === 1 ? "minute" : "minutes"}. A record worth framing.
                  </p>
                )}

                {sel.status === "open" && (
                  <div className="decision-actions">
                    <button className="btn btn-primary" type="button" onClick={() => copyShareLink(sel)}>
                      {copiedId === sel.id ? "Copied" : "Copy link"}
                    </button>
                    {sel.recipients?.length ? (
                      <button className="btn btn-ghost" type="button" onClick={() => copyNudge(sel)}>
                        {nudgedId === sel.id ? "Nudge copied" : "Nudge"}
                      </button>
                    ) : null}
                  </div>
                )}

                {fieldRow(
                  "Status",
                  sel.status === "open" ? "Awaiting response" : "Decided",
                  null,
                  null,
                )}

                {sel.status !== "open" && fieldRow(
                  "Outcome",
                  sel.outcome_confirmed_at ? (
                    <>
                      <strong>Decided:</strong> {sel.chosen_option} · response by <strong>{sel.responder_name}</strong>
                      <br />
                      <span className="muted">Confirmed {fmtMoment(sel.outcome_confirmed_at)}</span>
                    </>
                  ) : (
                    <>
                      <strong>Decided:</strong> {sel.chosen_option} · decided by <strong>{sel.responder_name}</strong>
                      <br />
                      <span className="muted">{sel.responded_at && fmtMoment(sel.responded_at)}</span>
                    </>
                  ),
                  null,
                  null,
                )}

                {sel.status === "open" ? (
                  <>
                    {fieldRow(
                      "Send to",
                      sel.recipients?.length ? sel.recipients.map((r) => r.name).join(", ") : <span className="tk-notset">Not sent to anyone yet</span>,
                      <button type="button" className="tk-action pencil-btn" aria-label="Change who it's sent to" title="Change who it's sent to" onClick={() => beginEdit("recipients", sel)}><PencilIcon /></button>,
                      editField === "recipients" && (
                        <span className="tk-field-edit tk-field-edit-block">
                          <span className="checkbox-list">
                            {stakeholders.map((s) => (
                              <label key={s.id} className="checkbox-row">
                                <input
                                  type="checkbox"
                                  checked={dRecipients.includes(s.id)}
                                  onChange={(e) => {
                                    setDRecipients((prev) =>
                                      e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                                    );
                                  }}
                                />
                                {s.name}
                              </label>
                            ))}
                            {stakeholders.length === 0 && <span className="muted">Add stakeholders first to route this to someone.</span>}
                          </span>
                          <span className="tk-field-edit">
                            <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "recipients")}>Save</button>
                            <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                          </span>
                          {fieldError && <span className="form-error" role="alert">{fieldError}</span>}
                        </span>
                      ),
                    )}

                    {fieldRow(
                      "Owner",
                      sel.owner
                        ? `${sel.owner.name}${sel.owner.role && sel.owner.role !== sel.owner.name ? ` (${sel.owner.role})` : ""}`
                        : <span className="tk-notset">No owner</span>,
                      <button type="button" className="tk-action pencil-btn" aria-label={sel.owner ? "Change owner" : "Assign owner"} title={sel.owner ? "Change owner" : "Assign owner"} onClick={() => beginEdit("owner", sel)}><PencilIcon /></button>,
                      editField === "owner" && (
                        <span className="tk-field-edit">
                          <select aria-label="Decision owner" value={dOwner} onChange={(e) => setDOwner(e.target.value)}>
                            <option value="">No owner</option>
                            {stakeholders.map((s) => (
                              <option key={s.id} value={s.id}>{stakeholderOptionLabel(s)}</option>
                            ))}
                          </select>
                          <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "owner")}>Save</button>
                          <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                        </span>
                      ),
                    )}

                    {fieldRow(
                      "Context",
                      sel.context ? sel.context : <span className="tk-notset">No context</span>,
                      <button type="button" className="tk-action pencil-btn" aria-label={sel.context ? "Edit context" : "Add context"} title={sel.context ? "Edit context" : "Add context"} onClick={() => beginEdit("context", sel)}><PencilIcon /></button>,
                      editField === "context" && (
                        <span className="tk-field-edit tk-field-edit-block">
                          <textarea aria-label="Context" rows={3} value={dContext} onChange={(e) => setDContext(e.target.value)} />
                          <span className="tk-field-edit">
                            <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "context")}>Save</button>
                            <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                          </span>
                        </span>
                      ),
                    )}

                    {fieldRow(
                      "Options",
                      (
                        <span className="decision-options">
                          {(sel.options ?? []).map((o) => (
                            <span key={o} className="pill pill-neutral">{o}</span>
                          ))}
                        </span>
                      ),
                      <button type="button" className="tk-action pencil-btn" aria-label="Change options" title="Change options" onClick={() => beginEdit("options", sel)}><PencilIcon /></button>,
                      editField === "options" && (
                        <>
                          <span className="tk-field-edit">
                            <input aria-label="Options (comma separated)" value={dOptions} onChange={(e) => { setDOptions(e.target.value); if (fieldError) setFieldError(""); }} />
                            <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "options")}>Save</button>
                            <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                          </span>
                          <p className="tk-note">
                            An option that already has a response can't be removed or renamed -- remove that response first, or keep the option.
                          </p>
                          {fieldError && <p className="form-error" role="alert">{fieldError}</p>}
                        </>
                      ),
                    )}

                    {fieldRow(
                      "Deadline",
                      sel.deadline ? fmtDay(sel.deadline) : <span className="tk-notset">No deadline</span>,
                      <button type="button" className="tk-action pencil-btn" aria-label="Change deadline" title="Change deadline" onClick={() => beginEdit("deadline", sel)}><PencilIcon /></button>,
                      editField === "deadline" && (
                        <span className="tk-field-edit">
                          <DateField id="f-decision-panel-deadline" value={dDeadline} onChange={setDDeadline} />
                          <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "deadline")}>Save</button>
                          <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                        </span>
                      ),
                    )}

                    {fieldRow(
                      "Notes",
                      sel.notes ? sel.notes : <span className="tk-notset">No notes yet</span>,
                      <button type="button" className="tk-action pencil-btn" aria-label={sel.notes ? "Edit notes" : "Add notes"} title={sel.notes ? "Edit notes" : "Add notes"} onClick={() => beginEdit("notes", sel)}><PencilIcon /></button>,
                      (
                        <>
                          {editField === "notes" && (
                            <span className="tk-field-edit tk-field-edit-block">
                              <textarea aria-label="Notes (private)" rows={3} value={dNotes} onChange={(e) => setDNotes(e.target.value)} />
                              <span className="tk-field-edit">
                                <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "notes")}>Save</button>
                                <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                              </span>
                            </span>
                          )}
                          <p className="muted">Private — your team only. The approver never sees this.</p>
                        </>
                      ),
                    )}

                    {(sel.records ?? []).length > 0 && fieldRow(
                      "Responses",
                      `${(sel.records ?? []).length} so far`,
                      null,
                      (
                        <div className="decision-responses">
                          <p className="muted">Responses so far. Confirm one to make it the decision:</p>
                          <ul className="decision-response-list">
                            {(sel.records ?? []).map((r) => (
                              <li key={r.id}>
                                <strong>{r.chosen_option}</strong> · {r.responder_name}{" "}
                                <button className="btn-link" type="button" onClick={() => confirmResponse(sel, r.id)}>Confirm as the decision</button>{" "}
                                <button className="btn-link btn-link-danger" type="button" onClick={() => removeResponse(sel, r)}>Remove</button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ),
                    )}

                    {fieldRow(
                      "Record it yourself",
                      "Pick the final call and record it now.",
                      null,
                      (
                        <span className="tk-field-edit">
                          <select
                            id={`own-option-${sel.id}`}
                            aria-label="Your recorded option"
                            value={ownOption[sel.id] ?? sel.options[0] ?? ""}
                            onChange={(e) => setOwnOption((cur) => ({ ...cur, [sel.id]: e.target.value }))}
                          >
                            {sel.options.map((o) => (
                              <option key={o} value={o}>{o}</option>
                            ))}
                          </select>
                          <button className="btn-link" type="button" onClick={() => confirmOwnOption(sel)}>Record as the decision</button>
                        </span>
                      ),
                    )}

                    {fieldRow(
                      "Share link",
                      (
                        <input
                          className="share-url"
                          type="text"
                          readOnly
                          value={`${window.location.origin}/d/${sel.public_token}`}
                          onFocus={(e) => e.target.select()}
                          aria-label="Decision share link"
                        />
                      ),
                      <button type="button" className="tk-action" onClick={() => stopSharing(sel)}>Stop sharing</button>,
                      <p className="muted decision-share-note">
                        Anyone with this link can see the decision's title, context, and options, and the decider's name once it's decided.
                      </p>,
                    )}
                  </>
                ) : (
                  <>
                    {sel.context && fieldRow("Context", sel.context, null, null)}
                    {fieldRow(
                      "Options",
                      (
                        <span className="decision-options">
                          {(sel.options ?? []).map((o) => (
                            <span key={o} className="pill pill-neutral">{o}</span>
                          ))}
                        </span>
                      ),
                      null,
                      null,
                    )}
                    {sel.owner && fieldRow(
                      "Owner",
                      `${sel.owner.name}${sel.owner.role && sel.owner.role !== sel.owner.name ? ` (${sel.owner.role})` : ""}`,
                      null,
                      null,
                    )}

                    {fieldRow(
                      "Notes",
                      sel.notes ? sel.notes : <span className="tk-notset">No notes yet</span>,
                      <button type="button" className="tk-action pencil-btn" aria-label={sel.notes ? "Edit notes" : "Add notes"} title={sel.notes ? "Edit notes" : "Add notes"} onClick={() => beginEdit("notes", sel)}><PencilIcon /></button>,
                      (
                        <>
                          {editField === "notes" && (
                            <span className="tk-field-edit tk-field-edit-block">
                              <textarea aria-label="Notes (private)" rows={3} value={dNotes} onChange={(e) => setDNotes(e.target.value)} />
                              <span className="tk-field-edit">
                                <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "notes")}>Save</button>
                                <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                              </span>
                            </span>
                          )}
                          <p className="muted">Private — your team only. The approver never sees this.</p>
                        </>
                      ),
                    )}

                    {fieldRow(
                      "Reopen",
                      "Accept responses again at the same link. The confirmed outcome is cleared.",
                      <button type="button" className="tk-action" onClick={() => reopenDecision(sel)}>Reopen decision</button>,
                      null,
                    )}
                  </>
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeDecision(sel)}>Delete decision</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {undo && (
        <div className="tk-undo" role="status">
          <span>“{undo.label}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setUndo(null); if (undoTimer.current) window.clearTimeout(undoTimer.current); }}>&times;</button>
        </div>
      )}
    </section>
  );
}
const CR_STATUS_LABEL: Record<ChangeRequest["status"], string> = {
  proposed: "Proposed",
  approved: "Approved",
  rejected: "Rejected",
  implemented: "Implemented",
};

function fmtSignedMoney(n: number | null): string {
  if (n === null || n === undefined) return "--";
  const sign = n > 0 ? "+" : n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toLocaleString()}`;
}

function fmtSignedDays(n: number | null): string {
  if (n === null || n === undefined) return "--";
  const sign = n > 0 ? "+" : n < 0 ? "-" : "";
  return `${sign}${Math.abs(n)}d`;
}

function ChangeRequestsTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const { user } = useAuth();
  const [items, setItems] = useState<ChangeRequest[]>([]);
  const [ccbEnabled, setCcbEnabled] = useState(false);
  const [reviewers, setReviewers] = useState<ProjectMember[]>([]);
  const [isReviewer, setIsReviewer] = useState(false);
  const [signingId, setSigningId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [reason, setReason] = useState("");
  const [scheduleImpactDays, setScheduleImpactDays] = useState("");
  const [budgetImpact, setBudgetImpact] = useState("");
  const [requestedBy, setRequestedBy] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusError, setStatusError] = useState("");
  // v193 (Phase 5): the panel-template state -- search + chips over
  // one list, the selected request in the detail panel, per-field
  // editors, and delete with the 10-second Undo.
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | ChangeRequest["status"]>("all");
  const [selId, setSelId] = useState<string | null>(null);
  const [editField, setEditField] = useState<null | "title" | "description" | "reason" | "requestedby" | "decidedby" | "schedule" | "budget">(null);
  const [statusEditing, setStatusEditing] = useState(false);
  const [dTitle, setDTitle] = useState("");
  const [dText, setDText] = useState("");
  const [dNum, setDNum] = useState("");
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);

  async function load() {
    const [{ changeRequests }, { project }, { members }] = await Promise.all([
      api.listChangeRequests(projectId),
      api.getProject(projectId),
      api.listMembers(projectId),
    ]);
    setItems(changeRequests);
    setCcbEnabled(!!project.ccb_enabled);
    const boardMembers = members.filter((m) => m.is_ccb_reviewer);
    setReviewers(boardMembers);
    setIsReviewer(project.is_owner || boardMembers.some((m) => m.email === user?.email));
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  async function signOff(id: string) {
    setSigningId(id);
    try {
      await api.signChangeRequest(id);
      await load();
    } finally {
      setSigningId(null);
    }
  }

  async function addChangeRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    try {
      await api.createChangeRequest(
        projectId, title.trim(), description || undefined, reason || undefined,
        scheduleImpactDays ? Number(scheduleImpactDays) : undefined,
        budgetImpact ? Number(budgetImpact) : undefined,
        requestedBy || undefined
      );
      setTitle("");
      setDescription("");
      setReason("");
      setScheduleImpactDays("");
      setBudgetImpact("");
      setRequestedBy("");
      announce("Change request added.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't log that change request.");
    }
  }

  async function setStatus(id: string, status: ChangeRequest["status"]) {
    setStatusError("");
    try {
      await api.updateChangeRequest(id, { status });
      load();
    } catch (err: any) {
      setStatusError(err.message || "Couldn't update status.");
    }
  }

  // v193: per-field saves from the panel. Description, reason,
  // requested-by, decided-by, and both impacts clear with an explicit
  // null (change-requests.mts is set-or-clear for them as of v193).
  function beginEdit(field: NonNullable<typeof editField>, c: ChangeRequest) {
    if (field === "title") setDTitle(c.title);
    if (field === "description") setDText(c.description || "");
    if (field === "reason") setDText(c.reason || "");
    if (field === "requestedby") setDText(c.requested_by || "");
    if (field === "decidedby") setDText(c.decided_by || "");
    if (field === "schedule") setDNum(c.schedule_impact_days === null || c.schedule_impact_days === undefined ? "" : String(c.schedule_impact_days));
    if (field === "budget") setDNum(c.budget_impact === null || c.budget_impact === undefined ? "" : String(c.budget_impact));
    setEditField(editField === field ? null : field);
  }

  async function saveField(c: ChangeRequest, field: NonNullable<typeof editField>) {
    try {
      if (field === "title") {
        if (!dTitle.trim()) return;
        await api.updateChangeRequest(c.id, { title: dTitle.trim() });
      } else if (field === "description") {
        await api.updateChangeRequest(c.id, { description: dText.trim() || null });
      } else if (field === "reason") {
        await api.updateChangeRequest(c.id, { reason: dText.trim() || null });
      } else if (field === "requestedby") {
        await api.updateChangeRequest(c.id, { requested_by: dText.trim() || null });
      } else if (field === "decidedby") {
        await api.updateChangeRequest(c.id, { decided_by: dText.trim() || null });
      } else if (field === "schedule") {
        await api.updateChangeRequest(c.id, { schedule_impact_days: dNum.trim() === "" ? null : Number(dNum) });
      } else if (field === "budget") {
        await api.updateChangeRequest(c.id, { budget_impact: dNum.trim() === "" ? null : Number(dNum) });
      }
      setEditField(null);
      announce("Change request updated.");
      noteProjectChanged(projectId);
      load();
    } catch {
      setError("Could not save that change. Try again.");
    }
  }

  // v193: delete is immediate, with the 10-second Undo (the app-wide
  // standard from Phase 4).
  async function removeChangeRequest(c: ChangeRequest) {
    try {
      await api.deleteChangeRequest(c.id);
    } catch {
      setError("Could not delete that change request. Try again.");
      return;
    }
    setItems((cur) => cur.filter((x) => x.id !== c.id));
    if (selId === c.id) setSelId(null);
    setUndo({ id: c.id, label: c.title });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 10000);
    announce("Deleted.");
  }

  async function undoDelete() {
    if (!undo) return;
    const target = undo;
    setUndo(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    try {
      await api.restoreChangeRequest(target.id);
      announce("Restored.");
      load();
    } catch {
      setError("Could not restore that change request. It is still in Trash.");
    }
  }

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
      </div>
    );
  }

  function textEditor(c: ChangeRequest, field: "description" | "reason" | "requestedby" | "decidedby", label: string, block: boolean) {
    if (editField !== field) return null;
    const input = block ? (
      <textarea aria-label={label} rows={3} value={dText} onChange={(e) => setDText(e.target.value)} />
    ) : (
      <input aria-label={label} value={dText} onChange={(e) => setDText(e.target.value)} />
    );
    return (
      <span className={block ? "tk-field-edit tk-field-edit-block" : "tk-field-edit"}>
        {input}
        <span className="tk-field-edit">
          <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(c, field)}>Save</button>
          <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
        </span>
      </span>
    );
  }

  function numEditor(c: ChangeRequest, field: "schedule" | "budget", label: string) {
    if (editField !== field) return null;
    return (
      <span className="tk-field-edit">
        <input aria-label={label} type="number" value={dNum} onChange={(e) => setDNum(e.target.value)} />
        <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(c, field)}>Save</button>
        <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
      </span>
    );
  }

  const proposed = items.filter((c) => c.status === "proposed");
  const approved = items.filter((c) => c.status === "approved");
  const rejected = items.filter((c) => c.status === "rejected");
  const implemented = items.filter((c) => c.status === "implemented");
  const q = query.trim().toLowerCase();
  const visible = items.filter((c) =>
    (chip === "all" || c.status === chip) &&
    (!q || c.title.toLowerCase().includes(q) || (c.description || "").toLowerCase().includes(q) || (c.reason || "").toLowerCase().includes(q) || (c.requested_by || "").toLowerCase().includes(q))
  );
  const sel = items.find((c) => c.id === selId) ?? visible[0] ?? null;

  const headline = `${items.length} change request${items.length === 1 ? "" : "s"}${proposed.length > 0 ? `, ${proposed.length} proposed` : ""}`;
  const subParts: string[] = [];
  if (proposed.length > 0) subParts.push(`${proposed.length} awaiting a decision`);
  if (approved.length > 0) subParts.push(`${approved.length} approved`);
  if (rejected.length > 0) subParts.push(`${rejected.length} rejected`);
  if (implemented.length > 0) subParts.push(`${implemented.length} implemented`);
  if (items.length > 0 && proposed.length === 0) subParts.push("nothing awaiting a decision");

  const statusPill = (s: ChangeRequest["status"]) =>
    s === "approved" ? "pill pill-green" : s === "rejected" ? "pill pill-red" : s === "implemented" ? "pill pill-navy" : "pill pill-gold";
  const canSign = (c: ChangeRequest) =>
    ccbEnabled && reviewers.length > 0 && c.ccb_approvals.length < reviewers.length && isReviewer && !c.ccb_approvals.some((a) => a.email === user?.email);

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <section className="tk-panel">
      <p className="tk-eyebrow">{projectName} · Track · Change requests</p>
      <h1 className="tk-headline">{headline}</h1>
      {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
      <p className="muted" style={{ marginBottom: 16, maxWidth: 640 }}>
        Scope changes worth a paper trail -- what's changing, why, who asked for it, and what it
        does to schedule and budget.
      </p>
      <HowItWorks label="How change requests work" article="change-requests">
        The assessment is the point: writing down the schedule and budget effect before approval turns a casual yes into an informed one, and the record stays whether the answer is yes or no.
      </HowItWorks>

      {items.length > 0 && (
        <StatCards>
          <StatCard label="Proposed" value={String(items.filter((c) => c.status === "proposed").length)} />
          <StatCard label="Approved" value={String(items.filter((c) => c.status === "approved").length)} />
          <StatCard label="Implemented" value={String(items.filter((c) => c.status === "implemented").length)} />
        </StatCards>
      )}

      <QuickAddForm
        storageKey="change-requests"
        hasRows={items.length > 0}
        startExpanded={false}
        onSubmit={addChangeRequest}
        quick={
          <>
            <label htmlFor="f-projecthome-5549" className="sr-only">Change request</label>
            <input className="quick-add-title" aria-required="true" id="f-projecthome-5549" placeholder="What's changing?" value={title} onChange={(e) => setTitle(e.target.value)} />
            <input className="quick-add-num" aria-label="Schedule impact (days)"
              type="number" placeholder="Schedule impact (days)"
              value={scheduleImpactDays} onChange={(e) => setScheduleImpactDays(e.target.value)}
            />
            <input className="quick-add-num" aria-label="Budget impact ($)"
              type="number" placeholder="Budget impact ($)"
              value={budgetImpact} onChange={(e) => setBudgetImpact(e.target.value)}
            />
            <button className="btn btn-primary">Log change request</button>
          </>
        }
        more={
          <>
            <label htmlFor="f-projecthome-5551">Description (optional)</label>
            <textarea id="f-projecthome-5551" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
            <label htmlFor="f-projecthome-5553">Reason (optional)</label>
            <textarea id="f-projecthome-5553" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
            <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
              <input aria-label="Requested by (optional)" placeholder="Requested by (optional)" value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} />
            </div>
          </>
        }
      />
      {error && <p className="form-error">{error}</p>}
      {statusError && <p className="form-error">{statusError}</p>}

      {items.length === 0 ? (
        <TeachEmpty title="No change requests logged yet" body="Add one above if scope shifts. A change request records what is changing, why, who asked for it, and what it does to schedule and budget." article="change-requests" />
      ) : (
        <div className="tk-work">
          <section className="tk-panel" aria-label="Change requests">
            <div className="tk-toolbar">
              <input
                className="tk-search"
                type="search"
                placeholder="Search change requests"
                aria-label="Search change requests"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="tk-chips" role="group" aria-label="Filter change requests">
                {([["all", "All"], ["proposed", "Proposed"], ["approved", "Approved"], ["rejected", "Rejected"], ["implemented", "Implemented"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={`tk-chip${chip === key ? " on" : ""}`} aria-pressed={chip === key} onClick={() => setChip(key)}>{label}</button>
                ))}
              </div>
            </div>

            {visible.length === 0 ? (
              <p className="tk-empty">
                No change requests match.{" "}
                <button type="button" className="tk-action" onClick={() => { setChip("all"); setQuery(""); }}>Clear the search and filters</button>
              </p>
            ) : (
              <ul className="tk-list">
                {visible.map((c) => (
                  <li
                    key={c.id}
                    className={`tk-row${sel?.id === c.id ? " tk-row-selected" : ""}`}
                  >
                    <button type="button" className="tk-row-title" aria-current={sel?.id === c.id || undefined} onClick={() => { setSelId(c.id); setEditField(null); }}>
                      {c.title}
                    </button>
                    <span className="tk-row-meta">
                      {c.requested_by ? `Requested by ${c.requested_by}` : "No requester"}
                      {c.reason ? ` · ${c.reason}` : ""}
                      {c.decided_by ? ` · Decided by ${c.decided_by}` : ""}
                      {c.schedule_impact_days !== null && c.schedule_impact_days !== undefined ? ` · Schedule ${fmtSignedDays(c.schedule_impact_days)}` : ""}
                      {c.budget_impact !== null && c.budget_impact !== undefined ? ` · Budget ${fmtSignedMoney(c.budget_impact)}` : ""}
                    </span>
                    <span className={statusPill(c.status)}>{CR_STATUS_LABEL[c.status]}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="tk-foot">
              <span className="muted">Showing {visible.length} of {items.length}</span>
            </div>
          </section>

          <section className="tk-panel tk-detail" aria-label="Change request detail">
            <p className="tk-eyebrow">Change request detail</p>
            {!sel ? (
              <p className="tk-empty">Pick a change request and its details land here — every field can be changed or cleared, nothing is saved by accident.</p>
            ) : (
              <>
                {editField === "title" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Change request title" value={dTitle} onChange={(e) => setDTitle(e.target.value)} autoFocus />
                    <button className="btn btn-primary btn-small" type="button" disabled={!dTitle.trim()} onClick={() => saveField(sel, "title")}>Save</button>
                    <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                  </div>
                ) : (
                  <h2 className="tk-detail-title">
                    {sel.title}{" "}
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit title" title="Edit title" onClick={() => beginEdit("title", sel)}><PencilIcon /></button>
                  </h2>
                )}

                {fieldRow(
                  "Status",
                  CR_STATUS_LABEL[sel.status],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change status" title="Change status" onClick={() => setStatusEditing(!statusEditing)}><PencilIcon /></button>,
                  statusEditing && (
                    <select aria-label="Status" className={`status-select status-select-${sel.status}`} value={sel.status} onChange={async (e) => { await setStatus(sel.id, e.target.value as ChangeRequest["status"]); setStatusEditing(false); }}>
                      {Object.entries(CR_STATUS_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ),
                )}

                {ccbEnabled && fieldRow(
                  "Change control board",
                  `${sel.ccb_approvals.length} of ${reviewers.length} signed`,
                  canSign(sel) ? (
                    <button type="button" className="tk-action" disabled={signingId === sel.id} onClick={() => signOff(sel.id)}>{signingId === sel.id ? "Signing..." : "Sign off"}</button>
                  ) : null,
                  null,
                )}

                {fieldRow(
                  "Requested by",
                  sel.requested_by ? sel.requested_by : <span className="tk-notset">No requester</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.requested_by ? "Change requested by" : "Add requested by"} title={sel.requested_by ? "Change requested by" : "Add requested by"} onClick={() => beginEdit("requestedby", sel)}><PencilIcon /></button>,
                  textEditor(sel, "requestedby", "Requested by", false),
                )}

                {fieldRow(
                  "Description",
                  sel.description ? sel.description : <span className="tk-notset">No description</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.description ? "Edit description" : "Add description"} title={sel.description ? "Edit description" : "Add description"} onClick={() => beginEdit("description", sel)}><PencilIcon /></button>,
                  textEditor(sel, "description", "Description", true),
                )}

                {fieldRow(
                  "Reason",
                  sel.reason ? sel.reason : <span className="tk-notset">No reason given</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.reason ? "Edit reason" : "Add reason"} title={sel.reason ? "Edit reason" : "Add reason"} onClick={() => beginEdit("reason", sel)}><PencilIcon /></button>,
                  textEditor(sel, "reason", "Reason", true),
                )}

                {fieldRow(
                  "Schedule impact",
                  sel.schedule_impact_days !== null && sel.schedule_impact_days !== undefined ? fmtSignedDays(sel.schedule_impact_days) : <span className="tk-notset">Not recorded</span>,
                  <button type="button" className="tk-action" onClick={() => beginEdit("schedule", sel)}>{sel.schedule_impact_days !== null && sel.schedule_impact_days !== undefined ? "Change" : "Record"}</button>,
                  numEditor(sel, "schedule", "Schedule impact (days)"),
                )}

                {fieldRow(
                  "Budget impact",
                  sel.budget_impact !== null && sel.budget_impact !== undefined ? fmtSignedMoney(sel.budget_impact) : <span className="tk-notset">Not recorded</span>,
                  <button type="button" className="tk-action" onClick={() => beginEdit("budget", sel)}>{sel.budget_impact !== null && sel.budget_impact !== undefined ? "Change" : "Record"}</button>,
                  numEditor(sel, "budget", "Budget impact ($)"),
                )}

                {fieldRow(
                  "Decided by",
                  sel.decided_by ? sel.decided_by : <span className="tk-notset">Not decided yet</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.decided_by ? "Change decided by" : "Add decided by"} title={sel.decided_by ? "Change decided by" : "Add decided by"} onClick={() => beginEdit("decidedby", sel)}><PencilIcon /></button>,
                  textEditor(sel, "decidedby", "Decided by", false),
                )}

                {fieldRow(
                  "Logged",
                  fmtMoment(sel.created_at, null, { dayOnly: true }),
                  null,
                  null,
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeChangeRequest(sel)}>Delete change request</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {undo && (
        <div className="tk-undo" role="status">
          <span>“{undo.label}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setUndo(null); if (undoTimer.current) window.clearTimeout(undoTimer.current); }}>&times;</button>
        </div>
      )}
    </section>
  );
}
type WorkloadRow = {
  owner: string;
  open: number;
  blocked: number;
  overdue: number;
  capacity: CapacityLevel;
};

function computeWorkload(tasks: Task[]): WorkloadRow[] {
  const todayStr = todayKeyInZone();
  const byOwner = new Map<string, Omit<WorkloadRow, "capacity">>();
  let unassigned: Omit<WorkloadRow, "capacity"> | null = null;

  for (const t of tasks) {
    if (t.status === "done") continue; // capacity is about what's still on someone's plate
    const key = (t.owner_name || "").trim();
    let row: Omit<WorkloadRow, "capacity">;
    if (!key) {
      unassigned = unassigned || { owner: "Unassigned", open: 0, blocked: 0, overdue: 0 };
      row = unassigned;
    } else {
      row = byOwner.get(key) || { owner: key, open: 0, blocked: 0, overdue: 0 };
      byOwner.set(key, row);
    }
    row.open += 1;
    if (t.status === "blocked") row.blocked += 1;
    if (t.due_date && t.due_date.slice(0, 10) < todayStr) row.overdue += 1;
  }

  const withCapacity = (r: Omit<WorkloadRow, "capacity">): WorkloadRow => ({
    ...r,
    capacity: capacityLevel(r.open, r.blocked, r.overdue),
  });

  const rows = [...byOwner.values()].map(withCapacity).sort((a, b) => {
    const order: Record<CapacityLevel, number> = { overloaded: 0, busy: 1, ok: 2 };
    if (order[a.capacity] !== order[b.capacity]) return order[a.capacity] - order[b.capacity];
    return b.open - a.open;
  });
  return unassigned ? [...rows, withCapacity(unassigned)] : rows;
}

// v161: the "Clear example data" settings card. Renders only while the
// project still contains seeded example rows (the status endpoint matches
// them by title + creation window server-side), so ordinary projects never
// see it. Clearing soft-deletes the rows -- they land in Trash like any
// other delete and can be restored.
function ExampleDataCard({ projectId }: { projectId: string }) {
  const confirmDialog = useConfirm();
  const [status, setStatus] = useState<{ hasExampleData: boolean; counts: ExampleDataCounts } | null>(null);
  const [clearing, setClearing] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let live = true;
    api
      .getExampleDataStatus(projectId)
      .then((s) => {
        if (live) setStatus(s);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [projectId]);

  if (message) {
    return (
      <div className="settings-card">
        <p className="settings-card-label">Example data</p>
        <p className="muted" style={{ marginBottom: 0 }}>{message}</p>
      </div>
    );
  }
  if (!status?.hasExampleData) return null;

  const c = status.counts;
  const parts: string[] = [];
  if (c.tasks) parts.push(`${c.tasks} ${c.tasks === 1 ? "task" : "tasks"}`);
  if (c.roadmapItems) parts.push(`${c.roadmapItems} roadmap ${c.roadmapItems === 1 ? "item" : "items"}`);
  if (c.issues) parts.push(`${c.issues} ${c.issues === 1 ? "issue" : "issues"}`);
  if (c.risks) parts.push(`${c.risks} ${c.risks === 1 ? "risk" : "risks"}`);
  if (c.assumptions) parts.push(`${c.assumptions} ${c.assumptions === 1 ? "assumption" : "assumptions"}`);
  if (c.dependencies) parts.push(`${c.dependencies} ${c.dependencies === 1 ? "dependency" : "dependencies"}`);
  if (c.stakeholders) parts.push(`${c.stakeholders} ${c.stakeholders === 1 ? "stakeholder" : "stakeholders"}`);
  const summary = parts.join(", ");

  async function clear() {
    const ok = await confirmDialog(
      `Remove the example data (${summary}) from this project? Anything you added yourself stays, and the example items can be restored from Trash.`
    );
    if (!ok) return;
    setClearing(true);
    try {
      const { cleared } = await api.clearExampleData(projectId);
      noteProjectChanged(projectId);
      setMessage(`Cleared ${cleared.total} example ${cleared.total === 1 ? "item" : "items"}. They're in Trash if you need any of them back.`);
    } catch {
      setMessage("Couldn't clear the example data just now. Try again in a moment.");
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="settings-card">
      <p className="settings-card-label">Example data</p>
      <p className="muted" style={{ marginBottom: 12 }}>
        This project still has the sample content it started with ({summary}). Clear it once you're working
        with your own -- anything you've added or renamed stays.
      </p>
      <button className="btn" type="button" onClick={clear} disabled={clearing}>
        {clearing ? "Clearing..." : "Clear example data"}
      </button>
    </div>
  );
}

function TeamTab({ projectId, isOwner, onSetupChange }: { projectId: string; isOwner: boolean; onSetupChange: (patch: Partial<Project>) => void }) {
  const confirmDialog = useConfirm();
  const navigate = useNavigate();
  const { user } = useAuth();
  // (Panel C reads the owner from the derived people payload now.)
  const [projectPeople, setProjectPeople] = useState<import("../lib/api").ProjectPeoplePayload | null>(null);
  const [wsEmail, setWsEmail] = useState("");
  const [wsInviteMsg, setWsInviteMsg] = useState("");
  const [wsInviteError, setWsInviteError] = useState("");
  const [teamDisplayName, setTeamDisplayName] = useState("");
  const [savingSetup, setSavingSetup] = useState(false);
  const [setupError, setSetupError] = useState("");
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [workload, setWorkload] = useState<WorkloadRow[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ccbError, setCcbError] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState("");
  const [nameSaved, setNameSaved] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function load() {
    const [{ owner, members }, { tasks }, { project }] = await Promise.all([
      api.listMembers(projectId),
      api.listTasks(projectId),
      api.getProject(projectId),
    ]);
    // R6 (Panel C): the derived "People on this project" truth list.
    api.getProjectPeople(projectId).then(async (pp) => {
      setProjectPeople(pp);
      if (pp.workspace && pp.viewerIsWorkspaceAdmin) {
        const team = await api.getPeople(pp.workspace.id).catch(() => null);
        if (team) setTeamDisplayName(team.workspace.displayName);
      }
    }).catch(() => setProjectPeople(null));
    void owner;
    setMembers(members);
    setWorkload(computeWorkload(tasks));
    setProject(project);
    setNameDraft(project.name);
    setLoading(false);
  }

  async function saveName() {
    if (!nameDraft.trim()) {
      setNameError("Project name can't be empty.");
      return;
    }
    setSavingName(true);
    setNameError("");
    setNameSaved(false);
    try {
      await api.updateProject(projectId, { name: nameDraft.trim() });
      setNameSaved(true);
      window.location.reload();
    } catch (err: any) {
      setNameError(err.message || "Failed to rename project.");
    } finally {
      setSavingName(false);
    }
  }

  async function deleteProject() {
    if (!project) return;
    if (!(await confirmDialog(`Delete "${project.name}"? Everything in it -- tasks, decisions, meetings, everything -- goes with it. You can restore the project from the Projects page's Recently deleted section.`))) {
      return;
    }
    setDeleting(true);
    try {
      await api.deleteProject(projectId);
      navigate("/app/projects");
    } catch (err: any) {
      setDeleting(false);
      setError(err.message || "Failed to delete project.");
    }
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  async function toggleCcbEnabled() {
    if (!project) return;
    const next = !project.ccb_enabled;
    setProject({ ...project, ccb_enabled: next });
    setCcbError("");
    try {
      await api.updateProject(projectId, { ccb_enabled: next });
    } catch (err: any) {
      setProject({ ...project, ccb_enabled: !next });
      setCcbError(err.message || "Failed to update.");
    }
  }

  async function saveSetup(patch: { size?: ProjectSize; approach?: ProjectApproach; show_all_tabs?: boolean; stage_gates?: boolean }) {
    if (!project) return;
    const before = project;
    setProject({ ...project, ...patch });
    setSavingSetup(true);
    setSetupError("");
    try {
      await api.updateProject(projectId, patch);
      onSetupChange(patch);
    } catch (err: any) {
      setProject(before);
      setSetupError(err.message || "Couldn't save the setup.");
    } finally {
      setSavingSetup(false);
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setError(null);
    try {
      await api.inviteMember(projectId, email.trim());
      noteProjectActivity(projectId, "invite");
      setEmail("");
      load();
    } catch (err: any) {
      setError(err.message || "Could not send invite.");
    }
  }

  async function inviteToWorkspace(e: React.FormEvent) {
    e.preventDefault();
    const workspaceId = projectPeople?.workspace?.id ?? projectPeople?.project.workspaceId;
    if (!workspaceId || !wsEmail.trim()) return;
    setWsInviteError("");
    setWsInviteMsg("");
    try {
      const result = await api.inviteToWorkspace(workspaceId, wsEmail.trim());
      const { track } = await import("../lib/analytics");
      track("teammate_invited", { surface: "workspace" });
      setWsInviteMsg(result.toast);
      setWsEmail("");
      load();
    } catch (err: any) {
      setWsInviteError(err.message || "Could not send the invitation.");
    }
  }

  async function toggleReviewerRow(row: import("../lib/api").ProjectPeoplePayload["people"][number]) {
    if (!row.legacyRowId) return;
    await api.setCcbReviewer(projectId, row.legacyRowId, !row.isCcbReviewer);
    load();
  }

  async function remove(m: ProjectMember, isSelf: boolean) {
    if (!(await confirmDialog(isSelf ? "Leave this project?" : `Remove ${m.email} from this project?`))) return;
    await api.removeMember(projectId, m.id);
    load();
  }

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <div className="settings-max">
      {isOwner && (
        <div className="settings-card">
          <p className="settings-card-label">Project</p>
          <label>Project name</label>
          <div className="inline-form" style={{ marginBottom: 0 }}>
            <input aria-label="Project name" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
            <button className="btn btn-primary" type="button" onClick={saveName} disabled={savingName}>
              {savingName ? "Saving..." : "Save"}
            </button>
          </div>
          {nameSaved && <p style={{ color: "var(--success)", fontSize: 13, marginTop: 6 }}>Saved.</p>}
          {nameError && <p className="form-error">{nameError}</p>}
        </div>
      )}

      {isOwner && project && (
        <div className="settings-card">
          <p className="settings-card-label">Project setup</p>
          <ProjectSetupPicker
            size={project.size ?? "full"}
            approach={project.approach ?? "hybrid"}
            disabled={savingSetup}
            onChange={(next) => saveSetup(next)}
          />
          <label className="checkbox-row" style={{ marginTop: 10 }}>
            <input
              type="checkbox"
              checked={project.show_all_tabs ?? false}
              disabled={savingSetup}
              onChange={(e) => saveSetup({ show_all_tabs: e.target.checked })}
            />
            Show all sections, whatever the size
          </label>
          <label className="checkbox-row" style={{ marginTop: 10 }}>
            <input
              type="checkbox"
              checked={project.stage_gates ?? false}
              disabled={savingSetup}
              onChange={(e) => saveSetup({ stage_gates: e.target.checked })}
            />
            Offer a sponsor approval when the stage moves forward
          </label>
          {setupError && <p className="form-error">{setupError}</p>}
        </div>
      )}

      {isOwner && project && (
        <EscalationSettings
          projectId={projectId}
          tolerances={project.tolerances}
          onSaved={(tolerances) => {
            setProject((p) => (p ? { ...p, tolerances } : p));
            onSetupChange({ tolerances });
          }}
        />
      )}

      <div className="settings-card">
        <p className="settings-card-label">People on this project</p>
        <p className="muted" style={{ marginBottom: 16 }}>
          Everyone who can see and work on this project: your team, plus anyone added to this project only.
        </p>

        {(projectPeople?.people ?? []).map((person) => {
          const legacy = person.legacyRowId ? members.find((m) => m.id === person.legacyRowId) : undefined;
          const isSelf = person.userId === user?.id;
          return (
            <div className="member-row" key={person.key}>
              <div className="member-avatar" style={{ background: avatarColor(person.email ?? person.name) }}>{initials(person.email ?? person.name)}</div>
              <div className="member-info">
                <div className="member-name">{person.name}{isSelf && " (you)"}</div>
                <div className="member-email">{person.marker}</div>
              </div>
              {project?.ccb_enabled && person.legacyRowId && (
                isOwner ? (
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--slate)", marginLeft: 10, cursor: "pointer" }}>
                    <input type="checkbox" checked={person.isCcbReviewer} onChange={() => toggleReviewerRow(person)} />
                    CCB reviewer
                  </label>
                ) : person.isCcbReviewer ? (
                  <span className="role-pill" style={{ marginLeft: 10 }}>CCB reviewer</span>
                ) : null
              )}
              {legacy && (isOwner || isSelf) && (
                <button className="btn-link btn-link-danger" type="button" onClick={() => remove(legacy, isSelf)} style={{ marginLeft: 10 }}>
                  {isSelf ? "Leave" : "Remove"}
                </button>
              )}
            </div>
          );
        })}
        {projectPeople && projectPeople.people.length <= 1 && (
          <p className="muted" style={{ marginTop: 10 }}>No one else has access yet. Invite your team below.</p>
        )}

        {projectPeople?.viewerIsWorkspaceAdmin && projectPeople.workspace && (
          <form className="inline-form" onSubmit={inviteToWorkspace} style={{ marginTop: 16, marginBottom: 0 }}>
            <input aria-label="Teammate email for your workspace"
              type="email"
              placeholder="teammate@company.com"
              value={wsEmail}
              onChange={(e) => setWsEmail(e.target.value)}
            />
            <button className="btn btn-primary">Invite to your workspace</button>
          </form>
        )}
        {projectPeople?.viewerIsWorkspaceAdmin && projectPeople.workspace && (
          <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            They will see only your team's name{teamDisplayName ? ` (${teamDisplayName})` : ""} and your name ({user?.display_name || user?.email}). No project names, nothing from inside your projects.
          </p>
        )}
        {wsInviteMsg && <p style={{ color: "var(--success)", fontSize: 13, marginTop: 6 }}>{wsInviteMsg}</p>}
        {wsInviteError && <p className="muted" style={{ color: "var(--red)", marginTop: 8 }}>{wsInviteError}</p>}

        {isOwner && (
          <>
            <form className="inline-form" onSubmit={invite} style={{ marginTop: 16, marginBottom: 0 }}>
              <input aria-label="Teammate email"
                type="email"
                placeholder="teammate@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button className="btn">Add to this project only</button>
            </form>
            <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
              They're added to this project right away, as today — no invitation step.
            </p>
          </>
        )}
        {error && <p className="muted" style={{ color: "var(--red)", marginTop: 8 }}>{error}</p>}
        {projectPeople?.workspace && (
          <p style={{ marginTop: 14, marginBottom: 0 }}>
            <a href={`/app/people?workspaceId=${projectPeople.workspace.id}`}>Manage your team in People →</a>
          </p>
        )}
      </div>

      <div className="settings-card">
        <p className="settings-card-label">Change Control Board</p>
        <p className="muted" style={{ marginBottom: 12 }}>
          Not every project needs one. Turn this on if scope changes here go through a formal review
          board -- change requests will then need sign-off from every reviewer below before they can
          move to approved.
        </p>
        {isOwner ? (
          <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
            <input type="checkbox" checked={!!project?.ccb_enabled} onChange={toggleCcbEnabled} />
            This project uses a Change Control Board
          </label>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {project?.ccb_enabled ? "Enabled by the project owner." : "Not enabled for this project."}
          </p>
        )}
        {project?.ccb_enabled && (
          <p className="muted" style={{ marginTop: 10, marginBottom: 0, fontSize: 13 }}>
            {isOwner
              ? "Check \"CCB reviewer\" next to any member above to add them to the board."
              : "Reviewers are marked \u201cCCB reviewer\u201d above."}
          </p>
        )}
        {ccbError && <p className="form-error">{ccbError}</p>}
      </div>

      <div className="settings-card">
        <p className="settings-card-label">Workload</p>
        <p className="muted" style={{ marginBottom: 12, fontSize: 13 }}>
          Grouped by the Owner field on each open task -- as clean as what's typed in, not tied to accounts.
          Capacity is a lightweight signal from open, blocked, and overdue counts, not hours -- overloaded
          means someone's plate looks heavier than what they can realistically move this week.
        </p>
        <ul className="rg-list rg-compact" aria-label="Workload by owner">
          {workload.map((w) => (
            <RegisterRow
              key={w.owner}
              title={w.owner}
              meta={`${w.open} open ${w.open === 1 ? "task" : "tasks"}${w.blocked > 0 ? ` \u00b7 ${w.blocked} blocked` : ""}`}
              pill={<span className={`pill ${CAPACITY_PILL[w.capacity]}`}>{CAPACITY_LABEL[w.capacity]}</span>}
              flag={w.overdue > 0 ? { text: `${w.overdue} overdue`, bad: true } : null}
            />
          ))}
        </ul>
        {workload.length === 0 && (
          <RegisterEmpty>No open tasks to show workload for.</RegisterEmpty>
        )}
      </div>

      {isOwner && <ExampleDataCard projectId={projectId} />}

      {isOwner && (
        <div className="settings-card danger-zone">
          <p className="settings-card-label">Danger zone</p>
          <p className="muted" style={{ marginBottom: 12 }}>
            Deleting a project removes it from your Dashboard and everyone's access, along with every
            task, decision, meeting, and everything else in it. It's a soft delete -- you can restore it
            from the Dashboard's Recently deleted section any time after.
          </p>
          <button className="btn btn-danger" type="button" onClick={deleteProject} disabled={deleting}>
            {deleting ? "Deleting..." : "Delete project"}
          </button>
        </div>
      )}
    </div>
  );
}

const CLOSURE_CHECKLIST_ITEMS: { key: string; label: string }[] = [
  { key: "finalLessons", label: "Final lessons learned captured" },
  { key: "openItemsResolved", label: "Outstanding risks and issues resolved or explicitly accepted" },
  { key: "budgetReconciled", label: "Budget reconciled against actuals" },
  { key: "stakeholderSignoff", label: "Stakeholder sign-off obtained" },
  { key: "documentsArchived", label: "Documents archived or handed off" },
];

function ClosureTab({ projectId }: { projectId: string }) {
  const confirmDialog = useConfirm();
  // v163: Egg 9 (Closed properly) rides the Delight toggle.
  const { enabled: delight } = useDelight();
  const [project, setProject] = useState<Project | null>(null);
  const [openRisks, setOpenRisks] = useState(0);
  const [openIssues, setOpenIssues] = useState(0);
  const [checklist, setChecklist] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState("");
  const [approval, setApproval] = useState<CharterApproval | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function load() {
    const [{ project }, { risks }, { issues }] = await Promise.all([
      api.getProject(projectId),
      api.listRisks(projectId),
      api.listIssues(projectId),
    ]);
    setProject(project);
    setChecklist(project.closure_checklist || {});
    setNotes(project.closure_notes || "");
    setOpenRisks(risks.filter((r) => r.status !== "resolved").length);
    setOpenIssues(issues.filter((i) => i.status !== "resolved").length);
    api.getCharterApproval(projectId).then(({ approval }) => setApproval(approval)).catch(() => {});
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  async function toggleItem(key: string) {
    const next = { ...checklist, [key]: !checklist[key] };
    setChecklist(next);
    setSaving(true);
    setError("");
    try {
      await api.updateProject(projectId, { closureChecklist: next });
      setSavedAt(Date.now());
    } catch (err: any) {
      setChecklist(checklist); // revert on failure
      setError(err.message || "Couldn't save that.");
    } finally {
      setSaving(false);
    }
  }

  async function saveNotes() {
    setSaving(true);
    setError("");
    try {
      await api.updateProject(projectId, { closureNotes: notes });
      setSavedAt(Date.now());
    } catch (err: any) {
      setError(err.message || "Couldn't save the notes.");
    } finally {
      setSaving(false);
    }
  }

  async function closeProject() {
    if (!(await confirmDialog("Mark this project closed? You can reopen it any time -- this doesn't archive or delete anything, it's just a record of when the work wrapped up."))) return;
    await api.setProjectClosed(projectId, true);
    load();
  }

  async function reopenProject() {
    await api.setProjectClosed(projectId, false);
    load();
  }

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  const checkedCount = CLOSURE_CHECKLIST_ITEMS.filter((item) => checklist[item.key]).length;

  return (
    <div className="settings-max">
      {project?.closed_at ? (
        <>
          <div className="settings-card" style={{ borderColor: "var(--success)" }}>
            <p className="settings-card-label">Closed</p>
            <p style={{ marginBottom: 12 }}>
              This project was marked closed on {fmtMoment(project.closed_at, null, { dayOnly: true })}. Every tab, tool, and
              record stays exactly as it was -- closing is just a status, not an archive or a lock.
            </p>
            {/* v163, Egg 9: closed with the full checklist done. The
                checklist is read-only while a project is closed, so
                this state is exactly "closed properly" -- the line is
                state-based and needs no latch. */}
            {delight && checkedCount === CLOSURE_CHECKLIST_ITEMS.length && (
              <p className="muted" style={{ marginBottom: 12 }}>Closed properly. Future you says thanks.</p>
            )}
            <button className="btn btn-ghost" type="button" onClick={reopenProject}>Reopen project</button>
          </div>

          <div className="settings-card">
            <p className="settings-card-label">Closure record ({checkedCount}/{CLOSURE_CHECKLIST_ITEMS.length})</p>
            {CLOSURE_CHECKLIST_ITEMS.map((item) => (
              <p key={item.key} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                <span aria-hidden="true">{checklist[item.key] ? "✓" : "—"}</span>
                {item.label}
              </p>
            ))}
            <p className="settings-card-label" style={{ marginTop: 16 }}>Closure notes</p>
            {notes.trim() ? (
              <p style={{ whiteSpace: "pre-wrap" }}>{notes}</p>
            ) : (
              <p className="muted">No closure notes were recorded.</p>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="settings-card">
            <p className="settings-card-label">Before you close</p>
            <p className="muted" style={{ marginBottom: 12, fontSize: 13 }}>
              A quick read on what's still open, not a blocker -- close whenever you're ready.
            </p>
            <div className="inline-form" style={{ marginBottom: 0 }}>
              <span className={openRisks > 0 ? "pill pill-gold" : "pill pill-green"}>{openRisks} open {openRisks === 1 ? "risk" : "risks"}</span>
              <span className={openIssues > 0 ? "pill pill-gold" : "pill pill-green"}>{openIssues} open {openIssues === 1 ? "issue" : "issues"}</span>
            </div>
          </div>

          {project?.charter?.purpose && (
            <div className="settings-card closure-charter">
              <p className="settings-card-label">Charter check</p>
              <p className="muted" style={{ marginBottom: 12, fontSize: 13 }}>
                Read what you set out to do against what the project delivered. Nothing here blocks closing.
              </p>
              <p className="closure-charter-label">Purpose</p>
              <p>{project.charter.purpose}</p>
              {project.charter.success && (
                <>
                  <p className="closure-charter-label">Success measures</p>
                  <p style={{ whiteSpace: "pre-wrap" }}>{project.charter.success}</p>
                </>
              )}
              {!project.charter.success && project.charter.objectives && (
                <>
                  <p className="closure-charter-label">Objectives</p>
                  <p style={{ whiteSpace: "pre-wrap" }}>{project.charter.objectives}</p>
                </>
              )}
              {approval && (
                <p className="muted" style={{ marginTop: 8 }}>
                  {approval.status === "pending" && "The sponsor has not answered the charter approval yet."}
                  {approval.status === "approved" && `Charter approved by ${approval.responderName}.`}
                  {approval.status === "changes_requested" && `${approval.responderName} asked for changes to the charter.`}
                </p>
              )}
            </div>
          )}

          <div className="settings-card">
            <p className="settings-card-label">Closure checklist ({checkedCount}/{CLOSURE_CHECKLIST_ITEMS.length})</p>
            {CLOSURE_CHECKLIST_ITEMS.map((item) => (
              <label key={item.key} style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", marginBottom: 10 }}>
                <input type="checkbox" checked={!!checklist[item.key]} onChange={() => toggleItem(item.key)} />
                {item.label}
              </label>
            ))}
          </div>

          <div className="settings-card">
            <p className="settings-card-label">Closure notes</p>
            <textarea aria-label="Closure notes" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} rows={4} placeholder="Anything worth recording about how this project wrapped up..." />
            {saving && <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>Saving...</p>}
            {!saving && savedAt && <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>Saved.</p>}
            {error && <p className="form-error">{error}</p>}
          </div>

          <div className="settings-card">
            <p className="settings-card-label">Close out</p>
            <p className="muted" style={{ marginBottom: 12 }}>
              Marking a project closed is just a record of when the work wrapped up -- it doesn't
              archive, lock, or delete anything, and you can reopen it any time.
            </p>
            <button className="btn btn-primary" type="button" onClick={closeProject}>Mark project closed</button>
          </div>
        </>
      )}
    </div>
  );
}

function ReportTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [view, setView] = useState<"weekly" | "lessons">("weekly");
  return (
    <div>
      <div className="view-toggle no-print">
        <button
          className={view === "weekly" ? "btn btn-primary" : "btn btn-ghost"}
          type="button"
          onClick={() => setView("weekly")}
        >
          Weekly report
        </button>
        <button
          className={view === "lessons" ? "btn btn-primary" : "btn btn-ghost"}
          type="button"
          onClick={() => setView("lessons")}
        >
          Lessons learned
        </button>
      </div>
      {view === "weekly" && <WeeklyReportView projectId={projectId} projectName={projectName} />}
      {view === "lessons" && <LessonsLearnedTab projectId={projectId} projectName={projectName} />}
    </div>
  );
}

function WeeklyReportView({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [, setParams] = useSearchParams();
  const confirmDialog = useConfirm();
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [recentMeetings, setRecentMeetings] = useState<Meeting[] | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteBody, setEditNoteBody] = useState("");
  const [editNoteHealth, setEditNoteHealth] = useState<StatedHealth | null>(null);

  function loadReport() {
    api.getWeeklyReport(projectId).then(setReport);
  }

  // Correction paths wave 1 (H2): a note the viewer authored (or owns, as
  // project owner) can be corrected right here; everyone else's notes read
  // exactly as before. The edit works on the note as written (rawBody),
  // not the status-prefixed display text.
  function startNoteEdit(s: WeeklyReport["statusUpdates"][number]) {
    setEditingNoteId(s.id);
    setEditNoteBody(s.rawBody);
    setEditNoteHealth(s.health ?? null);
  }

  async function saveNoteEdit(id: string) {
    if (!editNoteBody.trim() && !editNoteHealth) return;
    await api.updateStatusUpdate(id, { body: editNoteBody.trim(), health: editNoteHealth });
    setEditingNoteId(null);
    announce("Check-in updated.");
    loadReport();
  }

  async function removeNote(id: string, label: string) {
    if (!(await confirmDialog(`Delete check-in "${label}"? You can restore it from Trash.`))) return;
    await api.deleteStatusUpdate(id);
    announce("Deleted.");
    loadReport();
  }

  useEffect(() => {
    loadReport();
    api.listMeetings(projectId).then(({ meetings }) => {
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      // A meeting with no date set still belongs in this week's report if it
      // was logged this week. Filtering on meeting_date alone made a freshly
      // logged, undated meeting vanish from the report without a word.
      setRecentMeetings(
        meetings.filter((m) =>
          m.meeting_date
            ? toLocalDate(m.meeting_date).getTime() >= sevenDaysAgo
            : new Date(m.created_at).getTime() >= sevenDaysAgo
        )
      );
    });
  }, [projectId]);

  if (!report) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  const {
    snapshot, tasksCompleted, tasksAdded, issuesOpened, issuesResolved,
    risksOpened, risksResolved, decisionsMade, statusUpdates,
  } = report;

  return (
    <div className="export-view">
      <div className="export-header">
        <div>
          <h2>{projectName} · Weekly Status Report</h2>
          <p className="muted">Last 7 days, generated {fmtMoment(report.generatedAt)}</p>
        </div>
        <button className="btn btn-ghost no-print" onClick={() => window.print()} type="button">Print / Save as PDF</button>
      </div>

      {report.charter && (
        <div className="today-section report-charter">
          <h4>Project charter{report.stage ? ` · ${STAGE_LABEL[report.stage]} stage` : ""}</h4>
          <p>{report.charter.purpose}</p>
          {report.charter.sponsor && <p className="muted">Sponsor: {report.charter.sponsor}</p>}
          {report.charter.success && <p className="muted">Success looks like: {report.charter.success}</p>}
          {report.charter.approval && (
            <p className="muted">
              {report.charter.approval.status === "pending" && "Charter approval: waiting on the sponsor"}
              {report.charter.approval.status === "approved" && `Charter approved by ${report.charter.approval.responderName}`}
              {report.charter.approval.status === "changes_requested" && `Charter: ${report.charter.approval.responderName} asked for changes`}
            </p>
          )}
        </div>
      )}

      <div className="stat-row" style={{ marginBottom: 24, flexWrap: "wrap" }}>
        <div className="stat"><strong>{snapshot.open_tasks}</strong> open tasks</div>
        <div className="stat"><strong>{snapshot.blocked_tasks}</strong> blocked</div>
        <div className="stat"><strong>{snapshot.open_issues}</strong> open issues</div>
        <div className="stat"><strong>{snapshot.urgent_issues}</strong> urgent issues</div>
        <div className="stat"><strong>{snapshot.open_risks}</strong> open risks</div>
        <div className="stat"><strong>{snapshot.open_decisions}</strong> decisions awaiting response</div>
      </div>

      {report.budget && (
        <div className="today-section">
          <h4>Budget</h4>
          {/* v214 (Kk's #9): the budget figures were one long sentence;
              they now stand as their own labelled figures. v214.1 (Kk's
              gate call): boxed tiles, the same StatCards the Budget
              tab's summary tier uses -- not the flowing stat-row.
              Every figure already arrives in the report payload;
              Remaining is budget minus spent, worked out here. */}
          <StatCards>
            <StatCard label="Budget" value={fmtMoney(report.budget.bac)} />
            <StatCard label="Spent" value={fmtMoney(report.budget.ac)} />
            <StatCard label="Remaining" value={fmtMoney(report.budget.bac - report.budget.ac)} />
            {report.budget.percentComplete !== null && (
              <StatCard label="Work complete" value={fmtPct(report.budget.percentComplete)} sub={`${report.budget.tasksDone} of ${report.budget.tasksTotal} tasks`} />
            )}
            {report.budget.cpi !== null && <StatCard label="CPI" value={fmtRatio(report.budget.cpi)} />}
            {report.budget.spi !== null && <StatCard label="SPI" value={fmtRatio(report.budget.spi)} />}
            {report.budget.eac !== null && <StatCard label="Forecast final cost" value={fmtMoney(report.budget.eac)} />}
          </StatCards>
          {report.budget.eac !== null && report.budget.tasksDone < 3 && (
            <p className="muted">Early forecast — few tasks are done yet, so the forecast will move as more work completes.</p>
          )}
        </div>
      )}

      {recentMeetings !== null && (
        <div className="today-section">
          <h4>Meetings this week ({recentMeetings.length})</h4>
          <ul className="today-list">
            {recentMeetings.map((m) => (
              <li key={m.id}>
                {m.title} <span className="muted">· {MEETING_TYPE_LABEL[m.meeting_type]}{m.meeting_date ? ` · ${fmtDay(m.meeting_date)}` : " · no date set"}</span>
              </li>
            ))}
            {recentMeetings.length === 0 && <li className="muted">No meetings logged this week.</li>}
          </ul>
          <button className="btn-link no-print" type="button" onClick={() => setParams({ tab: "meetings" })}>
            Go to Meetings -&gt;
          </button>
        </div>
      )}

      <div className="today-section">
        <h4>Completed this week ({tasksCompleted.length})</h4>
        <ul className="today-list">
          {tasksCompleted.map((t) => <li key={t.id}>{t.title} <span className="muted">· {t.owner_name || "unassigned"}</span></li>)}
          {tasksCompleted.length === 0 && <li className="muted">Nothing marked done this week.</li>}
        </ul>
      </div>

      <div className="today-section">
        <h4>Tasks added this week ({tasksAdded.length})</h4>
        <ul className="today-list">
          {tasksAdded.map((t) => <li key={t.id}>{t.title} <span className="muted">· {STATUS_LABEL[t.status as Task["status"]]}{t.due_date ? ` · due ${fmtDay(t.due_date)}` : ""}{t.deleted_at ? " · since moved to Trash" : ""}</span></li>)}
          {tasksAdded.length === 0 && <li className="muted">No new tasks this week.</li>}
        </ul>
      </div>

      <div className="today-section">
        <h4>Issues opened ({issuesOpened.length}) / resolved ({issuesResolved.length})</h4>
        <ul className="today-list">
          {issuesOpened.map((t) => <li key={t.id}>Opened: {t.title} <span className="muted">· {SEVERITY_LABEL[t.severity as Issue["severity"]]}</span></li>)}
          {issuesResolved.map((t) => <li key={t.id}>Resolved: {t.title}{t.resolution ? ` · ${t.resolution}` : ""}</li>)}
          {issuesOpened.length === 0 && issuesResolved.length === 0 && <li className="muted">No issue activity this week.</li>}
        </ul>
      </div>

      <div className="today-section">
        <h4>Risks opened ({risksOpened.length}) / resolved ({risksResolved.length})</h4>
        <ul className="today-list">
          {risksOpened.map((t) => <li key={t.id}>Opened: {t.title} <span className="muted">· {LEVEL_LABEL[t.probability as Risk["probability"]]} probability / {LEVEL_LABEL[t.impact as Risk["impact"]]} impact</span></li>)}
          {risksResolved.map((t) => <li key={t.id}>Resolved: {t.title}</li>)}
          {risksOpened.length === 0 && risksResolved.length === 0 && <li className="muted">No risk activity this week.</li>}
        </ul>
      </div>

      <div className="today-section">
        <h4>Decisions made ({decisionsMade.length})</h4>
        <ul className="today-list">
          {decisionsMade.map((d) => (
            <li key={d.id}>
              {d.title}: <strong>{d.chosen_option}</strong> · {d.confirmed_at
                ? <>confirmed by {d.owner_name}</>
                : <>decided by {d.responder_name}</>}
            </li>
          ))}
          {decisionsMade.length === 0 && <li className="muted">No decisions resolved this week.</li>}
        </ul>
      </div>

      <div className="today-section">
        <h4>Notes posted ({statusUpdates.length})</h4>
        <ul className="today-list">
          {statusUpdates.map((s) => (
            editingNoteId === s.id ? (
              <li key={s.id}>
                <div className="status-pill-row" role="group" aria-label="Check-in status">
                  {STATED_HEALTH_VALUES.map((h) => (
                    <button
                      key={h}
                      type="button"
                      className={`pill status-pill ${STATED_HEALTH_PILL[h]}${editNoteHealth === h ? " status-pill-on" : ""}`}
                      aria-pressed={editNoteHealth === h}
                      onClick={() => setEditNoteHealth((cur) => (cur === h ? null : h))}
                    >
                      {STATED_HEALTH_LABEL[h]}
                    </button>
                  ))}
                </div>
                <div className="inline-form feed-composer-form">
                  <input aria-label="Check-in" placeholder="How is the project going?" value={editNoteBody} onChange={(e) => setEditNoteBody(e.target.value)} />
                </div>
                <div className="feed-edit-actions">
                  <button className="btn btn-primary" type="button" onClick={() => saveNoteEdit(s.id)}>Save</button>
                  <button className="btn btn-ghost" type="button" onClick={() => setEditingNoteId(null)}>Cancel</button>
                </div>
              </li>
            ) : (
              <li key={s.id}>
                {s.body}
                {s.can_edit && (
                  <span className="feed-item-actions" style={{ display: "inline-flex", marginTop: 0, marginLeft: 10 }}>
                    <button className="btn-link pencil-btn" aria-label="Edit note" title="Edit note" type="button" onClick={() => startNoteEdit(s)}><PencilIcon /></button>
                    <RowActionsMenu
                      label={`More actions for check-in ${s.rawBody ? `"${s.rawBody.slice(0, 40)}"` : ""}`.trim()}
                      items={[{ label: "Delete", danger: true, onSelect: () => removeNote(s.id, s.rawBody ? s.rawBody.slice(0, 60) : (s.health ? STATED_HEALTH_LABEL[s.health] : "check-in")) }]}
                    />
                  </span>
                )}
              </li>
            )
          ))}
          {statusUpdates.length === 0 && <li className="muted">No notes posted this week.</li>}
        </ul>
      </div>
    </div>
  );
}

const LESSON_CATEGORY_LABEL: Record<Lesson["category"], string> = {
  went_well: "Went well",
  went_poorly: "Went poorly",
  action_item: "Action item",
};

const LESSON_CATEGORY_PILL: Record<Lesson["category"], string> = {
  went_well: "pill-green",
  went_poorly: "pill-red",
  action_item: "pill-gold",
};

function LessonsLearnedTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [category, setCategory] = useState<Lesson["category"]>("went_well");
  const [summary, setSummary] = useState("");
  const [details, setDetails] = useState("");
  const [owner, setOwner] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // v194 (Phase 5): the panel-template state -- search + chips over
  // one list, the selected lesson in the detail panel, per-field
  // editors, and delete with the 10-second Undo.
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<"all" | Lesson["category"]>("all");
  const [selId, setSelId] = useState<string | null>(null);
  const [editField, setEditField] = useState<null | "title" | "details" | "owner">(null);
  const [categoryEditing, setCategoryEditing] = useState(false);
  const [dTitle, setDTitle] = useState("");
  const [dDetails, setDDetails] = useState("");
  const [dOwner, setDOwner] = useState("");
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);

  async function load() {
    const { lessons } = await api.listLessons(projectId);
    setLessons(lessons);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [projectId]);

  async function addLesson(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim()) return;
    setError("");
    try {
      await api.createLesson(projectId, summary.trim(), category, details || undefined, owner || undefined);
      setSummary("");
      setDetails("");
      setOwner("");
      announce("Lesson added.");
      load();
    } catch (err: any) {
      setError(err.message || "Couldn't log that lesson.");
    }
  }

  async function toggleDone(l: Lesson) {
    await api.updateLesson(l.id, { status: l.status === "done" ? "open" : "done" });
    load();
  }

  async function changeCategory(id: string, next: Lesson["category"]) {
    await api.updateLesson(id, { category: next });
    load();
  }

  // v194: per-field saves from the panel. Details and owner clear
  // with an explicit null (lessons.mts is set-or-clear for both as
  // of v194).
  function beginEdit(field: NonNullable<typeof editField>, l: Lesson) {
    if (field === "title") setDTitle(l.summary);
    if (field === "details") setDDetails(l.details || "");
    if (field === "owner") setDOwner(l.owner_name || "");
    setEditField(editField === field ? null : field);
  }

  async function saveField(l: Lesson, field: NonNullable<typeof editField>) {
    try {
      if (field === "title") {
        if (!dTitle.trim()) return;
        await api.updateLesson(l.id, { summary: dTitle.trim() });
      } else if (field === "details") {
        await api.updateLesson(l.id, { details: dDetails.trim() || null });
      } else if (field === "owner") {
        await api.updateLesson(l.id, { owner_name: dOwner.trim() || null });
      }
      setEditField(null);
      announce("Lesson updated.");
      noteProjectChanged(projectId);
      load();
    } catch {
      setError("Could not save that change. Try again.");
    }
  }

  // v194: delete is immediate, with the 10-second Undo (the app-wide
  // standard from Phase 4).
  async function removeLesson(l: Lesson) {
    try {
      await api.deleteLesson(l.id);
    } catch {
      setError("Could not delete that lesson. Try again.");
      return;
    }
    setLessons((cur) => cur.filter((x) => x.id !== l.id));
    if (selId === l.id) setSelId(null);
    setUndo({ id: l.id, label: l.summary });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 10000);
    announce("Deleted.");
  }

  async function undoDelete() {
    if (!undo) return;
    const target = undo;
    setUndo(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    try {
      await api.restoreLesson(target.id);
      announce("Restored.");
      load();
    } catch {
      setError("Could not restore that lesson. It is still in Trash.");
    }
  }

  function fieldRow(label: string, value: React.ReactNode, actions: React.ReactNode, editor: React.ReactNode) {
    return (
      <div className="tk-field">
        <div className="tk-field-lab">{label}</div>
        <div className="tk-field-val">
          <span className="tk-field-value">{value}</span>
          {actions}
        </div>
        {editor}
      </div>
    );
  }

  const wentWell = lessons.filter((l) => l.category === "went_well");
  const wentPoorly = lessons.filter((l) => l.category === "went_poorly");
  const actionItems = lessons.filter((l) => l.category === "action_item");
  const openActions = actionItems.filter((l) => l.status !== "done");
  const q = query.trim().toLowerCase();
  const visible = lessons.filter((l) =>
    (chip === "all" || l.category === chip) &&
    (!q || l.summary.toLowerCase().includes(q) || (l.details || "").toLowerCase().includes(q) || (l.owner_name || "").toLowerCase().includes(q))
  );
  const sel = lessons.find((l) => l.id === selId) ?? visible[0] ?? null;

  const headline = `${lessons.length} lesson${lessons.length === 1 ? "" : "s"}${openActions.length > 0 ? `, ${openActions.length} to follow up` : ""}`;
  const subParts: string[] = [];
  if (wentWell.length > 0) subParts.push(`${wentWell.length} went well`);
  if (wentPoorly.length > 0) subParts.push(`${wentPoorly.length} went poorly`);
  if (actionItems.length > 0) subParts.push(`${actionItems.length} action item${actionItems.length === 1 ? "" : "s"}`);
  if (lessons.length > 0 && openActions.length === 0 && actionItems.length > 0) subParts.push("all follow-ups done");

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <section className="tk-panel">
      <p className="tk-eyebrow">{projectName} · Track · Lessons learned</p>
      <h1 className="tk-headline">{headline}</h1>
      {subParts.length > 0 && <p className="tk-sub">{subParts.join(" · ")}</p>}
      <p className="muted" style={{ marginBottom: 16, maxWidth: 640 }}>
        What went well, what didn't, and what to change next time -- mirrors the retro template in
        Learn. Log entries any time, not just at project close.
      </p>
      <HowItWorks label="How lessons work" article="lessons">
        A useful lesson names the situation and the change, not just the feeling. The retro template in Learn gives the end-of-project session a shape, and the lessons written there are the ones the next project inherits.
      </HowItWorks>

      {lessons.length > 0 && (
        <StatCards>
          <StatCard label="Went well" value={String(lessons.filter((l) => l.category === "went_well").length)} />
          <StatCard label="Went poorly" value={String(lessons.filter((l) => l.category === "went_poorly").length)} />
          <StatCard label="Action items" value={String(lessons.filter((l) => l.category === "action_item").length)} />
        </StatCards>
      )}

      <QuickAddForm
        storageKey="lessons"
        hasRows={lessons.length > 0}
        startExpanded={false}
        onSubmit={addLesson}
        quick={
          <>
            <label htmlFor="f-projecthome-6430" className="sr-only">Lesson</label>
            <input id="f-projecthome-6430" className="quick-add-title" aria-required="true" placeholder="What happened?" value={summary} onChange={(e) => setSummary(e.target.value)} />
            <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value as Lesson["category"])}>
              {Object.entries(LESSON_CATEGORY_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button className="btn btn-primary">Log lesson</button>
          </>
        }
        more={
          <>
            <label htmlFor="f-projecthome-6432">Details (optional)</label>
            <textarea id="f-projecthome-6432" value={details} onChange={(e) => setDetails(e.target.value)} rows={2} />
            <div className="inline-form" style={{ marginTop: 8, marginBottom: 0 }}>
              <input aria-label="Owner (optional)" placeholder="Owner (optional)" value={owner} onChange={(e) => setOwner(e.target.value)} />
            </div>
          </>
        }
      />
      {error && <p className="form-error">{error}</p>}

      {lessons.length === 0 ? (
        <TeachEmpty title="No lessons logged yet" body="Log one any time, not just at project close. What went well, what did not, and what to change next time, written down while it is still fresh." article="lessons" />
      ) : (
        <div className="tk-work">
          <section className="tk-panel" aria-label="Lessons learned">
            <div className="tk-toolbar">
              <input
                className="tk-search"
                type="search"
                placeholder="Search lessons"
                aria-label="Search lessons"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="tk-chips" role="group" aria-label="Filter lessons">
                {([["all", "All"], ["went_well", "Went well"], ["went_poorly", "Went poorly"], ["action_item", "Action items"]] as const).map(([key, label]) => (
                  <button key={key} type="button" className={`tk-chip${chip === key ? " on" : ""}`} aria-pressed={chip === key} onClick={() => setChip(key)}>{label}</button>
                ))}
              </div>
            </div>

            {visible.length === 0 ? (
              <p className="tk-empty">
                No lessons match.{" "}
                <button type="button" className="tk-action" onClick={() => { setChip("all"); setQuery(""); }}>Clear the search and filters</button>
              </p>
            ) : (
              <ul className="tk-list">
                {visible.map((l) => (
                  <li
                    key={l.id}
                    className={`tk-row${sel?.id === l.id ? " tk-row-selected" : ""}`}
                  >
                    <button type="button" className="tk-row-title" aria-current={sel?.id === l.id || undefined} onClick={() => { setSelId(l.id); setEditField(null); }}>
                      <span style={{ textDecoration: l.status === "done" ? "line-through" : "none" }}>{l.summary}</span>
                    </button>
                    <span className="tk-row-meta">
                      {l.owner_name || "No owner"}
                      {l.details ? ` · ${l.details}` : ""}
                      {l.category === "action_item" && l.status === "done" ? " · Done" : ""}
                    </span>
                    <span className={`pill ${LESSON_CATEGORY_PILL[l.category]}`}>{LESSON_CATEGORY_LABEL[l.category]}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="tk-foot">
              <span className="muted">Showing {visible.length} of {lessons.length}</span>
            </div>
          </section>

          <section className="tk-panel tk-detail" aria-label="Lesson detail">
            <p className="tk-eyebrow">Lesson detail</p>
            {!sel ? (
              <p className="tk-empty">Pick a lesson and its details land here — every field can be changed or cleared, nothing is saved by accident.</p>
            ) : (
              <>
                {editField === "title" ? (
                  <div className="tk-title-edit">
                    <input aria-label="Lesson summary" value={dTitle} onChange={(e) => setDTitle(e.target.value)} autoFocus />
                    <button className="btn btn-primary btn-small" type="button" disabled={!dTitle.trim()} onClick={() => saveField(sel, "title")}>Save</button>
                    <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                  </div>
                ) : (
                  <h2 className="tk-detail-title">
                    {sel.summary}{" "}
                    <button type="button" className="tk-action pencil-btn" aria-label="Edit summary" title="Edit summary" onClick={() => beginEdit("title", sel)}><PencilIcon /></button>
                  </h2>
                )}

                {fieldRow(
                  "Category",
                  LESSON_CATEGORY_LABEL[sel.category],
                  <button type="button" className="tk-action pencil-btn" aria-label="Change category" title="Change category" onClick={() => setCategoryEditing(!categoryEditing)}><PencilIcon /></button>,
                  categoryEditing && (
                    <select aria-label="Category" value={sel.category} onChange={async (e) => { await changeCategory(sel.id, e.target.value as Lesson["category"]); setCategoryEditing(false); }}>
                      {Object.entries(LESSON_CATEGORY_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  ),
                )}

                {sel.category === "action_item" && fieldRow(
                  "Follow-up",
                  sel.status === "done" ? "Done" : "Still open",
                  <button type="button" className="tk-action" onClick={() => toggleDone(sel)}>{sel.status === "done" ? "Mark open" : "Mark done"}</button>,
                  null,
                )}

                {fieldRow(
                  "Owner",
                  sel.owner_name ? sel.owner_name : <span className="tk-notset">No owner</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.owner_name ? "Change owner" : "Assign owner"} title={sel.owner_name ? "Change owner" : "Assign owner"} onClick={() => beginEdit("owner", sel)}><PencilIcon /></button>,
                  editField === "owner" && (
                    <span className="tk-field-edit">
                      <input aria-label="Owner" value={dOwner} onChange={(e) => setDOwner(e.target.value)} placeholder="Unassigned" />
                      <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "owner")}>Save</button>
                      <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Details",
                  sel.details ? sel.details : <span className="tk-notset">No details</span>,
                  <button type="button" className="tk-action pencil-btn" aria-label={sel.details ? "Edit details" : "Add details"} title={sel.details ? "Edit details" : "Add details"} onClick={() => beginEdit("details", sel)}><PencilIcon /></button>,
                  editField === "details" && (
                    <span className="tk-field-edit tk-field-edit-block">
                      <textarea aria-label="Details" rows={3} value={dDetails} onChange={(e) => setDDetails(e.target.value)} />
                      <span className="tk-field-edit">
                        <button className="btn btn-primary btn-small" type="button" onClick={() => saveField(sel, "details")}>Save</button>
                        <button className="btn btn-ghost btn-small" type="button" onClick={() => setEditField(null)}>Cancel</button>
                      </span>
                    </span>
                  ),
                )}

                {fieldRow(
                  "Logged",
                  fmtMoment(sel.created_at, null, { dayOnly: true }),
                  null,
                  null,
                )}

                <div className="tk-danger">
                  <button type="button" className="tk-delete" onClick={() => removeLesson(sel)}>Delete lesson</button>
                  <span>Goes to Trash · restorable</span>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {undo && (
        <div className="tk-undo" role="status">
          <span>“{undo.label}” is in Trash.</span>
          <button type="button" className="tk-undo-btn" onClick={undoDelete}>Undo</button>
          <button type="button" className="tk-undo-x" aria-label="Dismiss" onClick={() => { setUndo(null); if (undoTimer.current) window.clearTimeout(undoTimer.current); }}>&times;</button>
        </div>
      )}
    </section>
  );
}
const TEMPLATES: { type: "charter" | "risk-register" | "raci"; title: string; blurb: string }[] = [
  {
    type: "charter",
    title: "Project Charter",
    blurb: "Purpose, budget, stakeholders, key milestones, and top risks pulled straight from this project -- with a sign-off section at the bottom.",
  },
  {
    type: "risk-register",
    title: "Risk Register",
    blurb: "Every logged risk with probability, impact, exposure, mitigation, owner, and status -- ready to hand to a sponsor or auditor.",
  },
  {
    type: "raci",
    title: "RACI Matrix (Word)",
    blurb: "Your live RACI as a Word file: phases and milestones as rows, the team and stakeholders as columns. Fill it in on the RACI section first.",
  },
];

function TemplatesTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function handleDownload(type: "charter" | "risk-register" | "raci", title: string) {
    setError("");
    setDownloading(type);
    try {
      await api.downloadTemplate(projectId, type, `${projectName || "tasketra"}-${type}.docx`);
    } catch (err: any) {
      setError(err.message || `Couldn't generate the ${title}.`);
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div>
      <p className="muted" style={{ marginBottom: 20 }}>
        Ready-to-use PM documents generated from this project's live data -- no need to leave Tasketra to find a template.
      </p>
      {error && <p className="form-error">{error}</p>}
      <div className="template-grid">
        {TEMPLATES.map((t) => (
          <div key={t.type} className="template-card">
            <h2 className="heading-sm">{t.title}</h2>
            <p className="muted">{t.blurb}</p>
            <button
              className="btn btn-ghost"
              type="button"
              disabled={downloading === t.type}
              onClick={() => handleDownload(t.type, t.title)}
            >
              {downloading === t.type ? "Generating..." : "Download .docx"}
            </button>
          </div>
        ))}
        <div className="template-card">
          <h2 className="heading-sm">Risk matrix (print or share)</h2>
          <p className="muted">A printable probability and impact grid plus the full register. Save it as a PDF from the print dialog, or create a read-only link for someone outside Tasketra.</p>
          <Link className="btn btn-ghost" to={`/app/projects/${projectId}/print/risks`}>Open printable page</Link>
        </div>
        <div className="template-card">
          <h2 className="heading-sm">RACI chart (print or share)</h2>
          <p className="muted">Your RACI as a printable page, with a read-only link for people outside Tasketra.</p>
          <Link className="btn btn-ghost" to={`/app/projects/${projectId}/print/raci`}>Open printable page</Link>
        </div>
        <div className="template-card">
          <h2 className="heading-sm">Stakeholder grid (print)</h2>
          <p className="muted">Your stakeholders on a power and interest grid, as a printable page you can save as a PDF.</p>
          <Link className="btn btn-ghost" to={`/app/projects/${projectId}/print/stakeholders`}>Open printable page</Link>
        </div>
      </div>
    </div>
  );
}

function ConnectionsTab({ projectId }: { projectId: string }) {
  const [webhookUrl, setWebhookUrl] = useState("");
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [urlError, setUrlError] = useState("");
  const [toggleError, setToggleError] = useState("");
  const [savedMsg, setSavedMsg] = useState(false);

  async function load() {
    const [{ webhook_url }, { project }] = await Promise.all([
      api.getWebhookSettings(),
      api.getProject(projectId),
    ]);
    setSavedUrl(webhook_url);
    setWebhookUrl(webhook_url || "");
    setEnabled(project.webhook_enabled ?? false);
    setIsOwner(project.is_owner ?? false);
    setLoading(false);
  }

  useEffect(() => { setLoading(true); load(); }, [projectId]);

  async function saveUrl() {
    setSaving(true);
    setUrlError("");
    setSavedMsg(false);
    try {
      const { webhook_url } = await api.setWebhookSettings(webhookUrl.trim());
      setSavedUrl(webhook_url);
      setSavedMsg(true);
    } catch (err: any) {
      setUrlError(err.message || "Failed to save webhook URL.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle() {
    const next = !enabled;
    setEnabled(next);
    setToggleError("");
    try {
      await api.setProjectWebhookEnabled(projectId, next);
    } catch (err: any) {
      setEnabled(!next);
      setToggleError(err.message || "Failed to update.");
    }
  }

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <div>
      <p className="muted" style={{ maxWidth: 640, marginBottom: 20 }}>
        Send this project's activity (tasks, issues, decisions, and more) to any URL you provide — a Zapier or Make webhook step, a Slack "Incoming Webhook," or your own endpoint. One webhook URL is shared across every project you own; each project decides whether to send to it below.
      </p>

      <div className="template-card" style={{ maxWidth: 640, marginBottom: 20 }}>
        <h2 className="heading-sm">Webhook URL</h2>
        <p className="muted">Applies to your whole account — saving here updates it everywhere.</p>
        {isOwner ? (
          <>
            <div className="inline-form" style={{ marginBottom: 0 }}>
              <input aria-label="Webhook URL"
                type="url"
                placeholder="https://hooks.example.com/..."
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                style={{ flex: 1, minWidth: 280 }}
              />
              <button className="btn btn-primary" type="button" onClick={saveUrl} disabled={saving}>
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
            {savedMsg && <p style={{ color: "var(--success)", fontSize: 13, marginTop: 4 }}>Saved.</p>}
            {urlError && <p className="form-error">{urlError}</p>}
          </>
        ) : (
          <p className="muted">{savedUrl ? "Configured by the project owner." : "Not configured yet — the project owner can set this up."}</p>
        )}
      </div>

      <div className="template-card" style={{ maxWidth: 640 }}>
        <h2 className="heading-sm">This project</h2>
        <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: isOwner && savedUrl ? "pointer" : "default" }}>
          <input type="checkbox" checked={enabled} onChange={toggle} disabled={!isOwner || !savedUrl} />
          Send this project's events to the webhook above
        </label>
        {isOwner && !savedUrl && <p className="muted" style={{ marginTop: 8, marginBottom: 0 }}>Set a webhook URL above first.</p>}
        {!isOwner && <p className="muted" style={{ marginTop: 8, marginBottom: 0 }}>Only the project owner can change this.</p>}
        {toggleError && <p className="form-error">{toggleError}</p>}
      </div>
    </div>
  );
}

function ExportTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.listDecisions(projectId).then(({ decisions }) => {
      setDecisions(decisions.filter((d) => d.status === "resolved"));
      setLoading(false);
    });
  }, [projectId]);

  if (loading) return <div className="skel-loading-block"><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /><div className="skel skel-text" style={{ width: "60%", marginBottom: 0 }} /></div>;

  return (
    <div className="export-view">
      <div className="export-header">
        <h2>{projectName} · Decision Audit Trail</h2>
        <button className="btn btn-ghost no-print" onClick={() => window.print()} type="button">Print / Save as PDF</button>
      </div>
      {decisions.map((d) => (
        <div key={d.id} className="decision-record-card">
          <h4>{d.title}</h4>
          {d.context && <p>{d.context}</p>}
          <p><strong>Decided:</strong> {d.chosen_option} · decided by <strong>{d.responder_name}</strong></p>
          <p className="muted">{d.responded_at && fmtMoment(d.responded_at)}</p>
        </div>
      ))}
      {decisions.length === 0 && <p className="muted">No decisions decided yet.</p>}
    </div>
  );
}
