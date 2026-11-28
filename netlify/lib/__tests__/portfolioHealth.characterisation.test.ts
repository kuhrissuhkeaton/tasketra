// R3 characterisation tests — written BEFORE the status-engine refactor
// (Step 1 Foundation Plan §2.7: "engine unit tests pinning current weights
// and forcing rules so the {health, score, reasons} refactor is proven
// behaviour-preserving"). Every verdict below was derived by hand from the
// shipped formula in netlify/lib/portfolioHealth.ts at e20215d:
//
//   score = overdue*2 + highIssues*3 + highRisks*1.5 + offTrackObj*3
//         + atRiskObj*1 + (CPI or SPI < 0.9 ? 3 : 0)
//   off_track if score >= 8 OR highIssues >= 1 OR offTrackObjectives >= 1
//   at_risk   if score >= 2
//   on_track  otherwise
//
// The refactor changes the RETURN SHAPE only (verdict + score + reason
// codes). If any expectation in this file has to change during R3, the
// refactor moved a verdict — that is a release-blocking finding, not a
// test to update.
import { describe, it, expect } from "vitest";
import { projectHealth, type ProjectHealthInput } from "../portfolioHealth.ts";

const BASE: ProjectHealthInput = {
  overdueTasks: 0, highRisks: 0, highIssues: 0,
  cpi: null, spi: null, offTrackObjectives: 0, atRiskObjectives: 0,
};
const inp = (over: Partial<ProjectHealthInput>): ProjectHealthInput => ({ ...BASE, ...over });

// The verdict as a plain level, whatever shape the engine returns: this
// file was written when projectHealth returned the level directly, and
// the accessor keeps the pinned verdicts readable across the refactor.
const verdict = (input: ProjectHealthInput): string => {
  const r: any = projectHealth(input as any);
  return typeof r === "string" ? r : r.health;
};

describe("projectHealth — characterisation (verdicts pinned at e20215d)", () => {
  it("empty project: on_track", () => {
    expect(verdict(inp({}))).toBe("on_track");
  });

  it("1 overdue task: score 2 → at_risk (the >= 2 threshold itself)", () => {
    expect(verdict(inp({ overdueTasks: 1 }))).toBe("at_risk");
  });

  it("2 overdue tasks: score 4 → at_risk", () => {
    expect(verdict(inp({ overdueTasks: 2 }))).toBe("at_risk");
  });

  it("3 overdue tasks: score 6 → at_risk (just under the off-track threshold)", () => {
    expect(verdict(inp({ overdueTasks: 3 }))).toBe("at_risk");
  });

  it("4 overdue tasks: score 8 → off_track (the >= 8 threshold itself)", () => {
    expect(verdict(inp({ overdueTasks: 4 }))).toBe("off_track");
  });

  it("1 high risk: score 1.5 → on_track (a lone high risk does not tip the verdict)", () => {
    expect(verdict(inp({ highRisks: 1 }))).toBe("on_track");
  });

  it("2 high risks: score 3 → at_risk", () => {
    expect(verdict(inp({ highRisks: 2 }))).toBe("at_risk");
  });

  it("1 high issue: forced off_track despite score 3", () => {
    expect(verdict(inp({ highIssues: 1 }))).toBe("off_track");
  });

  it("1 off-track objective: forced off_track despite score 3", () => {
    expect(verdict(inp({ offTrackObjectives: 1 }))).toBe("off_track");
  });

  it("1 at-risk objective: score 1 → on_track", () => {
    expect(verdict(inp({ atRiskObjectives: 1 }))).toBe("on_track");
  });

  it("2 at-risk objectives: score 2 → at_risk", () => {
    expect(verdict(inp({ atRiskObjectives: 2 }))).toBe("at_risk");
  });

  it("CPI 0.89 alone: +3 → at_risk", () => {
    expect(verdict(inp({ cpi: 0.89 }))).toBe("at_risk");
  });

  it("SPI 0.89 alone: +3 → at_risk", () => {
    expect(verdict(inp({ spi: 0.89 }))).toBe("at_risk");
  });

  it("CPI exactly 0.9: no contribution → on_track (the < 0.9 boundary)", () => {
    expect(verdict(inp({ cpi: 0.9, spi: 0.9 }))).toBe("on_track");
  });

  it("CPI and SPI both behind: still a single +3, not +6 → at_risk", () => {
    expect(verdict(inp({ cpi: 0.7, spi: 0.8 }))).toBe("at_risk");
  });

  it("no budget baseline (null CPI/SPI): contributes nothing → on_track", () => {
    expect(verdict(inp({ cpi: null, spi: null }))).toBe("on_track");
  });

  it("mixed pile: 3 overdue + 2 high risks + 2 at-risk objectives = 11 → off_track", () => {
    expect(verdict(inp({ overdueTasks: 3, highRisks: 2, atRiskObjectives: 2 }))).toBe("off_track");
  });

  it("mixed pile at the boundary: 2 overdue + 2 high risks + 1 at-risk objective = 8 → off_track", () => {
    expect(verdict(inp({ overdueTasks: 2, highRisks: 2, atRiskObjectives: 1 }))).toBe("off_track");
  });

  it("mixed pile just under: 2 overdue + 2 high risks = 7 → at_risk", () => {
    expect(verdict(inp({ overdueTasks: 2, highRisks: 2 }))).toBe("at_risk");
  });

  // The teardown's beta-shaped disagreement inputs (findings-walk-returning
  // -user.md, 2026-11-27): the account's three projects all stated on_track
  // while the evidence verdicts were Off track / Off track / At risk. The
  // walk records verdicts, not raw input counts, so these fixtures are
  // constructed to the walk's verdicts (package R-6: the pairing follows
  // the walk's listing order) and pin the CLASSES of input behind them.
  it("beta-shaped: a project with a high issue reads off_track whatever it states", () => {
    expect(verdict(inp({ highIssues: 1, overdueTasks: 2 }))).toBe("off_track");
  });

  it("beta-shaped: a project buried in overdue work reads off_track", () => {
    expect(verdict(inp({ overdueTasks: 5, highRisks: 3 }))).toBe("off_track");
  });

  it("beta-shaped: a project slipping on dates alone reads at_risk", () => {
    expect(verdict(inp({ overdueTasks: 1, highRisks: 1 }))).toBe("at_risk");
  });
});
