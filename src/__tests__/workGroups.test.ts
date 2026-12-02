// v165 helpers, v186: these tests began as projectCockpit.test.tsx,
// pinning the Project Cockpit's load-bearing math — work grouped by
// top-level WBS phase (status groups for a flat list), the planned
// window mirroring the portfolio math, spend by month with running
// totals. In v186 the cockpit component retired (redesign Phase 3:
// its figures moved to the Overview stat cards and the Budget tab),
// and the helpers — which the Client Snapshot payload also reads —
// live in lib/workGroups, import-free. The component-render tests
// retired with the component; the stat-card numbers are pinned by
// projectOverview.test.tsx.
import { describe, it, expect } from "vitest";
import type { RoadmapItem, Task } from "../lib/api";
import { workGroups, plannedWindow, spendByMonth } from "../lib/workGroups";

let seq = 0;
function task(partial: Partial<Task>): Task {
  seq += 1;
  return {
    id: `t${seq}`,
    title: `Task ${seq}`,
    description: null,
    status: "not_started",
    owner_name: null,
    start_date: null,
    due_date: null,
    stakeholder_id: null,
    parent_task_id: null,
    roadmap_item_id: null,
    ...partial,
  } as Task;
}

function roadmapItem(partial: Partial<RoadmapItem>): RoadmapItem {
  seq += 1;
  return {
    id: `r${seq}`,
    type: "phase",
    title: `Phase ${seq}`,
    description: null,
    swimlane: "",
    start_date: null,
    end_date: null,
    status: "not_started",
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...partial,
  };
}

/** A WBS project: two phase parents, six children, 3 done of 8 total. */
function wbsTasks(): Task[] {
  const phaseA = task({ title: "1.0 Design", status: "in_progress" });
  const phaseB = task({ title: "2.0 Build", status: "not_started" });
  return [
    phaseA,
    task({ title: "Mockups", status: "done", parent_task_id: phaseA.id }),
    task({ title: "Reviews", status: "done", parent_task_id: phaseA.id }),
    task({ title: "Sign-off", status: "in_progress", parent_task_id: phaseA.id }),
    phaseB,
    task({ title: "Foundations", status: "done", parent_task_id: phaseB.id }),
    task({ title: "Framing", status: "not_started", parent_task_id: phaseB.id }),
    task({ title: "Roofing", status: "blocked", parent_task_id: phaseB.id }),
  ];
}

describe("helpers", () => {
  it("groups tasks by their top-level WBS ancestor, counting the phase task itself", () => {
    const { groups, byStatus } = workGroups(wbsTasks());
    expect(byStatus).toBe(false);
    expect(groups).toEqual([
      { label: "1.0 Design", total: 4, done: 2 },
      { label: "2.0 Build", total: 4, done: 1 },
    ]);
  });

  it("walks more than one level up to the root", () => {
    const rootTask = task({ title: "Phase" });
    const mid = task({ title: "Mid", parent_task_id: rootTask.id });
    const leaf = task({ title: "Leaf", status: "done", parent_task_id: mid.id });
    const { groups } = workGroups([rootTask, mid, leaf]);
    expect(groups).toEqual([{ label: "Phase", total: 3, done: 1 }]);
  });

  it("groups by WBS numbers in the titles when the list carries them (v165.1)", () => {
    const numbered = [
      task({ title: "1.1 Initiation and funding", status: "done" }),
      task({ title: "1.2 Planning and controls", status: "in_progress" }),
      task({ title: "2.1 Schematic design", status: "done" }),
      task({ title: "2.2 Design development", status: "done" }),
      task({ title: "2.3 Construction documents", status: "not_started" }),
      task({ title: "8 Commissioning and inspections", status: "not_started" }),
      task({ title: "9.1 Punch list and substantial completion", status: "not_started" }),
      task({ title: "Loose ends call", status: "done" }),
    ];
    const { groups, byStatus } = workGroups(numbered);
    expect(byStatus).toBe(false);
    // Plan order (numeric), the bare task names its own phase, and the
    // one unnumbered task lands in a final group so nothing is lost.
    expect(groups).toEqual([
      { label: "Phase 1", total: 2, done: 1 },
      { label: "Phase 2", total: 3, done: 2 },
      { label: "Commissioning and inspections", total: 1, done: 0 },
      { label: "Phase 9", total: 1, done: 0 },
      { label: "Unnumbered", total: 1, done: 1 },
    ]);
  });

  it("does not let a year become a phase, and needs the pattern to be strong (v165.1 guards)", () => {
    const years = [
      task({ title: "2026.1 Budget kickoff" }),
      task({ title: "2026.2 Hiring plan" }),
      task({ title: "2027.1 Offsite" }),
      task({ title: "Weekly notes" }),
    ];
    expect(workGroups(years).byStatus).toBe(true);
    const weak = [
      task({ title: "1.1 Only one numbered" }),
      task({ title: "1.2 Two numbered" }),
      task({ title: "Plain a" }), task({ title: "Plain b" }), task({ title: "Plain c" }),
      task({ title: "Plain d" }), task({ title: "Plain e" }), task({ title: "Plain f" }),
    ];
    expect(workGroups(weak).byStatus).toBe(true);
  });

  it("falls back to status groups for a flat task list", () => {
    const flat = [
      task({ status: "done" }), task({ status: "done" }),
      task({ status: "in_progress" }), task({ status: "blocked" }),
    ];
    const { groups, byStatus } = workGroups(flat);
    expect(byStatus).toBe(true);
    expect(groups.map((g) => g.label)).toEqual(["In progress", "Blocked", "Done"]);
    expect(groups.find((g) => g.label === "Done")).toEqual({ label: "Done", total: 2, done: 2 });
  });

  it("mirrors the portfolio window math: start falls back to end, end to start", () => {
    const items = [
      roadmapItem({ start_date: "2026-11-02", end_date: "2026-12-18" }),
      roadmapItem({ start_date: null, end_date: "2026-11-20" }),
      roadmapItem({ start_date: "2027-02-01", end_date: null }),
    ];
    expect(plannedWindow(items)).toEqual({ start: "2026-11-02", end: "2027-02-01" });
    expect(plannedWindow([roadmapItem({})])).toBeNull();
    expect(plannedWindow([roadmapItem({ start_date: "2026-11-02", end_date: "2026-11-02" })])).toBeNull();
  });

  it("groups spend by month with running totals, oldest first", () => {
    // The helper reads only incurred_date and amount; the entries are
    // trimmed to those fields here (they carried full cost-entry
    // shapes when this test lived with the cockpit).
    const rows = spendByMonth([
      { amount: 100, incurred_date: "2026-11-03" },
      { amount: 50, incurred_date: "2026-10-15" },
      { amount: 25, incurred_date: "2026-11-20" },
    ]);
    expect(rows).toEqual([
      { key: "2026-10", label: "October 2026", amount: 50, running: 50 },
      { key: "2026-11", label: "November 2026", amount: 125, running: 175 },
    ]);
  });
});
