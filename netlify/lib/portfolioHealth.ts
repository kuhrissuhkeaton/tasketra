// A one-glance health read per project for the portfolio dashboard --
// deliberately the same weighted-score shape as src/lib/capacity.ts's
// capacityLevel, for the same reason: a handful of independently-alarming
// signals (overdue work, a critical issue, budget running hot, a goal
// that's off track) should each be able to tip the verdict on their own,
// not get averaged away by everything that's fine.
//
// This is the ONE status computation in the app (Step 1 plan §2.3): every
// surface, filter, count, recap and export reads the verdict produced
// here, via gatherHealthInputs (netlify/lib/healthInputs.ts) — endpoints
// never assemble the inputs by hand any more.
//
// The input list is CLOSED (plan §2.3 C5): overdue tasks, high issues,
// high risks, off-track / at-risk objectives, and CPI/SPI behind the
// plan. Waiting decisions and days-since-update are attention signals,
// NOT health inputs — they belong to the needs-attention worklist, and
// adding them here by the back door would make the verdict answer a
// question it was never asked. Weights, thresholds and forcing rules are
// pinned by netlify/lib/__tests__/portfolioHealth.characterisation.test.ts;
// changing them is a product decision, never a refactor side effect.

export type ProjectHealthLevel = "on_track" | "at_risk" | "off_track";

export type ProjectHealthInput = {
  overdueTasks: number;
  highRisks: number;
  highIssues: number;
  cpi: number | null; // cost performance index, null when no budget baseline is set
  spi: number | null; // schedule performance index
  offTrackObjectives: number;
  atRiskObjectives: number;
};

/**
 * One reason the verdict is what it is, as a code + count. Reason codes
 * are the single source from which every surface builds its phrase line
 * (plan §2.3 C1/C3 — the phrase text lives in src/lib/healthLabels.ts),
 * so a pill and its reasons can never disagree: both come from this one
 * return value. Only inputs that actually contributed appear; the order
 * is the closed list's order in the plan (overdue, issues, risks,
 * objectives, budget), not a ranking.
 */
export type ProjectHealthReasonCode =
  | "overdue_tasks"
  | "high_issues"
  | "high_risks"
  | "off_track_objectives"
  | "at_risk_objectives"
  | "budget_behind";

export type ProjectHealthReason = { code: ProjectHealthReasonCode; count: number };

export type ProjectHealthResult = {
  health: ProjectHealthLevel;
  /** The weighted score behind the verdict. Never displayed (plan C1). */
  score: number;
  reasons: ProjectHealthReason[];
};

export function projectHealth(input: ProjectHealthInput): ProjectHealthResult {
  const budgetBehind = (input.cpi !== null && input.cpi < 0.9) || (input.spi !== null && input.spi < 0.9);
  const score =
    input.overdueTasks * 2 +
    input.highIssues * 3 +
    input.highRisks * 1.5 +
    input.offTrackObjectives * 3 +
    input.atRiskObjectives * 1 +
    (budgetBehind ? 3 : 0);

  const reasons: ProjectHealthReason[] = [];
  if (input.overdueTasks > 0) reasons.push({ code: "overdue_tasks", count: input.overdueTasks });
  if (input.highIssues > 0) reasons.push({ code: "high_issues", count: input.highIssues });
  if (input.highRisks > 0) reasons.push({ code: "high_risks", count: input.highRisks });
  if (input.offTrackObjectives > 0) reasons.push({ code: "off_track_objectives", count: input.offTrackObjectives });
  if (input.atRiskObjectives > 0) reasons.push({ code: "at_risk_objectives", count: input.atRiskObjectives });
  if (budgetBehind) reasons.push({ code: "budget_behind", count: 1 });

  if (score >= 8 || input.highIssues >= 1 || input.offTrackObjectives >= 1) return { health: "off_track", score, reasons };
  if (score >= 2) return { health: "at_risk", score, reasons };
  return { health: "on_track", score, reasons };
}
