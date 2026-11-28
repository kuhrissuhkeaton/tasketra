// One plain-language line saying why a project is (or isn't) healthy.
// R3 (plan §2.3 C3): the health parts are built ONLY from the engine's
// reason codes on the payload (p.healthReasons, phrased by
// healthLabels.healthReasonPhrase) — never re-derived from raw counts
// here, so this line can never disagree with the pill it sits beside.
// The non-health parts (an escalation flag, decisions waiting) are
// attention signals from the same payload, kept as before.

import type { PortfolioProjectSummary } from "./api";
import { healthReasonPhrase, type HealthReasonCode } from "./healthLabels";

type Health = PortfolioProjectSummary["health"];

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Where each engine reason is fixed, for surfaces that link reason
 *  parts to tabs. Objectives have no single tab (they live on Home), so
 *  objective reasons render as plain text. */
const REASON_TAB: Partial<Record<HealthReasonCode, string>> = {
  overdue_tasks: "tasks",
  high_issues: "issues",
  high_risks: "risks",
  budget_behind: "budget",
};

export type ReasonPart = { text: string; tab?: string; nextUp?: boolean };

// v151 (Part A2): nextUp is the first unfinished item on the project's
// current STAGE checklist -- not a task. Wherever it is shown it names its
// stage so it cannot be mistaken for one. (Same labels as StageRail.)
const STAGE_LABEL: Record<PortfolioProjectSummary["stage"], string> = {
  initiate: "Initiate",
  plan: "Plan",
  execute: "Execute",
  close: "Close",
};

/** The same reasons as projectReason, as pieces, so a screen can link each one to the place that fixes it. */
export function projectReasonParts(p: PortfolioProjectSummary, openDecisions = 0): ReasonPart[] {
  const parts: ReasonPart[] = [];
  if (p.escalations.length > 0) parts.push({ text: "Needs escalation", tab: "team" });
  for (const reason of p.healthReasons ?? []) {
    const tab = REASON_TAB[reason.code];
    parts.push({ text: healthReasonPhrase(reason), ...(tab ? { tab } : {}) });
  }
  if (openDecisions > 0) parts.push({ text: `${openDecisions} ${plural(openDecisions, "decision", "decisions")} waiting`, tab: "decisions" });
  if (parts.length > 0) return parts.slice(0, 2);
  if (p.health === "off_track") return [{ text: "Off track: a critical issue, an off-track objective, or a badly overrun score" }];
  if (p.health === "at_risk") return [{ text: "Health score is at risk" }];
  if (p.totalTasks === 0) return [{ text: "No tasks yet", tab: "tasks" }];
  return [{ text: p.nextUp ? `Next up in ${STAGE_LABEL[p.stage]}: ${p.nextUp}` : "Nothing flagged", ...(p.nextUp ? { nextUp: true, ...(p.nextUpTab ? { tab: p.nextUpTab } : {}) } : {}) }];
}

export function projectReason(p: PortfolioProjectSummary, openDecisions = 0): string {
  return projectReasonParts(p, openDecisions).map((x) => x.text).join(", ");
}

const HEALTH_RANK: Record<Health, number> = { off_track: 0, at_risk: 1, on_track: 2 };

/** Worst health first, then most overdue, then name. Does not mutate the input. */
export function sortByHealth<T extends { name: string; health: Health; overdueTasks: number }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => HEALTH_RANK[a.health] - HEALTH_RANK[b.health] || b.overdueTasks - a.overdueTasks || a.name.localeCompare(b.name),
  );
}
