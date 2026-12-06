import { describe, it, expect } from "vitest";
import { buildExecutiveRecap, buildRecap, buildSponsorRecap, buildSyncSections, projectStatusLine, statusHeadline } from "../lib/syncRecap";
import type { WeeklySyncAsk, WeeklySyncData, WeeklySyncProject } from "../lib/api";

// v146: the Weekly sync page's words. The recap and the status lines may
// only claim what the /api/weekly-sync payload establishes; these tests pin
// the composition, the omitted-when-empty sections, and the honesty rules
// (no quiet claim without a known last sign of life, no counts for zero).

const TODAY = "2026-11-04";

const project = (over: Partial<WeeklySyncProject> = {}): WeeklySyncProject => ({
  id: "p1",
  name: "Alpha",
  health: "on_track",
  statedHealth: null,
  statedAt: null,
  lastActivityAt: null,
  overdueTasks: 0,
  openDecisions: 0,
  ...over,
});

describe("statusHeadline", () => {
  it("uses the computed health phrase when nobody has stated a status", () => {
    expect(statusHeadline(project({ health: "off_track" }))).toBe("Off track.");
    expect(statusHeadline(project({ health: "at_risk" }))).toBe("At risk.");
    expect(statusHeadline(project({ health: "on_track" }))).toBe("On track.");
  });

  it("uses the computed phrase when the stated status agrees with it", () => {
    expect(statusHeadline(project({ health: "at_risk", statedHealth: "at_risk", statedAt: "2026-11-01T09:00:00Z" }))).toBe("At risk.");
  });

  it("leads with the verdict and quotes the stated status when they disagree, in either direction", () => {
    // R3 (plan §2.4): verdict-first grammar — the computed phrase
    // leads, the stated status follows as an attributed, dated quote.
    expect(statusHeadline(project({ health: "at_risk", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z" })))
      .toBe("At risk. You said On track · Nov 1, 2026.");
    expect(statusHeadline(project({ health: "on_track", statedHealth: "off_track", statedAt: "2026-11-01T09:00:00Z" })))
      .toBe("On track. You said Off track · Nov 1, 2026.");
  });
});

describe("projectStatusLine", () => {
  it("appends past-due and waiting counts, singular and plural, and omits zeroes", () => {
    expect(projectStatusLine(project({ overdueTasks: 2, openDecisions: 1 }), TODAY))
      .toBe("On track. 2 tasks past due. 1 decision waiting.");
    expect(projectStatusLine(project({ overdueTasks: 1, openDecisions: 3 }), TODAY))
      .toBe("On track. 1 task past due. 3 decisions waiting.");
    expect(projectStatusLine(project({}), TODAY)).toBe("On track.");
  });

  it("claims quiet only from a known last sign of life at least a week old", () => {
    expect(projectStatusLine(project({ lastActivityAt: "2026-10-15T10:00:00Z" }), TODAY))
      .toBe("On track. No update in 20 days.");
    expect(projectStatusLine(project({ lastActivityAt: "2026-11-02T10:00:00Z" }), TODAY))
      .toBe("On track.");
    // Neither timestamp known: no claim at all.
    expect(projectStatusLine(project({}), TODAY)).toBe("On track.");
  });

  it("treats a recent stated status as a sign of life even when activity is older", () => {
    expect(projectStatusLine(project({
      health: "at_risk",
      statedHealth: "at_risk",
      statedAt: "2026-11-03T10:00:00Z",
      lastActivityAt: "2026-10-01T10:00:00Z",
    }), TODAY)).toBe("At risk.");
    // And an old stated status does not hide old activity: the newer of the
    // two is what counts (here activity, 20 days).
    expect(projectStatusLine(project({
      health: "at_risk",
      statedHealth: "at_risk",
      statedAt: "2026-09-01T10:00:00Z",
      lastActivityAt: "2026-10-15T10:00:00Z",
    }), TODAY)).toBe("At risk. No update in 20 days.");
  });
});

describe("buildRecap", () => {
  it("renders just a header and the empty line when there is nothing to sync", () => {
    expect(buildRecap({ projects: [], asks: [] }, TODAY)).toBe(
      "Weekly sync — November 4, 2026\nNo active projects.",
    );
  });

  it("counts projects by health, naming only the groups that occur", () => {
    const recap = buildRecap({
      projects: [
        project({ name: "A", health: "on_track" }),
        project({ name: "B", health: "on_track" }),
        project({ name: "C", health: "off_track" }),
      ],
      asks: [],
    }, TODAY);
    expect(recap).toContain("3 projects: 2 on track, 1 off track.");
    expect(recap).not.toContain("at risk");
  });

  it("uses the singular for one project and phrases its line with the headline only", () => {
    const recap = buildRecap({
      projects: [project({ name: "Solo", health: "at_risk", overdueTasks: 5 })],
      asks: [],
    }, TODAY);
    expect(recap).toContain("1 project: 1 at risk.");
    // The recap line is name + shortest phrase; the counts live on the page.
    expect(recap).toContain("- Solo: At risk.");
    expect(recap).not.toContain("5 tasks past due");
  });

  it("omits the asks section entirely when no asks are waiting", () => {
    const recap = buildRecap({ projects: [project({})], asks: [] }, TODAY);
    expect(recap).not.toContain("Asks waiting:");
  });

  it("ends with the Clean sweep line when projects exist and nobody is waiting (Egg 2)", () => {
    const recap = buildRecap({ projects: [project({})], asks: [] }, TODAY);
    expect(recap.endsWith("\n\nClean sweep: nobody is waiting on anybody.")).toBe(true);
  });

  it("no Clean sweep line when asks are waiting or there are no projects", () => {
    const withAsks = buildRecap({
      projects: [project({})],
      asks: [{ id: "a1", projectId: "p1", projectName: "Alpha", title: "Pick a vendor", context: null, deadline: null, createdAt: "2026-10-29T09:00:00Z", recipients: [] }],
    }, TODAY);
    expect(withAsks).not.toContain("Clean sweep");
    expect(buildRecap({ projects: [], asks: [] }, TODAY)).not.toContain("Clean sweep");
  });

  it("lists asks with their project and needed-by date, or 'no date set'", () => {
    const recap = buildRecap({
      projects: [project({ name: "Beta", health: "at_risk", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z" })],
      asks: [
        { id: "a1", projectId: "p1", projectName: "Beta", title: "Pick a vendor", context: null, deadline: "2026-11-12", createdAt: "2026-10-29T09:00:00Z", recipients: ["Amy Approver"] },
        { id: "a2", projectId: "p1", projectName: "Beta", title: "Hire a designer", context: null, deadline: null, createdAt: "2026-10-30T09:00:00Z", recipients: [] },
      ],
    }, TODAY);
    expect(recap).toBe([
      "Weekly sync — November 4, 2026",
      // R3: the count line groups by ENGINE VERDICT — Beta stated on
      // track but computes at risk, so it counts as at risk (the
      // per-project line leads with the verdict and quotes the stated).
      "1 project: 1 at risk.",
      "",
      "- Beta: At risk. You said On track · Nov 1, 2026.",
      "",
      "Asks waiting:",
      "- Pick a vendor (Beta) — needed by Nov 12, 2026",
      "- Hire a designer (Beta) — no date set",
    ].join("\n"));
  });

  it("emits the edited narrative sections between the project lines and the asks (v160, F-23)", () => {
    const recap = buildRecap({
      projects: [project({ name: "Beta", health: "on_track" })],
      asks: [
        { id: "a1", projectId: "p1", projectName: "Beta", title: "Pick a vendor", context: null, deadline: null, createdAt: "2026-10-29T09:00:00Z", recipients: [] },
      ],
    }, TODAY, { wins: "Beta is on track\nShipped the beta", blockers: "", nextWeek: "Kick off onboarding" });
    expect(recap).toBe([
      "Weekly sync — November 4, 2026",
      "1 project: 1 on track.",
      "",
      "- Beta: On track.",
      "",
      "Wins:",
      "- Beta is on track",
      "- Shipped the beta",
      "",
      "Next week:",
      "- Kick off onboarding",
      "",
      "Asks waiting:",
      "- Pick a vendor (Beta) — no date set",
    ].join("\n"));
  });

  it("omits narrative sections that are empty or whitespace, and all of them when there are no projects", () => {
    const recap = buildRecap({ projects: [project({})], asks: [] }, TODAY, { wins: "  \n", blockers: "", nextWeek: "" });
    expect(recap).not.toContain("Wins:");
    expect(recap).not.toContain("Blockers:");
    expect(recap).not.toContain("Next week:");
    const empty = buildRecap({ projects: [], asks: [] }, TODAY, { wins: "A win", blockers: "", nextWeek: "" });
    expect(empty).not.toContain("Wins:");
  });

  it("counts verdicts in the group counts, never stated statuses (R3; was v156's stated count)", () => {
    const recap = buildRecap({
      projects: [
        project({ name: "A", health: "off_track", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z" }),
        project({ name: "B", health: "on_track", statedHealth: "off_track", statedAt: "2026-11-01T09:00:00Z" }),
        project({ name: "C", health: "at_risk" }),
      ],
      asks: [],
    }, TODAY);
    expect(recap).toContain("3 projects: 1 on track, 1 at risk, 1 off track.");
  });
});

describe("buildSyncSections (v160, F-23)", () => {
  const ask = (over: Partial<WeeklySyncAsk> = {}): WeeklySyncAsk => ({
    id: "a1", projectId: "p1", projectName: "Alpha", title: "Pick a vendor",
    context: null, deadline: null, createdAt: "2026-10-29T09:00:00Z", recipients: [],
    ...over,
  });

  it("wins are the projects the engine calls on track, with a fact attached — a stated on-track is never a win", () => {
    const s = buildSyncSections({
      projects: [
        project({ name: "A", health: "on_track" }),
        project({ name: "B", health: "at_risk", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z" }),
        project({ name: "C", health: "off_track" }),
      ],
      asks: [],
    }, TODAY);
    // B stated on track but computes at risk: under the v156 headline
    // it was a Win; under R3 it cannot appear here in any wording.
    expect(s.wins).toBe("A is on track — no overdue tasks, no high risks");
  });

  it("blockers are each project's engine reasons, so a high risk or issue can never be missing", () => {
    const s = buildSyncSections({
      projects: [
        project({ name: "A", health: "at_risk", overdueTasks: 2, healthReasons: [{ code: "overdue_tasks", count: 2 }] }),
        project({ name: "B", health: "on_track", overdueTasks: 1, healthReasons: [{ code: "overdue_tasks", count: 1 }] }),
        project({ name: "C", health: "on_track" }),
        project({ name: "D", health: "on_track", healthReasons: [{ code: "high_risks", count: 16 }] }),
      ],
      asks: [],
    }, TODAY);
    expect(s.blockers).toBe("A: 2 tasks overdue\nB: 1 task overdue\nD: 16 high risks");
  });

  it("the teardown's beta shape: three stated-on-track projects, verdicts off/off/at-risk, 16 high risks — no Wins, Blockers populated", () => {
    // The exact disagreement the teardown caught live (package §4):
    // every project wearing a stated "On track", the engine saying
    // otherwise, and one project carrying 16 high risks beside a
    // "0 blockers" recap. Project order follows the walk's listing:
    // Clinic off track, Portal off track, Summit at risk.
    const s = buildSyncSections({
      projects: [
        project({ name: "Clinic", health: "off_track", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z", healthReasons: [{ code: "high_risks", count: 16 }] }),
        project({ name: "Portal", health: "off_track", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z", healthReasons: [{ code: "overdue_tasks", count: 4 }] }),
        project({ name: "Summit", health: "at_risk", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z", healthReasons: [{ code: "overdue_tasks", count: 1 }] }),
      ],
      asks: [],
    }, TODAY);
    expect(s.wins).toBe("");
    expect(s.blockers).toBe("Clinic: 16 high risks\nPortal: 4 tasks overdue\nSummit: 1 task overdue");
    const recap = buildRecap({
      projects: [
        project({ name: "Clinic", health: "off_track", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z" }),
        project({ name: "Portal", health: "off_track", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z" }),
        project({ name: "Summit", health: "at_risk", statedHealth: "on_track", statedAt: "2026-11-01T09:00:00Z" }),
      ],
      asks: [],
    }, TODAY);
    expect(recap).toContain("3 projects: 1 at risk, 2 off track.");
    expect(recap).toContain("- Clinic: Off track. You said On track · Nov 1, 2026.");
  });

  it("next week takes asks due within seven days, earliest first, and skips past or undated ones", () => {
    const s = buildSyncSections({
      projects: [project({})],
      asks: [
        ask({ id: "a1", title: "Later", deadline: "2026-11-09" }),
        ask({ id: "a2", title: "Sooner", deadline: "2026-11-06" }),
        ask({ id: "a3", title: "Too far out", deadline: "2026-11-20" }),
        ask({ id: "a4", title: "Already past", deadline: "2026-11-02" }),
        ask({ id: "a5", title: "Undated", deadline: null }),
      ],
    }, TODAY);
    expect(s.nextWeek).toBe(
      "Sooner (Alpha) — needed by Nov 6, 2026\nLater (Alpha) — needed by Nov 9, 2026",
    );
  });

  it("next week asks for a check-in on a project quiet for a week or more, and only then", () => {
    const s = buildSyncSections({
      projects: [
        project({ name: "Quiet", lastActivityAt: "2026-10-15T10:00:00Z" }),
        project({ name: "Fresh", lastActivityAt: "2026-11-02T10:00:00Z" }),
        project({ name: "Unknown" }),
      ],
      asks: [],
    }, TODAY);
    expect(s.nextWeek).toBe("Post a check-in on Quiet (no update in 20 days)");
  });

  it("an empty payload pre-fills nothing", () => {
    expect(buildSyncSections({ projects: [], asks: [] }, TODAY)).toEqual({ wins: "", blockers: "", nextWeek: "" });
  });
});

describe("audience recaps (v215)", () => {
  const summit = project({
    id: "p1",
    name: "Leadership Summit 2027",
    health: "at_risk",
    overdueTasks: 3,
    openDecisions: 1,
    healthReasons: [{ code: "high_risks", count: 2 }],
    bac: 550000,
    spent: 41250,
    cpi: 3.48,
    spi: null,
    forecast: 158046,
    percentComplete: 0.26,
    tasksDone: 6,
    tasksTotal: 23,
    highRisks: 2,
    openRisks: 5,
    topRisks: ["Venue capacity"],
    pendingChanges: 1,
    pendingChangeTitles: ["Add a second room"],
  });
  const portal = project({ id: "p2", name: "Customer Self-Service Portal Launch", health: "on_track" });
  const venueAsk: WeeklySyncAsk = {
    id: "a1",
    projectId: "p1",
    projectName: "Leadership Summit 2027",
    title: "Venue contract",
    context: null,
    deadline: "2026-11-12",
    createdAt: "2026-11-02T09:00:00Z",
    recipients: ["Dana Whitfield"],
  };
  const payload: WeeklySyncData = {
    projects: [summit, portal],
    asks: [venueAsk],
    milestones: [{ projectId: "p1", projectName: "Leadership Summit 2027", title: "Contract signed", date: "2026-12-19" }],
    overdueTasks: [],
  };

  it("executive: counts first, decisions needed numbered, exceptions only, milestones ahead", () => {
    const text = buildExecutiveRecap(payload, TODAY);
    expect(text).toContain("Weekly sync — November 4, 2026 — Executive");
    expect(text).toContain("2 projects: 1 on track, 1 at risk.");
    expect(text).toContain("Decisions needed:");
    expect(text).toContain("1. Venue contract (Leadership Summit 2027) — waiting on Dana Whitfield; needed by Nov 12, 2026, waiting 2 days");
    expect(text).toContain("Exceptions:");
    const exceptions = text.split("Exceptions:")[1].split("Milestones ahead:")[0];
    expect(exceptions).toContain("Leadership Summit 2027: At risk.");
    // The on-track project earns no exception lines — the count only.
    expect(exceptions).not.toContain("Customer Self-Service Portal Launch");
    expect(text).toContain("Milestones ahead:");
    expect(text).toContain("- Dec 19, 2026: Contract signed (Leadership Summit 2027)");
    // Decisions come before exceptions (the executive reading order).
    expect(text.indexOf("Decisions needed:")).toBeLessThan(text.indexOf("Exceptions:"));
  });

  it("executive: an all-green week has no Exceptions section, and no asks reads as none waiting", () => {
    const text = buildExecutiveRecap({ projects: [portal], asks: [], milestones: [] }, TODAY);
    expect(text).not.toContain("Exceptions:");
    expect(text).not.toContain("Milestones ahead:");
    expect(text).toContain("Decisions needed:");
    expect(text).toContain("None waiting.");
  });

  it("sponsor: one block per project — waiting first, then the sponsor figures", () => {
    const text = buildSponsorRecap(payload, TODAY);
    expect(text).toContain("Weekly sync — November 4, 2026 — Sponsor");
    expect(text).toContain("Leadership Summit 2027 — At risk.");
    expect(text).toContain("Waiting on a decision:");
    expect(text).toContain("- Venue contract — waiting on Dana Whitfield; needed by Nov 12, 2026, waiting 2 days");
    expect(text).toContain("Budget $550,000, spent $41,250, forecast final cost $158,046 (CPI 3.48)");
    expect(text).toContain("26% of work complete (6 of 23 tasks)");
    expect(text).toContain("3 tasks past due");
    expect(text).toContain("2 high risks open");
    expect(text).toContain("1 scope change awaiting approval");
    expect(text).toContain("Top risks:");
    expect(text).toContain("- Venue capacity");
    expect(text).toContain("Scope changes awaiting approval:");
    expect(text).toContain("- Add a second room");
    // The project with no budget set makes no budget claim.
    const portalBlock = text.split("Customer Self-Service Portal Launch — On track.")[1];
    expect(portalBlock).not.toContain("Budget $");
    expect(portalBlock).toContain("Status: nothing outstanding.");
  });
});

describe("arranged recaps (v216)", () => {
  const summit2 = project({
    id: "p1",
    name: "Leadership Summit 2027",
    health: "at_risk",
    overdueTasks: 3,
    openDecisions: 1,
    healthReasons: [{ code: "high_risks", count: 2 }],
    bac: 550000,
    spent: 41250,
    cpi: 3.48,
    spi: null,
    forecast: 158046,
    percentComplete: 0.26,
    tasksDone: 6,
    tasksTotal: 23,
    highRisks: 2,
    openRisks: 5,
    topRisks: ["Venue capacity"],
    pendingChanges: 1,
    pendingChangeTitles: ["Add a second room"],
  });
  const portal2 = project({ id: "p2", name: "Customer Self-Service Portal Launch", health: "on_track" });
  const ask2: WeeklySyncAsk = {
    id: "a1",
    projectId: "p1",
    projectName: "Leadership Summit 2027",
    title: "Venue contract",
    context: null,
    deadline: "2026-11-12",
    createdAt: "2026-11-02T09:00:00Z",
    recipients: ["Dana Whitfield"],
  };
  const payload2: WeeklySyncData = {
    projects: [summit2, portal2],
    asks: [ask2],
    milestones: [{ projectId: "p1", projectName: "Leadership Summit 2027", title: "Contract signed", date: "2026-12-19" }],
    overdueTasks: [
      { projectId: "p1", projectName: "Leadership Summit 2027", title: "Book the venue", owner: "Pat Field", dueDate: "2026-11-01" },
    ],
  };

  it("executive: a reordered, trimmed arrangement is honoured", () => {
    const text = buildExecutiveRecap(payload2, TODAY, ["exceptions", "decisions"]);
    expect(text.indexOf("Exceptions:")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("Exceptions:")).toBeLessThan(text.indexOf("Decisions needed:"));
    expect(text).not.toContain("2 projects:");
    expect(text).not.toContain("Milestones ahead:");
  });

  it("team: library sections join the recap when switched on", () => {
    const text = buildRecap(payload2, TODAY, undefined, {
      order: ["checked_in", "milestones", "overdue"],
      delight: false,
    });
    expect(text).toContain("Milestones ahead:");
    expect(text).toContain("- Dec 19, 2026: Contract signed (Leadership Summit 2027)");
    expect(text).toContain("Overdue tasks:");
    expect(text).toContain("- Book the venue (Leadership Summit 2027) — Pat Field, due Nov 1, 2026");
    expect(text).not.toContain("Asks waiting:");
  });

  it("sponsor: figures and the status line split into their own blocks and reorder", () => {
    const text = buildSponsorRecap(payload2, TODAY, ["figures", "waiting", "facts", "top_risks", "changes"]);
    expect(text).toContain("Status: 3 tasks past due · Budget $550,000, spent $41,250, forecast final cost $158,046 (CPI 3.48) · 26% of work complete (6 of 23 tasks)");
    expect(text).toContain("Watch: 2 high risks open · 1 scope change awaiting approval");
    const summitBlock = text.split("Leadership Summit 2027 — At risk.")[1].split("Customer Self-Service Portal Launch")[0];
    expect(summitBlock.indexOf("Status:")).toBeLessThan(summitBlock.indexOf("Waiting on a decision:"));
    // The project with nothing outstanding still says so, once.
    const portalBlock = text.split("Customer Self-Service Portal Launch — On track.")[1];
    expect(portalBlock).toContain("Status: nothing outstanding.");
  });
});
