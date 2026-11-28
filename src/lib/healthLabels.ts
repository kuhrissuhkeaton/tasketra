// The one set of health words. Every surface that turns a health value
// (computed or stated) into display text reads from here — Dashboard,
// Today, the health strip, the weekly report and check-in summaries — so
// "On track" can never drift into "On Track" on one screen and "on-track"
// on another.
//
// R3 (Step 1 plan §2.2/§2.3): the v156 selection policy that lived here
// (the pair of helpers that let a stated check-in status outrank the
// computed verdict) is DELETED, not deprecated. The engine verdict
// (portfolioHealth, server-side) is the headline on every surface; a
// stated status is shown only as an attributed, dated quote on line 2
// (see statedLine below). This module is also the single home for the
// reason phrases built from the engine's reason codes (C1/C3): a pill
// and its reasons can never disagree, because both come from the one
// engine return value.
export type HealthValue = "on_track" | "at_risk" | "off_track";

export const HEALTH_LABEL: Record<HealthValue, string> = {
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
};

/** Sentence-internal lowercase forms ("…is off track"), for grammar in
 *  running text — the folded-in home of the duplicate lowercase maps
 *  that used to live in WeeklySync.tsx, syncRecap.ts and needsALook.ts. */
export const HEALTH_LABEL_LOWERCASE: Record<HealthValue, string> = {
  on_track: "on track",
  at_risk: "at risk",
  off_track: "off track",
};

/**
 * One reason the engine's verdict is what it is, exactly as the server
 * returns it on the portfolio / weekly-sync payloads (the mirror of
 * ProjectHealthReason in netlify/lib/portfolioHealth.ts — keep the code
 * list in sync; the guardrail test in src/lib/__tests__ fails if a
 * surface invents its own health wording instead of using these).
 */
export type HealthReasonCode =
  | "overdue_tasks"
  | "high_issues"
  | "high_risks"
  | "off_track_objectives"
  | "at_risk_objectives"
  | "budget_behind";

export type HealthReason = { code: HealthReasonCode; count: number };

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** The phrase for one engine reason, e.g. "3 tasks overdue",
 *  "1 high risk", "spending or schedule is behind the plan". The budget
 *  phrase is deliberately human — never a bare CPI/SPI acronym (plan C5). */
export function healthReasonPhrase(reason: HealthReason): string {
  switch (reason.code) {
    case "overdue_tasks":
      return `${reason.count} ${plural(reason.count, "task", "tasks")} overdue`;
    case "high_issues":
      return `${reason.count} high ${plural(reason.count, "issue", "issues")}`;
    case "high_risks":
      return `${reason.count} high ${plural(reason.count, "risk", "risks")}`;
    case "off_track_objectives":
      return `${reason.count} ${plural(reason.count, "objective", "objectives")} off track`;
    case "at_risk_objectives":
      return `${reason.count} ${plural(reason.count, "objective", "objectives")} at risk`;
    case "budget_behind":
      return "spending or schedule is behind the plan";
  }
}

/** Line 1's reason text: the engine's phrases joined the way the
 *  contract shows them — "3 tasks overdue · 1 high risk". Empty string
 *  when the verdict has no contributing reasons (a clean on-track). */
export function healthReasonsLine(reasons: readonly HealthReason[] | null | undefined): string {
  if (!reasons || reasons.length === 0) return "";
  return reasons.map(healthReasonPhrase).join(" · ");
}

/**
 * Line 2 of the display contract (plan §2.2): the stated check-in
 * status as an attributed, dated quote — never a headline, never in a
 * pill. `formatDate` renders statedAt the surface's way (the existing
 * "Nov 24, 2026" formatter). Returns:
 *  - owner surfaces:  "You said On track · Nov 24, 2026"
 *  - non-owner surfaces: "Stated by the project owner · Nov 24, 2026"
 *  - nothing ever stated: "No check-in yet"
 * Line 2 shows even when stated and verdict agree (provenance).
 */
export function statedLine(
  p: { statedHealth?: HealthValue | null; statedAt?: string | null },
  opts: { isOwner: boolean; formatDate: (iso: string) => string },
): string {
  if (!p.statedHealth || !p.statedAt) return "No check-in yet";
  const date = opts.formatDate(p.statedAt);
  return opts.isOwner
    ? `You said ${HEALTH_LABEL[p.statedHealth]} · ${date}`
    : `Stated by the project owner · ${date}`;
}
