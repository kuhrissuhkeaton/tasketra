import { describe, it, expect } from "vitest";
import { healthReasonPhrase, healthReasonsLine, statedLine } from "../healthLabels";

// R3 (Step 1 plan §2.2/§2.3): the v156 selection policy that used to be
// tested here (headlineHealth/evidenceChallenge — a stated status
// outranking the computed verdict) is deleted. The engine verdict is
// the headline everywhere; what this module now guarantees is the
// wording of the two-line contract: reason phrases from the engine's
// reason codes (line 1) and the attributed, dated stated quote (line 2).
describe("healthReasonPhrase", () => {
  it("phrases each engine reason code with its count, singular and plural", () => {
    expect(healthReasonPhrase({ code: "overdue_tasks", count: 3 })).toBe("3 tasks overdue");
    expect(healthReasonPhrase({ code: "overdue_tasks", count: 1 })).toBe("1 task overdue");
    expect(healthReasonPhrase({ code: "high_issues", count: 2 })).toBe("2 high issues");
    expect(healthReasonPhrase({ code: "high_issues", count: 1 })).toBe("1 high issue");
    expect(healthReasonPhrase({ code: "high_risks", count: 1 })).toBe("1 high risk");
    expect(healthReasonPhrase({ code: "high_risks", count: 16 })).toBe("16 high risks");
    expect(healthReasonPhrase({ code: "off_track_objectives", count: 1 })).toBe("1 objective off track");
    expect(healthReasonPhrase({ code: "at_risk_objectives", count: 2 })).toBe("2 objectives at risk");
  });

  it("the budget reason is a human phrase, never a bare acronym", () => {
    const phrase = healthReasonPhrase({ code: "budget_behind", count: 1 });
    expect(phrase).toBe("spending or schedule is behind the plan");
    expect(phrase).not.toMatch(/CPI|SPI/);
  });
});

describe("healthReasonsLine", () => {
  it("joins phrases the way the contract shows them", () => {
    expect(
      healthReasonsLine([
        { code: "overdue_tasks", count: 3 },
        { code: "high_risks", count: 1 },
      ]),
    ).toBe("3 tasks overdue · 1 high risk");
  });

  it("is empty when the verdict has no contributing reasons", () => {
    expect(healthReasonsLine([])).toBe("");
    expect(healthReasonsLine(null)).toBe("");
    expect(healthReasonsLine(undefined)).toBe("");
  });
});

describe("statedLine", () => {
  const fmt = (iso: string) => iso;

  it("owner surfaces quote the member: label and date", () => {
    expect(
      statedLine({ statedHealth: "on_track", statedAt: "Nov 24, 2026" }, { isOwner: true, formatDate: fmt }),
    ).toBe("You said On track · Nov 24, 2026");
  });

  it("non-owner surfaces attribute to the project owner, with the date", () => {
    expect(
      statedLine({ statedHealth: "off_track", statedAt: "Nov 24, 2026" }, { isOwner: false, formatDate: fmt }),
    ).toBe("Stated by the project owner · Nov 24, 2026");
  });

  it("shows even when the stated value agrees with the verdict (provenance) — the helper never compares", () => {
    expect(
      statedLine({ statedHealth: "at_risk", statedAt: "Nov 24, 2026" }, { isOwner: true, formatDate: fmt }),
    ).toBe("You said At risk · Nov 24, 2026");
  });

  it("nothing ever stated reads as no check-in yet", () => {
    expect(statedLine({ statedHealth: null, statedAt: null }, { isOwner: true, formatDate: fmt })).toBe("No check-in yet");
    expect(statedLine({}, { isOwner: true, formatDate: fmt })).toBe("No check-in yet");
  });
});
