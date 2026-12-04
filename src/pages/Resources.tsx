import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AppSidebar } from "../components/AppSidebar";
import { ContentSheet } from "../components/ContentSheet";
import { PageHeader, RegisterRow } from "../components/ui";
import { api } from "../lib/api";
import { PROJECT_TEMPLATES, planPhases, templateSummary } from "../lib/projectTemplates";
import { APPROACH_LABEL } from "../lib/projectView";
import { GUIDE_STAGES } from "../lib/hubGuide";
import { ApplyTemplateDrawer } from "../components/ApplyTemplateDrawer";
import { FormsAndDownloads } from "../components/FormsAndDownloads";
import { ProjectFlowGuide } from "../components/ProjectFlowGuide";
import { STAKEHOLDER_QUADRANTS } from "../lib/stakeholderGrid";
import { useDocumentTitle } from "../lib/documentTitle";
import { LEARN_ARTICLES, articleBySlug, pathArticles, type LearnArticle, type LearnFamily } from "../lib/learnArticles";
import { readLearnDone, markLearnDone } from "../lib/learnProgress";

type Methodology = { name: string; points: string[]; bestWhen: string };

const METHODOLOGIES: Methodology[] = [
  {
    name: "Agile",
    points: [
      "Iterative, incremental delivery in short cycles",
      "Embraces changing requirements rather than locking them upfront",
      "Frequent stakeholder feedback and high customer involvement",
      "Common in software, product, and startup teams",
    ],
    bestWhen: "Speed, flexibility, and evolving requirements matter more than a fixed upfront plan.",
  },
  {
    name: "Waterfall",
    points: [
      "Linear, sequential phases -- each one finishes before the next starts",
      "Scope, cost, and timeline defined upfront",
      "Heavy documentation and a clear, traceable plan",
    ],
    bestWhen: "Requirements are fixed, well understood, and unlikely to change mid-project.",
  },
  {
    name: "Hybrid",
    points: [
      "Combines Agile execution with Waterfall-style phase gates",
      "Structured where it needs to be, flexible where it can be",
      "Customizable by project phase",
      "Reduces risk while staying adaptive",
    ],
    bestWhen: "Large or complex projects need both governance and the ability to adapt.",
  },
  {
    name: "Lean",
    points: [
      "Focused on maximizing value while eliminating waste",
      "Continuous improvement mindset",
      "Strong process optimization",
    ],
    bestWhen: "Cost, efficiency, and speed are the primary constraints.",
  },
  {
    name: "Six Sigma",
    points: [
      "Data-driven, defect-reduction methodology",
      "Uses the DMAIC framework: Define, Measure, Analyze, Improve, Control",
      "Strong statistical analysis of process variation",
    ],
    bestWhen: "Quality and consistency are non-negotiable.",
  },
  {
    name: "Scrum",
    points: [
      "A specific Agile framework built on time-boxed sprints",
      "Clear roles: Product Owner, Scrum Master, Development Team",
      "Daily stand-ups and sprint reviews",
      "Backlog-driven delivery",
    ],
    bestWhen: "A small team needs a tight feedback loop with clearly defined roles.",
  },
  {
    name: "Kanban",
    points: [
      "Visual, continuous-flow board rather than fixed sprints",
      "Limits work in progress (WIP) to keep flow healthy",
      "Improves transparency across the whole team",
      "This is exactly what Tasketra's own Kanban board supports",
    ],
    bestWhen: "Workflow visibility and steady throughput matter more than sprint ceremony.",
  },
  {
    name: "PRINCE2",
    points: [
      "Process-based methodology with defined stages and roles",
      "Strong documentation and business justification requirements",
      "Rigorous reporting and formal sign-off at each stage gate",
    ],
    bestWhen: "Compliance, audit trails, and governance are central to the project.",
  },
];

type Formula = { code: string; name: string; formula: string; meaning: string };

