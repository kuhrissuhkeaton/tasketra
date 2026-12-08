// Programs (mockup R28): several projects in one view, with the totals and
// the few things the program lead should look at. Pure, so it can be tested
// without rendering. Every number comes from data the app already has: the
// portfolio summary (health, progress, budget, milestones, risks,
// decisions) and Workload (who is on the work, and who is over capacity).
import type { PortfolioData, PortfolioProjectSummary, Program, WorkloadData } from "../lib/api";
import { fmtDay } from "../lib/format";
import { healthReasonsLine } from "../lib/healthLabels";
import { healthWords, progressPercent, progressWords, projectHref } from "./project";
import { NEXT_BASE } from "./nav";
import { UNASSIGNED, capacityMap, hoursGrid } from "./workload";
import { addDays } from "./schedule";

/** "$9.35M", "$1.7M", "$400K", "$950". Short money for tiles and tables. */
export function moneyShort(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "--";
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  const trim = (v: number, places: number) => String(Number(v.toFixed(places)));
  if (a >= 1_000_000_000) return `${sign}$${trim(a / 1_000_000_000, 2)}B`;
  if (a >= 1_000_000) return `${sign}$${trim(a / 1_000_000, 2)}M`;
  if (a >= 10_000) return `${sign}$${trim(a / 1_000, 0)}K`;
  if (a >= 1_000) return `${sign}$${trim(a / 1_000, 1)}K`;
  return `${sign}$${Math.round(a)}`;
}

export type ProgramRow = {
  id: string;
  name: string;
  href: string;
  closed: boolean;
  health: { label: string; kind: "ok" | "soon" | "late" } | null;
  healthKey: PortfolioProjectSummary["health"] | null;
  why: string;
  percent: number;
  progress: string;
  budget: number | null;
  spent: number;
  spentPercent: number | null;
  milestone: { title: string; date: string } | null;
};

/** One row per project in the program, in the program's order. A project the
 *  portfolio does not return (not loaded yet, or just closed) still shows, by name. */
export function programRows(program: Program, portfolio: Pick<PortfolioData, "projects" | "upcomingMilestones">): ProgramRow[] {
  const byId = new Map(portfolio.projects.map((p) => [p.id, p]));
  return program.projects.map((pp) => {
    const p = byId.get(pp.id);
    const closed = Boolean(pp.closedAt ?? p?.closed_at);
    const next = portfolio.upcomingMilestones
      .filter((m) => m.projectId === pp.id)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    const budget = p?.bac ?? null;
    const spent = p?.ac ?? 0;
    return {
      id: pp.id,
      name: p?.name ?? pp.name,
      href: projectHref(pp.id),
      closed,
      health: closed || !p ? null : healthWords(p.health),
      healthKey: closed || !p ? null : p.health,
      why: p ? healthReasonsLine(p.healthReasons) : "",
      percent: p ? progressPercent(p) : 0,
      progress: p ? progressWords(p) : "No tasks yet",
      budget,
      spent,
      spentPercent: budget && budget > 0 ? Math.round((spent / budget) * 100) : null,
      milestone: next ? { title: next.title, date: next.date } : null,
    };
  });
}

export type ProgramPeople = { names: string[]; over: string[] };

/** Everyone with open work in the program's projects, and which of them are
 *  over their weekly hours in any of the next four weeks (counting all their
 *  work, not only this program's: that is what makes someone overloaded). */
export function programPeople(workload: WorkloadData | null, projectIds: string[], todayKey: string): ProgramPeople {
  if (!workload) return { names: [], over: [] };
  const ids = new Set(projectIds);
  const names = [...new Set(workload.tasks.filter((t) => ids.has(t.projectId) && t.owner !== UNASSIGNED).map((t) => t.owner))].sort((a, b) => a.localeCompare(b));
  const { people } = hoursGrid(workload.tasks, workload.windowStart, todayKey, capacityMap(workload.capacity), undefined, workload.timeOff);
  const overAll = new Set(people.filter((r) => r.weeks.some((h, i) => { const c = r.weekCapacity[i]; return c !== null && h > c + 0.05; })).map((r) => r.owner));
  return { names, over: names.filter((n) => overAll.has(n)) };
}

export type ProgramStats = {
  projects: number; onTrack: number;
  budget: number; spent: number; hasBudget: boolean;
  people: number; over: number;
  risks: number; risksWithoutOwner: number;
};

export function programStats(rows: ProgramRow[], risks: PortfolioData["openRisks"], people: ProgramPeople): ProgramStats {
  const ids = new Set(rows.map((r) => r.id));
  const mine = (risks ?? []).filter((r) => ids.has(r.projectId));
  return {
    projects: rows.length,
    onTrack: rows.filter((r) => r.healthKey === "on_track").length,
    budget: rows.reduce((n, r) => n + (r.budget ?? 0), 0),
    spent: rows.reduce((n, r) => n + r.spent, 0),
    hasBudget: rows.some((r) => r.budget !== null && r.budget > 0),
    people: people.names.length,
    over: people.over.length,
    risks: mine.length,
    risksWithoutOwner: mine.filter((r) => !r.ownerName || !r.ownerName.trim()).length,
  };
}

