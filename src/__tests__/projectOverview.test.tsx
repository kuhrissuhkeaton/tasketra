// @vitest-environment jsdom
//
// v186 (redesign Phase 3): the project Overview panels. Fixtures mirror
// the Portal walkthrough (Phase 0 §1/§3): a charter decision waiting,
// 22 undated-owner tasks, 10 open risks with 7 high, a Nov 11 check-in.
// Pins: the Next step panel leads with computeNextStep's one step and
// carries the mockup's quiet Plan lines while their facts hold; the
// stat cards carry the retired cockpit's exact numbers (taskStats from
// the budget endpoint, ac of BAC, the planned window, high of open);
// Up next is next-3 soonest-first with its count line; Being watched
// is top-2 by exposure with the high-count footer; the check-in card
// shows the latest status update with Edit on the card; milestones
// are the next 3 with the remainder counted on the last row.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { ConfirmProvider } from "../components/ConfirmDialog";

const m = vi.hoisted(() => ({
  getToday: vi.fn(),
  getBudget: vi.fn(),
  listTasks: vi.fn(),
  listRisks: vi.fn(),
  listRoadmapItems: vi.fn(),
  getFeed: vi.fn(),
}));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, ...m } };
});

import { ProjectOverview } from "../components/ProjectOverview";

const isoDaysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

function portalFixtures() {
  m.getToday.mockResolvedValue({
    blockedTasks: [],
    overdueTasks: [],
    awaitingDecisions: [
      { id: "d1", title: "Approve the project charter?", created_at: isoDaysAgo(20), deadline: null, recipients: ["Sponsor (VP Customer Success)"], public_token: "tok" },
    ],
    urgentIssues: [],
    urgentRisks: [],
    staleTasks: [],
    totalTaskCount: 22,
    datedTaskCount: 22,
    stakeholderCount: 3,
    lastCheckInAt: isoDaysAgo(21),
    openTasks: [],
    openTaskCount: 22,
  });
  m.getBudget.mockResolvedValue({
    budgetAtCompletion: 467500,
    contingencyReserve: 42500,
    costEntries: [],
    taskStats: { totalTasks: 22, doneTasks: 0, dueTasks: 0 },
    metrics: { pvPercent: null, evPercent: null, ac: 0, pv: null, ev: null, cv: null, sv: null, cpi: null, spi: null, eac: null, vac: null, tcpi: null },
  });
  const tasks = Array.from({ length: 22 }, (_, i) => ({
    id: `t${i + 1}`,
    title: i === 0 ? "Initiation" : `Task ${i + 1}`,
    description: null,
    status: "not_started",
    owner_name: null,
    start_date: null,
    due_date: `2027-0${1 + Math.floor(i / 10)}-${String(5 + (i % 10)).padStart(2, "0")}`,
    stakeholder_id: null,
    parent_task_id: null,
    roadmap_item_id: null,
  }));
  m.listTasks.mockResolvedValue({ tasks });
  const risk = (id: string, title: string, ps: number, is: number, mitigation: string | null = null) => ({
    id,
    title,
    description: null,
    probability: ps >= 4 ? "high" : "medium",
    impact: is >= 4 ? "high" : "medium",
    probability_score: ps,
    impact_score: is,
    mitigation,
    owner_name: null,
    status: "open",
    created_at: isoDaysAgo(30),
    updated_at: isoDaysAgo(2),
    resolved_at: null,
  });
  m.listRisks.mockResolvedValue({
    risks: [
      risk("r1", "SSO approval timing", 5, 3),
      risk("r2", "Vendor availability", 4, 3, "Watching the vendor's January roster"),
      // High under the shared definition (score >= 12 or impact 5):
      // r1, r2, r3, r4, r5, r6, r7 = 7 of 10. The 12s tie on impact,
      // so the register's stable order keeps Vendor second.
      risk("r3", "Data migration window", 4, 3),
      risk("r4", "Training capacity", 2, 5),
      risk("r5", "Sponsor availability", 4, 3),
      risk("r6", "Integration unknowns", 1, 5),
      risk("r7", "Budget sign-off lag", 4, 3),
      risk("r8", "Minor copy risk", 2, 2),
      risk("r9", "Small tooling risk", 1, 2),
      risk("r10", "Tiny process risk", 1, 1),
    ],
  });
  m.listRoadmapItems.mockResolvedValue({
    items: [
      { id: "ph1", type: "phase", title: "Delivery", description: null, swimlane: "", start_date: "2027-01-05", end_date: "2027-06-18", status: "not_started", created_by: null, created_at: isoDaysAgo(30), updated_at: isoDaysAgo(30) },
      { id: "ms1", type: "milestone", title: "Charter signed", description: "Depends on the charter decision", swimlane: "", start_date: "2027-01-05", end_date: null, status: "not_started", created_by: null, created_at: isoDaysAgo(30), updated_at: isoDaysAgo(30) },
      { id: "ms2", type: "milestone", title: "Plan and baselines approved", description: null, swimlane: "", start_date: "2027-02-22", end_date: null, status: "not_started", created_by: null, created_at: isoDaysAgo(30), updated_at: isoDaysAgo(30) },
      { id: "ms3", type: "milestone", title: "Design sign-off", description: null, swimlane: "", start_date: "2027-03-12", end_date: null, status: "not_started", created_by: null, created_at: isoDaysAgo(30), updated_at: isoDaysAgo(30) },
      { id: "ms4", type: "milestone", title: "Go-live", description: null, swimlane: "", start_date: "2027-05-11", end_date: null, status: "not_started", created_by: null, created_at: isoDaysAgo(30), updated_at: isoDaysAgo(30) },
    ],
  });
  m.getFeed.mockResolvedValue({
    feed: [
      { type: "status_update", title: null, body: "Project stood up from the approved management plan.", ts: isoDaysAgo(21), meta: { id: "su1", canEdit: true }, health: "on_track" },
      { type: "task", title: "Initiation", body: null, ts: isoDaysAgo(22), meta: {}, health: null },
    ],
  });
}

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  Object.values(m).forEach((fn) => fn.mockReset());
  portalFixtures();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function mount() {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <ConfirmProvider>
          <ProjectOverview
            projectId="p1"
            stage="plan"
            baselineData={{ baseline: null }}
            onPostCheckIn={() => {}}
            onOpenFeed={() => {}}
          />
        </ConfirmProvider>
      </MemoryRouter>,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}

