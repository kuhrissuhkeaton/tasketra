import { describe, it, expect } from "vitest";
import { projectHealth } from "../portfolioHealth.ts";

const BASE = { overdueTasks: 0, highRisks: 0, highIssues: 0, cpi: null, spi: null, offTrackObjectives: 0, atRiskObjectives: 0 };

describe("projectHealth", () => {
  it("is on_track when nothing is alarming", () => {
    expect(projectHealth(BASE).health).toBe("on_track");
  });

  it("a single critical/high issue always forces off_track on its own", () => {
    expect(projectHealth({ ...BASE, highIssues: 1 }).health).toBe("off_track");
  });

  it("an off-track objective always forces off_track on its own", () => {
    expect(projectHealth({ ...BASE, offTrackObjectives: 1 }).health).toBe("off_track");
  });

  it("a couple of overdue tasks alone is at_risk, not off_track", () => {
    expect(projectHealth({ ...BASE, overdueTasks: 2 }).health).toBe("at_risk");
  });

  it("running behind on both cost and schedule (CPI and SPI below 0.9) reads as at_risk", () => {
    expect(projectHealth({ ...BASE, cpi: 0.7, spi: 0.8 }).health).toBe("at_risk");
  });

  it("a pile of smaller warning signs together escalates to off_track", () => {
    expect(projectHealth({ ...BASE, overdueTasks: 3, highRisks: 2, atRiskObjectives: 2 }).health).toBe("off_track");
  });

  it("a healthy CPI/SPI at or above 0.9 doesn't count against a project", () => {
    expect(projectHealth({ ...BASE, cpi: 0.95, spi: 1.1 }).health).toBe("on_track");
  });

  // R3 (plan §2.3 C1): the engine returns its score and its reasons with
  // the verdict, so a pill and its phrase line can never disagree.
  it("returns the score and one reason per contributing input, in closed-list order", () => {
    const r = projectHealth({ ...BASE, overdueTasks: 3, highIssues: 1, highRisks: 2, cpi: 0.8 });
    expect(r.score).toBe(3 * 2 + 1 * 3 + 2 * 1.5 + 3);
    expect(r.reasons).toEqual([
      { code: "overdue_tasks", count: 3 },
      { code: "high_issues", count: 1 },
      { code: "high_risks", count: 2 },
      { code: "budget_behind", count: 1 },
    ]);
  });

  it("an on-track project with a lone high risk still reports that reason (score 1.5)", () => {
    const r = projectHealth({ ...BASE, highRisks: 1 });
    expect(r.health).toBe("on_track");
    expect(r.score).toBe(1.5);
    expect(r.reasons).toEqual([{ code: "high_risks", count: 1 }]);
  });

  it("a clean project has an empty reason list", () => {
    expect(projectHealth(BASE).reasons).toEqual([]);
  });
});