export type LeadItem = { key: string; text: string; href: string; link: string };

const STATE_WORD: Record<string, string> = { off_track: "is behind", at_risk: "is at risk" };

/**
 * "Needs the program lead": projects behind or at risk (and why), decisions
 * due within two weeks or already late, people over capacity, and risks
 * with nobody looking after them. Most serious first, at most `max`.
 */
export function needsLead(
  rows: ProgramRow[],
  data: Pick<PortfolioData, "openDecisions" | "openRisks">,
  people: ProgramPeople,
  todayKey: string,
  max = 6,
): LeadItem[] {
  const ids = new Set(rows.map((r) => r.id));
  const out: LeadItem[] = [];
  const worst = [...rows].filter((r) => r.healthKey === "off_track" || r.healthKey === "at_risk")
    .sort((a, b) => (a.healthKey === "off_track" ? 0 : 1) - (b.healthKey === "off_track" ? 0 : 1));
  for (const r of worst) {
    out.push({ key: `p-${r.id}`, text: `${r.name} ${STATE_WORD[r.healthKey!]}${r.why ? `: ${r.why}` : ""}.`, href: r.href, link: `Open ${r.name}` });
  }
  if (people.over.length > 0) {
    const who = people.over.length === 1 ? `${people.over[0]} is` : `${people.over.slice(0, -1).join(", ")} and ${people.over[people.over.length - 1]} are`;
    out.push({ key: "over", text: `${who} over capacity in the next four weeks.`, href: `${NEXT_BASE}/workload`, link: "Open workload" });
  }
  const soon = addDays(todayKey, 14);
  for (const d of (data.openDecisions ?? []).filter((d) => ids.has(d.projectId) && d.deadline && d.deadline.slice(0, 10) <= soon)
    .sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? ""))) {
    const day = d.deadline!.slice(0, 10);
    const when = day < todayKey ? `was due ${fmtDay(day, { year: false })}` : day === todayKey ? "is due today" : `is due ${fmtDay(day, { year: false })}`;
    out.push({ key: `d-${d.id}`, text: `${d.projectName} is waiting on a decision: ${d.title}. It ${when}.`, href: projectHref(d.projectId, "decisions"), link: "Open decisions" });
  }
  const ownerless = (data.openRisks ?? []).filter((r) => ids.has(r.projectId) && !(r.ownerName ?? "").trim());
  if (ownerless.length > 0) {
    const first = ownerless[0];
    out.push({
      key: "risks",
      text: ownerless.length === 1 ? `1 risk has no owner: ${first.title} (${first.projectName}).` : `${ownerless.length} risks have no owner, starting with ${first.title} (${first.projectName}).`,
      href: projectHref(first.projectId, "risks"),
      link: "Give them owners",
    });
  }
  return out.slice(0, max);
}

/** The program as plain text, to paste into an email or a document. */
export function programReportText(program: Pick<Program, "name" | "leadName">, rows: ProgramRow[], stats: ProgramStats, items: LeadItem[], todayKey: string): string {
  const lines = [
    `${program.name}: program report, ${fmtDay(todayKey)}`,
    program.leadName ? `Program lead: ${program.leadName}` : "",
    "",
    `${stats.projects} ${stats.projects === 1 ? "project" : "projects"}, ${stats.onTrack} on track.`,
    stats.hasBudget ? `Total budget ${moneyShort(stats.budget)}, ${moneyShort(stats.spent)} spent.` : "No budgets set yet.",
    `${stats.people} ${stats.people === 1 ? "person" : "people"} involved${stats.over ? `, ${stats.over} over capacity` : ""}.`,
    `${stats.risks} open ${stats.risks === 1 ? "risk" : "risks"}${stats.risksWithoutOwner ? `, ${stats.risksWithoutOwner} without an owner` : ""}.`,
    "",
    "Projects",
    ...rows.map((r) => `- ${r.name}: ${r.closed ? "Closed" : r.health?.label ?? "Health not known yet"}, ${r.percent}% done${r.budget ? `, ${moneyShort(r.spent)} of ${moneyShort(r.budget)} spent` : ""}${r.milestone ? `, next: ${r.milestone.title} on ${fmtDay(r.milestone.date, { year: false })}` : ""}.`),
  ];
  if (items.length) lines.push("", "Needs the program lead", ...items.map((i) => `- ${i.text}`));
  return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").replace(/^\n+/, "").trim();
}
