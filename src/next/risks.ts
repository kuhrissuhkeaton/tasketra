// Risks and decisions (mockup R3): wording, ordering and the risk map.
// Pure, so it is tested without a browser.
import type { Assumption, Decision, Dependency, Issue, Risk } from "../lib/api";
import { activeRisks as orderRisks, openDecisions as orderDecisions } from "./ordering";

export type Level = Risk["probability"];
export const LEVELS: Level[] = ["low", "medium", "high"];
export const LEVEL_LABEL: Record<Level, string> = { low: "Low", medium: "Medium", high: "High" };

export const RISK_STATUS_LABEL: Record<Risk["status"], string> = { open: "Open", monitoring: "Watching", resolved: "Closed" };
export const ISSUE_STATUS_LABEL: Record<Issue["status"], string> = { open: "Open", in_progress: "Being fixed", resolved: "Fixed" };
export const SEVERITY_LABEL: Record<Issue["severity"], string> = { low: "Low", medium: "Medium", high: "High", critical: "Critical" };
export const ASSUMPTION_STATUS_LABEL: Record<Assumption["status"], string> = { unconfirmed: "Not checked yet", confirmed: "Confirmed", invalidated: "Turned out false" };

const SEV_RANK: Record<Issue["severity"], number> = { low: 1, medium: 2, high: 3, critical: 4 };

/** Open and watched risks, worst first (likelihood times impact), then oldest. */
export function activeRisks(risks: Risk[]): Risk[] {
  return orderRisks(risks);
}

export function openDecisions(items: Decision[]): Decision[] {
  return orderDecisions(items);
}

export function activeIssues(issues: Issue[]): Issue[] {
  return issues.filter((i) => i.status !== "resolved").sort((a, b) => SEV_RANK[b.severity] - SEV_RANK[a.severity] || a.created_at.localeCompare(b.created_at));
}

export function activeAssumptions(items: Assumption[]): Assumption[] {
  return items.filter((a) => a.status !== "confirmed").sort((a, b) => (a.check_by ?? "9999").localeCompare(b.check_by ?? "9999") || a.created_at.localeCompare(b.created_at));
}


/** Who a decision is waiting on, in a few words. */
export function waitingOn(d: Decision): string {
  if (d.owner?.name) return d.owner.name;
  if (d.recipients.length === 0) return "No one asked yet";
  if (d.recipients.length === 1) return d.recipients[0].name;
  return `${d.recipients[0].name} and ${d.recipients.length - 1} more`;
}

/** Counts of active risks by likelihood (columns) and impact (rows), high impact first. */
export function riskMap(risks: Risk[]): { impact: Level; cells: { likelihood: Level; count: number }[] }[] {
  const active = risks.filter((r) => r.status !== "resolved");
  return [...LEVELS].reverse().map((impact) => ({
    impact,
    cells: LEVELS.map((likelihood) => ({ likelihood, count: active.filter((r) => r.impact === impact && r.probability === likelihood).length })),
  }));
}

/** "If X, then Y." from the two halves of the add-a-risk sentence. */
export function riskSentence(cause: string, effect: string): string | null {
  const c = cause.trim().replace(/^if\s+/i, "").replace(/[.,]+$/, "");
  const e = effect.trim().replace(/^then\s+/i, "").replace(/[.]+$/, "");
  if (!c || !e) return null;
  return `If ${c}, then ${e}.`;
}

// Dependencies: things the project waits on from someone else.
export const DEP_STATUS_LABEL: Record<Dependency["status"], string> = { blocked: "Waiting", in_progress: "On its way", resolved: "Resolved" };
export const DEP_DIRECTION_LABEL: Record<Dependency["direction"], string> = { internal: "Inside the organization", external: "Outside the organization" };

/** Dependencies still to come, soonest needed first, undated last. */
export function activeDependencies(items: Dependency[]): Dependency[] {
  return items.filter((d) => d.status !== "resolved")
    .sort((a, b) => (a.needed_by ?? "9999").localeCompare(b.needed_by ?? "9999") || a.created_at.localeCompare(b.created_at));
}

/** Resolved dependencies, most recent first. */
export function resolvedDependencies(items: Dependency[]): Dependency[] {
  return items.filter((d) => d.status === "resolved")
    .sort((a, b) => (b.resolved_at ?? b.updated_at).localeCompare(a.resolved_at ?? a.updated_at));
}

/** True when a dependency is still open and its needed-by day has passed. */
export function dependencyLate(d: Dependency, today: string): boolean {
  return d.status !== "resolved" && !!d.needed_by && d.needed_by.slice(0, 10) < today;
}