const FORMULAS: Formula[] = [
  { code: "BAC", name: "Budget at Completion", formula: "Total approved budget", meaning: "The baseline everything else is measured against." },
  { code: "PV", name: "Planned Value", formula: "% planned complete x BAC", meaning: "Budgeted value of the work that should be done by now." },
  { code: "EV", name: "Earned Value", formula: "% actual complete x BAC", meaning: "Budgeted value of the work actually completed." },
  { code: "AC", name: "Actual Cost", formula: "Money spent so far", meaning: "What's actually been paid out to date." },
  { code: "CV", name: "Cost Variance", formula: "EV - AC", meaning: "Positive means under budget, negative means over." },
  { code: "SV", name: "Schedule Variance", formula: "EV - PV", meaning: "Positive means ahead of schedule, negative means behind." },
  { code: "CPI", name: "Cost Performance Index", formula: "EV / AC", meaning: "Above 1.0 is cost-efficient, below 1.0 is overspending." },
  { code: "SPI", name: "Schedule Performance Index", formula: "EV / PV", meaning: "Above 1.0 is ahead of pace, below 1.0 is behind." },
  { code: "EAC", name: "Estimate at Completion", formula: "BAC / CPI", meaning: "Forecasted total cost if current efficiency holds." },
  { code: "ETC", name: "Estimate to Complete", formula: "EAC - AC", meaning: "Projected cost remaining from today to the finish." },
  { code: "VAC", name: "Variance at Completion", formula: "BAC - EAC", meaning: "Projected under/over budget at the finish." },
  { code: "TCPI", name: "To-Complete Performance Index", formula: "(BAC - EV) / (BAC - AC)", meaning: "Efficiency required on remaining work to land on budget." },
  { code: "Float", name: "Schedule / Total Float", formula: "LS - ES  (or LF - EF)", meaning: "How much a task can slip before it delays the project." },
  { code: "PERT", name: "PERT Estimate", formula: "(O + 4M + P) / 6", meaning: "Weighted average duration from optimistic (O), most likely (M), and pessimistic (P) estimates." },
  { code: "Comms", name: "Communication Channels", formula: "n x (n - 1) / 2", meaning: "Number of communication lines for n stakeholders or team members." },
];

type RaidItem = { term: string; definition: string; example: string; whereInApp: string };

const RAID_GUIDE: RaidItem[] = [
  {
    term: "Risks",
    definition: "Things that might happen and would affect the project if they did -- scored by probability and impact.",
    example: "\"Our main contractor might be double-booked during install week.\"",
    whereInApp: "Tracked natively in each project's Issues & risks tab, with probability/impact scoring and an auto-calculated exposure level.",
  },
  {
    term: "Issues",
    definition: "Things that have already happened and need action now -- no more probability, just severity and an owner.",
    example: "\"The permit office rejected our filing; we need a revised submission.\"",
    whereInApp: "Tracked natively alongside Risks in Issues & risks, with severity levels and status.",
  },
  {
    term: "Assumptions",
    definition: "Things you're treating as true for planning purposes, without proof -- worth writing down because the plan breaks if they're wrong.",
    example: "\"We're assuming the client's IT team can grant access within 3 business days.\"",
    whereInApp: "Tracked natively in each project's Health section (Assumptions), with a status of unconfirmed, confirmed, or invalidated.",
  },
  {
    term: "Dependencies",
    definition: "Work that can't start or finish until something else does -- internal (another task) or external (a vendor, a client deliverable, a regulatory step).",
    example: "\"Framing can't start until the permit is approved.\"",
    whereInApp: "Tracked natively in each project's Health section (Dependencies), tagged internal or external with an optional needed-by date. Internal task-to-task ordering also shows up naturally in the WBS hierarchy and Timeline view.",
  },
  {
    term: "Quality",
    definition: "What \"good enough\" means for this project's deliverables, and the checks that prove it -- agreed before the work starts, not argued about at the end.",
    example: "\"Every report is peer-reviewed against the checklist before it goes to the client.\"",
    whereInApp: "Tracked natively in each project's Quality section (under Issues & risks in the sidebar), where each item is a standard, a review, or a defect, with an owner and a status of open, in progress, passed, or failed.",
  },
  {
    term: "Compliance",
    definition: "Rules the project has to follow that you don't get to negotiate -- laws, regulations, contract terms, or internal policy -- and the evidence that you followed them.",
    example: "\"Customer data must stay in the EU, so we need written sign-off from the hosting vendor.\"",
    whereInApp: "Tracked natively in each project's Compliance section (under Issues & risks in the sidebar), where each item is regulatory, policy, standard, or contractual, with an owner, a due date, and a status from not started to compliant or non-compliant.",
  },
];

type MeetingTemplate = { name: string; cadence: string; purpose: string; agenda: string[] };

