// Reports (mockups R6 report builder, R20 board summary): a one-page summary
// written from the project's own data, shaped by who it is for. Pure: every
// input is passed in, so it is tested without rendering.
//
// It depends on nothing from the browser API client, only on the small
// shapes below, so the server builds the emailed report with this same code
// (netlify/lib/reportSchedule.ts). The app's full objects fit these shapes.
import { fmtDay, fmtMoney } from "../lib/format";
import { HEALTH_LABEL } from "../lib/healthLabels";
import { STAGE_LABEL, type StageKey } from "./stageLabels";
import { activeRisks, openDecisions } from "./ordering";

type ProjectStage = StageKey;
type Level = "low" | "medium" | "high";
type Risk = { id: string; title: string; status: string; probability: Level; impact: Level; owner_name?: string | null; created_at: string };
type Decision = { title: string; status: string; deadline: string | null; created_at: string };
type Task = { status: string; owner_name?: string | null; due_date: string | null };
type StageData = { stage: ProjectStage; checklist: { done: number; total: number } };
type PortfolioProjectSummary = {
  name: string; stage: ProjectStage; closed_at?: string | null; health: "on_track" | "at_risk" | "off_track";
  doneTasks: number; totalTasks: number; overdueTasks: number; bac?: number | null; ac?: number;
};

export type Audience = "sponsor" | "team" | "client" | "me";
export type Section = "health" | "progress" | "budget" | "risks" | "decisions" | "workload";

export const AUDIENCES: { key: Audience; label: string; prepared: string }[] = [
  { key: "sponsor", label: "Executive sponsor", prepared: "Prepared for the executive sponsor." },
  { key: "team", label: "Team", prepared: "Prepared for the project team." },
  { key: "client", label: "Client", prepared: "Prepared for the client." },
  { key: "me", label: "Just me", prepared: "A summary for your own notes." },
];

export const SECTIONS: { key: Section; label: string }[] = [
  { key: "health", label: "Health" },
  { key: "progress", label: "Progress" },
  { key: "budget", label: "Budget" },
  { key: "risks", label: "Risks" },
  { key: "decisions", label: "Decisions" },
  { key: "workload", label: "Workload" },
];

/** What each reader gets by default. Executives get short, plain results. */
export function defaultSections(a: Audience): Section[] {
  switch (a) {
    case "sponsor": return ["health", "progress", "budget", "risks", "decisions"];
    case "team": return ["health", "progress", "risks", "decisions", "workload"];
    case "client": return ["health", "progress", "decisions"];
    case "me": return SECTIONS.map((s) => s.key);
  }
}

/** How many risks to list: a short list for executives and clients. */
export function riskLimit(a: Audience): number {
  return a === "sponsor" || a === "client" ? 2 : 5;
}

/** "$5.15M", "$468K", "$950". Written out by hand: no locale formatting here. */
export function compactMoney(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "--";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const trim = (v: number, digits: number) => String(Number(v.toFixed(digits)));
  if (abs >= 1_000_000) return `${sign}$${trim(abs / 1_000_000, 2)}M`;
  if (abs >= 10_000) return `${sign}$${trim(abs / 1_000, 0)}K`;
  return fmtMoney(n);
}

const STAGES: ProjectStage[] = ["initiate", "plan", "execute", "close"];

export type StageBar = { stage: ProjectStage; label: string; percent: number; current: boolean };

/**
 * Progress by stage: stages before the current one are done, the current one
 * is as far along as its checklist, and the ones after have not started.
 */
export function stageProgress(current: ProjectStage, checklist: StageData["checklist"], closed: boolean): StageBar[] {
  const at = STAGES.indexOf(current);
  return STAGES.map((stage, i) => ({
    stage,
    label: STAGE_LABEL[stage],
    percent: closed || i < at ? 100 : i > at ? 0 : checklist.total > 0 ? Math.round((checklist.done / checklist.total) * 100) : 0,
    current: !closed && i === at,
  }));
}

/** "Plan is 64% complete. 3 tasks are late. Nothing is blocked." */
export function whereWeAre(input: { stage: ProjectStage; closed: boolean; stagePercent: number; overdue: number; blocked: number }): string {
  if (input.closed) return "The project is closed. Every stage is complete.";
  const parts = [`${STAGE_LABEL[input.stage]} is ${input.stagePercent}% complete.`];
  if (input.overdue > 0) parts.push(`${input.overdue} ${input.overdue === 1 ? "task is" : "tasks are"} late.`);
  if (input.blocked > 0) parts.push(`${input.blocked} ${input.blocked === 1 ? "task is" : "tasks are"} blocked.`);
  if (input.overdue === 0 && input.blocked === 0) parts.push("Nothing is late or blocked.");
  return parts.join(" ");
}

export type RiskLine = { id: string; text: string; level: "High" | "Medium" | "Low" };

const LEVEL_WORD = { high: "High", medium: "Medium", low: "Low" } as const;

/** The worst open risks, each with its owner (or a plain note that it has none). */
export function topRisks(risks: Risk[], limit: number): { lines: RiskLine[]; high: number; total: number; unowned: number } {
  const active = activeRisks(risks);
  const high = active.filter((r) => r.probability === "high" || r.impact === "high").length;
  const lines = active.slice(0, limit).map((r) => ({
    id: r.id,
    text: `${r.title.replace(/[.]+$/, "")}. ${r.owner_name?.trim() ? `Owner: ${r.owner_name.trim()}.` : "No owner yet."}`,
    level: LEVEL_WORD[r.impact],
  }));
  return { lines, high, total: active.length, unowned: active.filter((r) => !r.owner_name?.trim()).length };
}

