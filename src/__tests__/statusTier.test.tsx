// @vitest-environment jsdom
//
// v172 StatusTier: the merged home status card — verdict strip unboxed,
// one-line progress, decisions waiting, quiet notice lines, checklist
// as the action row.
// v186 (Phase 3): the tier is the Overview's headline block now — the
// verdict as the page headline with its evidence and the stated line
// under it; the progress row retired to the stat cards / Up next /
// sidebar badge (Phase 0 §3), so the first test pins the new shape.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

const m = vi.hoisted(() => ({ getPortfolio: vi.fn(), listTasks: vi.fn(), listDecisions: vi.fn() }));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, ...m } };
});

import { StatusTier } from "../components/StatusTier";

const summary = (over: Record<string, unknown> = {}) => ({
  id: "p1", name: "Harbor", stage: "execute", nextUp: null, escalations: [], totalTasks: 8, doneTasks: 3, overdueTasks: 0,
  openRisks: 0, highRisks: 0, openIssues: 0, highIssues: 0, cpi: null, spi: null, objectivesCount: 0, avgObjectiveProgress: null,
  health: "on_track", ...over,
});

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  m.getPortfolio.mockReset();
  m.listTasks.mockReset();
  m.listDecisions.mockReset();
  m.getPortfolio.mockResolvedValue({ projects: [summary()] });
  m.listTasks.mockResolvedValue({
    tasks: [
      { id: "t1", title: "Done thing", status: "done", due_date: null },
      { id: "t2", title: "Pour the slab", status: "todo", due_date: "2027-01-05" },
      { id: "t3", title: "Frame walls", status: "todo", due_date: null },
    ],
  });
  m.listDecisions.mockResolvedValue({
    decisions: [
      { id: "d1", status: "open" },
      { id: "d2", status: "open" },
      { id: "d3", status: "decided" },
    ],
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(extra: Partial<React.ComponentProps<typeof StatusTier>> = {}) {
  const props: React.ComponentProps<typeof StatusTier> = {
    projectId: "p1",
    projectName: "Harbor",
    stage: "execute",
    purpose: "Build the clinic",
    sizeLabel: null,
    hiddenCount: 0,
    isOwner: true,
    baselineData: null,
    onOpenTab: vi.fn(),
    onShowAllTabs: vi.fn(),
    ...extra,
  };
  await act(async () => {
    root.render(<StatusTier {...props} />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
  return props;
}

describe("StatusTier", () => {
  it("leads with the verdict as the headline, evidence under it, and no progress row", async () => {
    m.getPortfolio.mockResolvedValue({
      projects: [summary({
        health: "off_track",
        highRisks: 2,
        healthReasons: [{ code: "high_risks", count: 2 }],
        statedHealth: "on_track",
        statedAt: "2026-11-11T12:00:00Z",
      })],
    });
    const props = await mount();
    const tier = container.querySelector(".status-tier");
    expect(tier).not.toBeNull();
    // Eyebrow names the project and the surface.
    expect(tier!.querySelector(".ov-eyebrow")!.textContent).toBe("Harbor · Overview");
    // The verdict IS the headline, with the first reason as its clause.
    expect(tier!.querySelector("h1.ov-headline")!.textContent).toBe("Off track — 2 high risks");
    // The pill still wears the engine verdict, never the stated status.
    expect(tier!.querySelector(".pill")!.textContent).toBe("Off track");
    // Evidence line carries the reason parts as tab links, then the
    // stated line as an attributed, dated quote.
    const evidence = tier!.querySelector(".ov-evidence")!;
    expect(evidence.textContent).toContain("Evidence:");
    expect(evidence.textContent).toContain("2 high risks");
    expect(evidence.textContent).toContain("You said On track");
    const riskLink = [...evidence.querySelectorAll("button")].find((b) => b.textContent?.includes("high risks")) as HTMLButtonElement;
    await act(async () => riskLink.click());
    expect(props.onOpenTab).toHaveBeenCalledWith("risks");
    // The v172 progress row is gone: its numbers live in the stat
    // cards and Up next panel below (Phase 0 §3).
    expect(tier!.querySelector(".status-progress-row")).toBeNull();
    expect(tier!.querySelector('[role="progressbar"]')).toBeNull();
    expect(tier!.textContent).not.toContain("decisions waiting");
  });

  it("folds the old banners in as quiet notes", async () => {
    await mount({
      purpose: undefined,
      sizeLabel: "Standard",
      hiddenCount: 9,
      baselineData: { baseline: null, variance: null },
    });
    const notes = [...container.querySelectorAll(".status-note")].map((n) => n.textContent);
    expect(notes.some((t) => t?.includes("Showing the Standard view, which hides 9 tabs"))).toBe(true);
    expect(notes.some((t) => t?.includes("under way without a charter"))).toBe(true);
    expect(notes.some((t) => t?.includes("No baseline locked yet"))).toBe(true);
    expect(container.querySelector(".view-banner")).toBeNull();
  });

  it("renders the checklist node as the action row", async () => {
    await mount({ checklist: <div className="checklist-marker">steps here</div> });
    expect(container.querySelector(".status-tier .checklist-marker")?.textContent).toBe("steps here");
  });

  it("stays quiet when there is nothing to report", async () => {
    m.listTasks.mockResolvedValue({ tasks: [] });
    m.listDecisions.mockResolvedValue({ decisions: [] });
    await mount({ baselineData: { baseline: { lockedAt: "2026-11-01", taskCount: 4 }, variance: null } });
    expect(container.querySelector(".status-progress-row")).toBeNull();
    expect(container.textContent).toContain("Baseline locked");
  });
});