const MEETING_TEMPLATES: MeetingTemplate[] = [
  {
    name: "Kickoff",
    cadence: "Once, at project start",
    purpose: "Align everyone on scope, roles, and how the project will run before real work begins.",
    agenda: [
      "Project goals and success criteria",
      "Scope: what's in, what's explicitly out",
      "Roles, owners, and decision rights",
      "High-level timeline and key milestones",
      "How and when status will be communicated",
    ],
  },
  {
    name: "Steering / status review",
    cadence: "Weekly or biweekly",
    purpose: "Give decision-makers a fast, honest read on progress, budget, and anything blocking the team.",
    agenda: [
      "Progress vs. plan (schedule and budget variance)",
      "Top risks and issues needing visibility or a decision",
      "Blockers and what's needed to clear them",
      "Decisions required from this group today",
      "Look-ahead: what's due before the next check-in",
    ],
  },
  {
    name: "Retro / lessons learned",
    cadence: "At project close (or phase end for longer projects)",
    purpose: "Capture what worked and what didn't while it's still fresh, so the next project starts smarter.",
    agenda: [
      "What went well and should be repeated",
      "What didn't go well and why",
      "Risks/issues that materialized -- were they caught early enough?",
      "One or two concrete changes for the next project",
    ],
  },
  {
    name: "Sprint planning",
    cadence: "Start of each sprint or iteration",
    purpose: "Agree what the team will take on in the next sprint, and make sure everyone knows what done looks like.",
    agenda: [
      "Sprint goal in one sentence",
      "Review the top of the backlog and confirm priorities",
      "Check capacity: who is away, what else is competing for time",
      "Pick the work and break big items into tasks",
      "Confirm what done looks like for each item",
      "Name known risks and dependencies before the sprint starts",
    ],
  },
  {
    name: "Risk review",
    cadence: "Monthly, or at each phase start",
    purpose: "Keep the risk log honest: re-score what has changed, retire what has passed, and add what is new.",
    agenda: [
      "Walk the highest-exposure risks first: has probability or impact moved?",
      "Check each mitigation: is it done, on track, or stalled?",
      "Close risks that can no longer happen",
      "Add new risks anyone in the room has noticed",
      "Which risks have become issues?",
      "Agree owners and dates for the next actions",
    ],
  },
  {
    name: "Stage-gate / phase review",
    cadence: "At the end of each phase",
    purpose: "Decide whether the project is ready to move into the next phase, based on evidence rather than momentum.",
    agenda: [
      "What the phase promised versus what was delivered",
      "Budget and schedule against the baseline",
      "Open risks and issues that carry into the next phase",
      "Anything the next phase depends on that is not ready",
      "Decision: go, go with conditions, hold, or stop",
      "Record the decision, the conditions, and who agreed",
    ],
  },
  {
    name: "Sponsor update",
    cadence: "Monthly, or whenever the sponsor needs to decide something",
    purpose: "A short, decision-focused conversation with the person who funds or champions the project.",
    agenda: [
      "Overall health in one line: on track, at risk, or off track",
      "What changed since the last update",
      "The one or two things you need from the sponsor",
      "Biggest risk to the outcome and what you are doing about it",
      "Anything coming that could surprise them",
    ],
  },
  {
    name: "Change control review",
    cadence: "As change requests come in, or on a fixed weekly slot",
    purpose: "Decide, as a group, which proposed changes to scope, schedule or budget are worth their cost.",
    agenda: [
      "Read each change request: what, why, and who asked",
      "Impact on schedule, budget, scope, and quality",
      "Impact on risks and dependencies",
      "Decision: approve, reject, or defer, with the reason",
      "Update the plan and tell the people affected",
    ],
  },
  {
    name: "Project closeout",
    cadence: "Once, as the project wraps up",
    purpose: "Confirm the work is truly finished, hand it over cleanly, and release the team and vendors.",
    agenda: [
      "Walk the original success criteria: met, partly met, or not met",
      "Outstanding items and who takes each one after closeout",
      "Handover to the people who will run or support the result",
      "Final budget position and any open invoices or contracts",
      "Sign-off from the sponsor or client",
      "Schedule the lessons-learned session",
    ],
  },
];

const STATUS_REPORT_TIPS: string[] = [
  "Lead with the overall health call (on track / at risk / off track) -- don't make readers dig for it.",
  "Report schedule and budget variance in plain language, not just SPI/CPI numbers.",
  "Only surface risks and issues that need attention or awareness -- not the full log.",
  "Name what you need from the reader (a decision, an approval, an introduction) instead of just narrating status.",
  "Keep the format identical every time so recipients can scan it in under a minute.",
];

type HubSectionDef = { id: string; title: string; blurb: string };

/** v166: the hub is organized by intent -- three doors. Every section
 *  that was on the old stacked page is still here, behind one door or
 *  another; sections start collapsed with a one-line summary each and
 *  open in place.
 *  v172 (Plan A): the hub is Learn now. The doors became the three
 *  shelves (Start, Learn, Reference), a Start here path leads the page,
 *  and the short guides the app's surfaces link to live here as
 *  articles (?article=<slug>), written from the old inline explainers. */