/** "What we need from you": open decisions, soonest deadline first. */
export function decisionLines(decisions: Decision[]): string[] {
  return openDecisions(decisions).map((d) => `${d.title.replace(/[.?]+$/, "")}${d.deadline ? `, by ${fmtDay(d.deadline, { year: false })}` : ""}.`);
}

export type BudgetSummary = { total: string; spentPercent: number | null; spent: string } | null;

export function budgetSummary(p: Pick<PortfolioProjectSummary, "bac" | "ac">): BudgetSummary {
  if (p.bac === null || p.bac === undefined) return null;
  const ac = p.ac ?? 0;
  return { total: compactMoney(p.bac), spent: compactMoney(ac), spentPercent: p.bac > 0 ? Math.round((ac / p.bac) * 100) : null };
}

export type WorkloadLine = { owner: string; open: number; late: number };

/** Open tasks per person, busiest first; work with no owner listed last. */
export function workloadLines(tasks: Task[], todayKey: string, limit = 6): WorkloadLine[] {
  const by = new Map<string, WorkloadLine>();
  for (const t of tasks) {
    if (t.status === "done") continue;
    const owner = t.owner_name?.trim() || "No owner";
    const row = by.get(owner) ?? { owner, open: 0, late: 0 };
    row.open++;
    if (t.due_date && t.due_date.slice(0, 10) < todayKey) row.late++;
    by.set(owner, row);
  }
  const rows = [...by.values()].sort((a, b) => Number(a.owner === "No owner") - Number(b.owner === "No owner") || b.open - a.open || a.owner.localeCompare(b.owner));
  return rows.slice(0, limit);
}

export type BoardReport = {
  projectName: string;
  prepared: string;
  weekOf: string;
  health: { label: string; kind: "ok" | "soon" | "late" } | null;
  tasks: { done: number; total: number };
  stages: StageBar[];
  where: string;
  budget: BudgetSummary;
  risks: ReturnType<typeof topRisks>;
  needs: string[];
  workload: WorkloadLine[];
};

const HEALTH_KIND = { on_track: "ok", at_risk: "soon", off_track: "late" } as const;

/** Monday of the week holding `todayKey`. */
export function mondayOf(todayKey: string): string {
  const d = new Date(`${todayKey}T00:00:00Z`);
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return d.toISOString().slice(0, 10);
}

export function buildReport(input: {
  summary: PortfolioProjectSummary;
  stage: StageData;
  risks: Risk[];
  decisions: Decision[];
  tasks: Task[];
  audience: Audience;
  todayKey: string;
}): BoardReport {
  const { summary, stage, audience, todayKey } = input;
  const closed = !!summary.closed_at;
  const current = summary.stage ?? stage.stage;
  const stages = stageProgress(current, stage.checklist, closed);
  const blocked = input.tasks.filter((t) => t.status === "blocked").length;
  return {
    projectName: summary.name,
    prepared: AUDIENCES.find((a) => a.key === audience)!.prepared,
    weekOf: `Week of ${fmtDay(mondayOf(todayKey))}`,
    health: closed ? null : { label: HEALTH_LABEL[summary.health], kind: HEALTH_KIND[summary.health] },
    tasks: { done: summary.doneTasks, total: summary.totalTasks },
    stages,
    where: whereWeAre({ stage: current, closed, stagePercent: stages.find((s) => s.stage === current)!.percent, overdue: summary.overdueTasks, blocked }),
    budget: budgetSummary(summary),
    risks: topRisks(input.risks, riskLimit(audience)),
    needs: decisionLines(input.decisions),
    workload: workloadLines(input.tasks, todayKey),
  };
}

/** The report as plain text, for pasting into an email or chat. */
export function reportAsText(r: BoardReport, sections: Section[]): string {
  const has = (s: Section) => sections.includes(s);
  const out = [r.projectName, `${r.weekOf}. ${r.prepared}`, ""];
  if (has("health") && r.health) out.push(`Overall: ${r.health.label}.`);
  if (has("progress")) {
    out.push(`Tasks done: ${r.tasks.done} of ${r.tasks.total}.`, r.where);
    out.push(`Progress by stage: ${r.stages.map((s) => `${s.label} ${s.percent}%`).join(", ")}.`);
  }
  if (has("budget") && r.budget) out.push(`Budget: ${r.budget.total}${r.budget.spentPercent !== null ? `, ${r.budget.spentPercent}% spent` : ""}.`);
  if (has("decisions") && r.needs.length) out.push("", "What we need from you:", ...r.needs.map((n, i) => `${i + 1}. ${n}`));
  if (has("risks") && r.risks.lines.length) out.push("", "Top risks:", ...r.risks.lines.map((l, i) => `${i + 1}. ${l.text} (${l.level} impact)`));
  if (has("workload") && r.workload.length) out.push("", "Open work by person:", ...r.workload.map((w) => `${w.owner}: ${w.open} open${w.late ? `, ${w.late} late` : ""}.`));
  return out.join("\n");
}