const text = () => container.textContent ?? "";

describe("ProjectOverview (v186)", () => {
  it("leads with the one next step and the mockup's quiet Plan lines", async () => {
    await mount();
    const panel = container.querySelector(".ov-next")!;
    expect(panel).not.toBeNull();
    expect(panel.textContent).toContain("Approve the project charter?");
    expect(panel.textContent).toMatch(/Waiting on Sponsor \(VP Customer Success\) · \d+ days/);
    expect(panel.querySelector(".btn-primary")!.textContent).toBe("Open");
    // Quiet lines: baseline capture (with the charter clause, because
    // the step IS the charter decision) and the stage move behind it.
    expect(panel.textContent).toContain("Also in Plan: lock the baseline — it captures 22 tasks and the $467,500 budget once the charter lands.");
    expect(panel.textContent).toContain("Stage move to Execute comes after the baseline.");
  });

  it("stat cards carry the cockpit's numbers, said plainly", async () => {
    await mount();
    const stats = container.querySelector(".ov-stats")!;
    expect(stats.textContent).toContain("0 of 22");
    expect(stats.textContent).toContain("Tasks done");
    expect(stats.textContent).toContain("Nothing started yet");
    expect(stats.textContent).toContain("$0");
    expect(stats.textContent).toContain("of $467,500 planned");
    expect(stats.textContent).toContain("Work starts");
    expect(stats.textContent).toContain("Runs to Jun 18, 2027");
    expect(stats.textContent).toContain("High risks");
    expect(stats.textContent).toContain("of 10 open");
  });

  it("Up next shows the soonest three and counts the rest with their facts", async () => {
    await mount();
    const panels = [...container.querySelectorAll(".ov-panel")];
    const upNext = panels.find((p) => p.textContent?.includes("Up next"))!;
    expect(upNext.textContent).toContain("Initiation");
    expect(upNext.textContent).toContain("No owner · first task of the plan");
    expect(upNext.textContent).toContain("19 more tasks, all dated, none with an owner yet");
    expect(upNext.textContent).toContain("Open Tasks →");
    // Exactly three task rows.
    expect(upNext.querySelectorAll(".ov-row").length).toBe(3);
  });

  it("Being watched shows the top two by exposure and the high-count footer", async () => {
    await mount();
    const panels = [...container.querySelectorAll(".ov-panel")];
    const watched = panels.find((p) => p.textContent?.includes("Being watched"))!;
    const rows = [...watched.querySelectorAll(".ov-row")];
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain("SSO approval timing");
    expect(rows[0].textContent).toContain("Score 15");
    expect(rows[0].textContent).toContain("Mitigation in the register");
    expect(rows[1].textContent).toContain("Vendor availability");
    expect(rows[1].textContent).toContain("Score 12");
    expect(rows[1].textContent).toContain("Watching the vendor's January roster");
    expect(watched.textContent).toContain("7 high risks in total");
  });

  it("the check-in card shows the latest check-in with Edit on the card", async () => {
    await mount();
    expect(text()).toContain("Latest check-in");
    expect(text()).toContain("Project stood up from the approved management plan.");
    expect(text()).toContain("On track");
    const edit = [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Edit check-in");
    expect(edit).toBeDefined();
    expect(text()).toContain("Post a check-in");
    expect(text()).toContain("Open the Feed →");
  });

  it("milestones show the next three and count the rest on the last row", async () => {
    await mount();
    const miles = container.querySelector(".ov-miles")!;
    expect(miles).not.toBeNull();
    expect(miles.textContent).toContain("Charter signed");
    expect(miles.textContent).toContain("Depends on the charter decision");
    expect(miles.textContent).toContain("Design sign-off");
    expect(miles.textContent).toContain("1 more milestone after this");
    expect(miles.textContent).not.toContain("Go-live");
  });
});