const DOORS: { id: string; title: string; blurb: string; sections: HubSectionDef[] }[] = [
  {
    id: "start",
    title: "Start",
    blurb: "Templates to start from, and how a project runs here.",
    sections: [
      { id: "templates", title: "Project templates", blurb: "Start a new project with phases, starter tasks, likely risks and roles already in place." },
      { id: "how-it-works", title: "How a project runs in Tasketra", blurb: "The four stages every project moves through, and what to do in each one." },
    ],
  },
  {
    id: "run",
    title: "Learn",
    blurb: "The handouts, meetings and reporting of the weekly rhythm.",
    sections: [
      { id: "guides", title: "Guides for the weekly work", blurb: "Short reads on stakeholders, decisions, meetings, comms and lessons." },
      { id: "forms", title: "Forms & downloads", blurb: "Documents built from a project's live data: the charter, the registers and the weekly report." },
      { id: "meetings", title: "Meeting cadence templates", blurb: "Ready-made agendas and cadences, from kickoff to closeout." },
      { id: "status-reports", title: "Status reporting -- what good looks like", blurb: "Five rules for a status report people can scan in under a minute." },
    ],
  },
  {
    id: "reference",
    title: "Reference",
    blurb: "Plain-English reference for the moments you need a definition or a formula.",
    sections: [
      { id: "register-guides", title: "Register guides", blurb: "What each register is for and how to work it, one short read each." },
      { id: "methodologies", title: "Methodologies", blurb: "Agile, Waterfall, Hybrid and the rest, in plain English, with when each one fits." },
      { id: "formulas", title: "EVM & scheduling formulas", blurb: "CPI, SPI, float, PERT and friends, each with what it actually means." },
      { id: "raid", title: "RAID log guide", blurb: "Risks, Issues, Assumptions and Dependencies explained, plus Quality and Compliance." },
      { id: "stakeholder-matrix", title: "Stakeholder engagement matrix", blurb: "Power vs. interest: how much effort each kind of stakeholder deserves." },
    ],
  },
];

function HubSection({ def, open, onToggle, children }: {
  def: HubSectionDef;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="hub-section">
      <h2 id={def.id} className="hub-h2 hub-section-h2">
        <button type="button" className="hub-section-toggle" aria-expanded={open} onClick={onToggle}>
          <span className="hub-section-text">
            <span className="hub-section-title">{def.title}</span>
            <span className="hub-section-blurb">{def.blurb}</span>
          </span>
          <span className="hub-section-chevron" aria-hidden="true">{open ? "▾" : "▸"}</span>
        </button>
      </h2>
      <div className="hub-section-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}

const PATH = pathArticles();

const FAMILY_PILL: Record<LearnFamily, string> = {
  People: "pill-navy",
  Track: "pill-gold",
  Run: "pill-green",
  "Budget & proof": "learn-fam-cream",
};

function FamilyChip({ family }: { family: LearnFamily }) {
  return <span className={`pill ${FAMILY_PILL[family]}`}>{family}</span>;
}

// The Level vial: the bubble starts off-centre and settles dead-centre
// as the Getting started path completes. The one piece of motion on
// this page, and it only ever reports real progress.
function LevelVial({ done, total }: { done: number; total: number }) {
  const p = total > 0 ? done / total : 0;
  const cx = 26 + p * 14;
  return (
    <svg className="learn-vial" viewBox="0 0 80 32" width="80" height="32" role="img" aria-label={`Level vial: ${done} of ${total} lessons done`}>
      <rect x="2" y="6" width="76" height="20" rx="10" className="vial-shell" />
      <circle cx={cx} cy="16" r="6.5" className="vial-bubble" />
    </svg>
  );
}

function PathLesson({
  article,
  index,
  project,
  open,
  done,
  onToggle,
  onComplete,
}: {
  article: LearnArticle;
  index: number;
  project: { id: string; name: string } | null | undefined;
  open: boolean;
  done: boolean;
  onToggle: () => void;
  onComplete: (slug: string) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const quiz = article.quiz;
  const pickedRight = picked !== null && quiz !== undefined && picked === quiz.answer;

  function pick(i: number) {
    setPicked(i);
    if (quiz && i === quiz.answer) onComplete(article.slug);
  }

  return (
    <li className="learn-lesson" id={`lesson-${article.slug}`}>
      <button type="button" className="learn-lesson-head" aria-expanded={open} onClick={onToggle}>
        <span className="learn-lesson-num" aria-hidden="true">{done ? "✓" : index + 1}</span>
        <span className="learn-lesson-title">{article.title}</span>
        <FamilyChip family={article.family} />
        {done && <span className="learn-lesson-done">Done</span>}
        <span className="learn-lesson-chev" aria-hidden="true">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="learn-lesson-body">
          {article.body.map((para, i) => (
            <p key={i}>{para}</p>
          ))}
          {quiz && (
            <div className="learn-quiz">
              <p className="learn-quiz-q">Check yourself: {quiz.question}</p>
              <div className="learn-quiz-opts">
                {quiz.options.map((opt, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`learn-quiz-opt${done && i === quiz.answer ? " is-answer" : ""}${picked === i && !pickedRight ? " is-wrong" : ""}`}
                    onClick={() => pick(i)}
                    disabled={done}
                  >
                    {opt}
                  </button>
                ))}
              </div>
              {(picked !== null || done) && (
                <p className={`learn-quiz-feedback ${pickedRight || done ? "ok" : "no"}`} role="status">
                  {done || pickedRight ? `Right. ${quiz.why}` : `Not quite. ${quiz.why}`}
                </p>
              )}
            </div>
          )}
          <p className="learn-tryit">
            {project ? (
              <Link className="btn btn-ghost" to={`/app/projects/${project.id}?tab=${article.tab}`}>
                Try it in {project.name}: open {article.tabLabel}
              </Link>
            ) : project === null ? (
              <Link className="btn btn-ghost" to="/app/projects">
                Start a project to try it
              </Link>
            ) : (
              <span className="muted">Loading your projects…</span>
            )}
          </p>
        </div>
      )}
    </li>
  );
}

export default function Resources() {
  useDocumentTitle("Learn");
  const [query, setQuery] = useState("");
  const [replaying, setReplaying] = useState(false);
  const [applyTemplateId, setApplyTemplateId] = useState<string | null>(null);
  const [replayNotice, setReplayNotice] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<ReadonlySet<string>>(new Set());
  const [doneSlugs, setDoneSlugs] = useState<string[]>(() => readLearnDone());
  const [openLesson, setOpenLesson] = useState<string | null>(null);
  const navigate = useNavigate();
  const { hash } = useLocation();
  const q = query.trim().toLowerCase();
  const searching = q.length > 0;

  // Arriving with #section in the link (for example from the Dashboard tip
  // or the first-run footer) opens that section and scrolls to it; sections
  // start collapsed now, so the jump has to open the door it lands on.
  useEffect(() => {
    if (!hash) return;
    const id = decodeURIComponent(hash.slice(1));
    setOpenSections((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
    const timer = window.setTimeout(() => {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hash]);

  // v172: a Learn article (?article=<slug>) replaces the hub with the
  // article page. The app's surfaces link here from their "How this
  // works" disclosures and teaching empty states.
  const [searchParams] = useSearchParams();
  const article = articleBySlug(searchParams.get("article"));
  const [firstProject, setFirstProject] = useState<{ id: string; name: string } | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    api
      .listProjects()
      .then(({ projects }) => {
        if (live) setFirstProject(projects[0] ? { id: projects[0].id, name: projects[0].name } : null);
      })
      .catch(() => {
        if (live) setFirstProject(null);
      });
    return () => {
      live = false;
    };
  }, [article]);

  if (article) {
    const related = LEARN_ARTICLES.filter((a) => a.shelf === article.shelf && a.slug !== article.slug).slice(0, 3);
    return (
      <div className="project-shell">
        <AppSidebar />
        <main id="main-content" className="project-main">
          <ContentSheet>
          <p style={{ margin: "0 0 10px" }}>
            <Link to="/app/resources">← Learn</Link>
          </p>
          <PageHeader title={article.title} subtitle={article.blurb} />
          <div className="learn-article-body">
            {article.body.map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </div>

          <div className="resource-card learn-project-card">
            <h3 className="heading-sm" style={{ marginTop: 0 }}>In your project</h3>
            {firstProject === undefined && <p className="muted">Loading your projects…</p>}
            {firstProject && (
              <>
                <p>
                  See it live in <strong>{firstProject.name}</strong>.
                </p>
                <Link className="btn btn-primary" to={`/app/projects/${firstProject.id}?tab=${article.tab}`}>
                  Open {article.tabLabel}
                </Link>
              </>
            )}
            {firstProject === null && (
              <>
                <p className="muted">You have no projects yet. Start one and this guide's subject is one of its sections.</p>
                <Link className="btn btn-primary" to="/app/projects">
                  Start a project
                </Link>
              </>
            )}
          </div>

          {related.length > 0 && (
            <div className="learn-related">
              <h3 className="heading-sm">Keep reading</h3>
              <ul>
                {related.map((a) => (
                  <li key={a.slug}>
                    <Link to={`/app/resources?article=${a.slug}`}>{a.title}</Link>
                    <span className="muted">, {a.blurb}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          </ContentSheet>
        </main>
      </div>
    );
  }

  async function replayTour() {
    setReplaying(true);
    setReplayNotice(null);
    try {
      const { projects } = await api.listProjects();
      if (projects.length === 0) {
        setReplayNotice("Create a project first, the tour walks through a real one.");
        return;
      }
      navigate(`/app/projects/${projects[0].id}`, { state: { startTour: true, forceReplay: true } });
    } finally {
      setReplaying(false);
    }
  }
  const matches = (...parts: string[]) => !q || parts.some((p) => p.toLowerCase().includes(q));

  const methodologies = METHODOLOGIES.filter((m) => matches(m.name, m.bestWhen, ...m.points));
  const formulas = FORMULAS.filter((f) => matches(f.code, f.name, f.meaning, "EVM", "formula"));
  const raidItems = RAID_GUIDE.filter((r) => matches(r.term, r.definition, r.example, r.whereInApp, "RAID", "RAID log"));
  const quadrants = STAKEHOLDER_QUADRANTS.filter((s) => matches(s.name, s.axis, s.strategy, "stakeholder", "stakeholder matrix"));
  const meetings = MEETING_TEMPLATES.filter((m) => matches(m.name, m.purpose, m.cadence, ...m.agenda, "meeting"));
  const templates = PROJECT_TEMPLATES.filter((t) =>
    matches(t.name, t.blurb, t.bestFor, "template", "templates", "skeleton", ...t.phases.map((p) => p.title), ...t.tasks.map((x) => x.title), ...t.risks.map((x) => x.title)));
  const guideStages = GUIDE_STAGES.filter((st) =>
    matches(st.name, st.goal, st.checklist, "tasketra", "how it works", "stage", "guide", ...st.steps.flatMap((x) => [x.title, x.tab, x.why])));
  const forms = matches("forms", "downloads", "printable", "charter", "risk register", "risk matrix", "raci", "weekly report", "pdf", "share") ? [1] : [];
  const statusTips = STATUS_REPORT_TIPS.filter((t) => matches(t, "status report", "status update"));
  const learnGuides = LEARN_ARTICLES.filter((a) => a.shelf === "learn" && matches(a.title, a.blurb, "guide"));
  const registerGuides = LEARN_ARTICLES.filter((a) => a.shelf === "reference" && matches(a.title, a.blurb, "guide", "register"));

  const showById: Record<string, boolean> = {
    templates: templates.length > 0,
    forms: forms.length > 0,
    "how-it-works": guideStages.length > 0,
    methodologies: methodologies.length > 0,
    formulas: formulas.length > 0,
    raid: raidItems.length > 0,
    "stakeholder-matrix": quadrants.length > 0,
    meetings: meetings.length > 0,
    "status-reports": statusTips.length > 0,
    guides: learnGuides.length > 0,
    "register-guides": registerGuides.length > 0,
  };

  // While searching, every section still standing is open -- the results
  // are the point. Otherwise a section is open only when its header (or
  // its door, or an incoming #link) opened it.
  const isOpen = (id: string) => searching || openSections.has(id);
  function toggleSection(id: string) {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function openDoor(door: (typeof DOORS)[number]) {
    setOpenSections((prev) => {
      const next = new Set(prev);
      for (const s of door.sections) next.add(s.id);
      return next;
    });
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => {
      document.getElementById(`door-${door.id}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }, 0);
  }

  const nothingMatches =
    templates.length === 0 && forms.length === 0 && guideStages.length === 0 && methodologies.length === 0 && formulas.length === 0 && raidItems.length === 0 &&
    quadrants.length === 0 && meetings.length === 0 && statusTips.length === 0 && learnGuides.length === 0 && registerGuides.length === 0;

  const sectionBody = (def: HubSectionDef) => {
    switch (def.id) {
      case "templates":
        return (
          <>
            <p className="muted" style={{ maxWidth: 640, marginTop: 4 }}>
              Start a new project with the skeleton already in place: phases on the roadmap, starter
              tasks tied to those phases, the risks that usually hit this kind of project, and
              stakeholder roles to fill in. Dates are counted from the day you create it, and
              everything can be edited or deleted.
            </p>
            <div className="resource-grid template-grid">
              {templates.map((t) => {
                const planned = planPhases(t);
                return (
                  <div className="resource-card" key={t.id}>
                    <h3 className="heading-sm">{t.name}</h3>
                    <p>{t.blurb}</p>
                    <p className="muted" style={{ fontSize: 13 }}>
                      <strong>Good for:</strong> {t.bestFor}
                    </p>
                    <p className="template-phases" aria-label="Phases">
                      {t.phases.map((p) => p.title).join(" \u203a ")}
                    </p>
                    <p className="muted" style={{ fontSize: 13 }}>
                      {Math.round(planned[planned.length - 1].endDay / 7)} weeks. Adds {templateSummary(t)}. Works best with the{" "}
                      {APPROACH_LABEL[t.suggestedApproach]} approach.
                    </p>
                    <details className="template-details">
                      <summary>See what's inside</summary>
                      {t.phases.map((p, i) => (
                        <div key={p.title}>
                          <h4>{p.title} <span className="muted">({planned[i].startDay === 0 ? "start" : `week ${Math.floor(planned[i].startDay / 7) + 1}`}, {Math.round(p.days / 7)} wk)</span></h4>
                          <ul>
                            {t.tasks.filter((x) => x.phase === i).map((x) => <li key={x.title}>{x.title}</li>)}
                          </ul>
                        </div>
                      ))}
                      <h4>Risks to watch</h4>
                      <ul>{t.risks.map((x) => <li key={x.title}>{x.title}</li>)}</ul>
                      <h4>Stakeholder roles</h4>
                      <ul>{t.stakeholders.map((x) => <li key={x.name}>{x.name}</li>)}</ul>
                    </details>
                    <button type="button" className="btn btn-primary" onClick={() => navigate(`/app?template=${t.id}`)}>
                      Start a project from this
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setApplyTemplateId(t.id)}>
                      Add to an existing project
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        );
      case "how-it-works":
        return (
          <>
            <p className="muted" style={{ maxWidth: 640, marginTop: 4 }}>
              Every project moves through four stages. Pick one to see what to do in it and which section to do
              it in. Your project's Overview shows a short checklist for the stage you are in, built from
              what is already in the project, so there are no boxes to tick by hand.
            </p>
            <ProjectFlowGuide stages={guideStages} />
          </>
        );
      case "forms":
        return (
          <>
            <p className="muted" style={{ maxWidth: 640, marginTop: 4 }}>
              Documents to hand to a sponsor, client or team, built from a project's live data. Word
              files download straight away; the risk page and weekly report print or save as PDF from
              your browser. Pick the project below.
            </p>
            <FormsAndDownloads />
          </>
        );
      case "meetings":
        return (
          <div className="resource-grid">
            {meetings.map((m) => (
              <div className="resource-card" key={m.name}>
                <h3 className="heading-sm">{m.name}</h3>
                <p className="muted" style={{ fontSize: 13, marginBottom: 8 }}>{m.cadence}</p>
                <p>{m.purpose}</p>
                <ul>
                  {m.agenda.map((a, i) => <li key={i}>{a}</li>)}
                </ul>
              </div>
            ))}
          </div>
        );
      case "status-reports":
        return (
          <div className="resource-card" style={{ maxWidth: 640 }}>
            <ul>
              {statusTips.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          </div>
        );
      case "methodologies":
        return (
          <div className="resource-grid">
            {methodologies.map((m) => (
              <div className="resource-card" key={m.name}>
                <h3 className="heading-sm">{m.name}</h3>
                <ul>
                  {m.points.map((pt, i) => <li key={i}>{pt}</li>)}
                </ul>
                <div className="callout"><strong>Best when:</strong> {m.bestWhen}</div>
              </div>
            ))}
          </div>
        );
      case "formulas":
        return (
          <ul className="rg-list rg-plain" aria-label="EVM and scheduling formulas">
            {formulas.map((f) => (
              <RegisterRow
                key={f.code}
                title={<><strong>{f.code}</strong> {f.name}</>}
                meta={<><span className="rg-formula">{f.formula}</span><br />{f.meaning}</>}
              />
            ))}
          </ul>
        );
      case "raid":
        return (
          <>
            <p className="muted" style={{ maxWidth: 640, marginBottom: 16 }}>
              Risks, Issues, Assumptions, and Dependencies are the four classic things worth tracking
              separately so nothing quietly falls through the cracks. Quality and Compliance sit
              alongside them in Tasketra because they fail in the same way: quietly, until it is expensive.
            </p>
            <div className="resource-grid">
              {raidItems.map((r) => (
                <div className="resource-card" key={r.term}>
                  <h3 className="heading-sm">{r.term}</h3>
                  <p>{r.definition}</p>
                  <div className="callout"><strong>Example:</strong> {r.example}</div>
                  <p className="muted" style={{ marginTop: 10, fontSize: 13 }}>{r.whereInApp}</p>
                </div>
              ))}
            </div>
          </>
        );
      case "stakeholder-matrix":
        return (
          <>
            <p className="muted" style={{ maxWidth: 640, marginBottom: 16 }}>
              Plot each stakeholder on power vs. interest, then match your effort to the quadrant. Set
              Power and Interest for each person on your project's Stakeholders section and Tasketra draws this
              grid for you, ready to print.
            </p>
            <div className="resource-grid">
              {quadrants.map((s) => (
                <div className="resource-card" key={s.name}>
                  <h3 className="heading-sm">{s.name}</h3>
                  <p className="muted" style={{ fontSize: 13, marginBottom: 8 }}>{s.axis}</p>
                  <p>{s.strategy}</p>
                </div>
              ))}
            </div>
          </>
        );
      case "guides":
      case "register-guides": {
        const list = def.id === "guides" ? learnGuides : registerGuides;
        return (
          <ul className="rg-list rg-plain" aria-label={def.title}>
            {list.map((a) => (
              <RegisterRow
                key={a.slug}
                title={<Link to={`/app/resources?article=${a.slug}`}>{a.title}</Link>}
                meta={<>{a.blurb} <FamilyChip family={a.family} /></>}
              />
            ))}
          </ul>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="project-shell">
      <AppSidebar />

      <main id="main-content" className="project-main">
        <ContentSheet>
        <PageHeader
          title="Learn"
          subtitle="Guides, templates, and plain-English reference for running a project. Start with the Getting started path if you are new; the guides are the same ones the app's sections link to from their How this works notes."
        />

        <div className="inline-form" style={{ marginBottom: 20, alignItems: "center" }}>
          <button type="button" className="btn btn-ghost" onClick={replayTour} disabled={replaying}>
            {replaying ? "Loading..." : "Replay the tour"}
          </button>
          {replayNotice && <span className="muted" style={{ fontSize: 13 }}>{replayNotice}</span>}
        </div>

        <div className="inline-form" style={{ marginBottom: 20, alignItems: "center" }}>
          <span style={{ fontSize: 14 }}>
            <strong>The Tasketra newsletter:</strong> practical project management that fits on one page, twice a week.{" "}
            <a href="https://tasketra.substack.com" target="_blank" rel="noreferrer">Subscribe free on Substack</a>
          </span>
        </div>

        <input aria-label="Search this page"
          placeholder="Search everything on this page..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ marginBottom: 28, maxWidth: 360 }}
        />

        {!searching && (
          <>
            <section className="learn-continue" aria-label="Your Getting started progress">
              <LevelVial done={PATH.filter((a) => doneSlugs.includes(a.slug)).length} total={PATH.length} />
              <p className="learn-continue-text">
                {PATH.every((a) => doneSlugs.includes(a.slug)) ? (
                  <>You finished the Getting started path. The shelves below go deeper on every topic.</>
                ) : (
                  <>
                    You&rsquo;re {PATH.filter((a) => doneSlugs.includes(a.slug)).length} of {PATH.length} through
                    Getting started. Next up: <strong>{PATH.find((a) => !doneSlugs.includes(a.slug))?.title}</strong>.
                  </>
                )}
              </p>
              {!PATH.every((a) => doneSlugs.includes(a.slug)) && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const next = PATH.find((a) => !doneSlugs.includes(a.slug));
                    if (!next) return;
                    setOpenLesson(next.slug);
                    window.setTimeout(() => {
                      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
                      document.getElementById(`lesson-${next.slug}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
                    }, 0);
                  }}
                >
                  Continue
                </button>
              )}
            </section>

            <section aria-label="Getting started path">
              <h2 className="learn-path-title">Getting started</h2>
              <ol className="learn-lessons">
                {PATH.map((a, i) => (
                  <PathLesson
                    key={a.slug}
                    article={a}
                    index={i}
                    project={firstProject}
                    open={openLesson === a.slug}
                    done={doneSlugs.includes(a.slug)}
                    onToggle={() => setOpenLesson((cur) => (cur === a.slug ? null : a.slug))}
                    onComplete={(slug) => setDoneSlugs(markLearnDone(slug))}
                  />
                ))}
              </ol>
            </section>
          </>
        )}

        {!searching && (
          <div className="hub-doors">
            {DOORS.map((d) => (
              <button key={d.id} type="button" className="hub-door" onClick={() => openDoor(d)}>
                <span className="hub-door-title">{d.title}</span>
                <span className="hub-door-blurb">{d.blurb}</span>
                <span className="hub-door-count">{d.sections.length} sections, open them all</span>
              </button>
            ))}
          </div>
        )}

        {nothingMatches && <p className="muted">Nothing matches "{query}".</p>}

        {DOORS.map((door) => {
          const visible = door.sections.filter((s) => showById[s.id]);
          if (visible.length === 0) return null;
          return (
            <div key={door.id} className="hub-door-group" id={`door-${door.id}`}>
              <div className="hub-door-head">
                <span className="hub-door-head-title">{door.title}</span>
                <span className="hub-door-head-blurb">{door.blurb}</span>
              </div>
              {visible.map((def) => (
                <HubSection key={def.id} def={def} open={isOpen(def.id)} onToggle={() => toggleSection(def.id)}>
                  {sectionBody(def)}
                </HubSection>
              ))}
            </div>
          );
        })}

        <ApplyTemplateDrawer open={applyTemplateId !== null} onClose={() => setApplyTemplateId(null)} templateId={applyTemplateId ?? undefined} />
        </ContentSheet>
      </main>
    </div>
  );
}
