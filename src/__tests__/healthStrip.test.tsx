// @vitest-environment jsdom
//
// Project health strip: one calm line under the project title.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

const m = vi.hoisted(() => ({ getPortfolio: vi.fn() }));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, ...m } };
});

import { HealthStrip } from "../components/HealthStrip";
import { projectReasonParts } from "../lib/projectReason";

const summary = (over: Record<string, unknown> = {}) => ({
  id: "p1", name: "Harbor", stage: "execute", nextUp: null, escalations: [], totalTasks: 8, doneTasks: 3, overdueTasks: 0,
  openRisks: 0, highRisks: 0, openIssues: 0, highIssues: 0, cpi: null, spi: null, objectivesCount: 0, avgObjectiveProgress: null,
  health: "on_track", ...over,
});

let container: HTMLDivElement; let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => { m.getPortfolio.mockReset(); container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function mount(open = vi.fn()) {
  await act(async () => { root.render(<HealthStrip projectId="p1" onOpenTab={open} />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  return open;
}
const strip = () => container.querySelector(".hs-strip");

describe("HealthStrip", () => {
  it("asks for just this project and shows the verdict with linked reasons", async () => {
    m.getPortfolio.mockResolvedValue({ projects: [summary({
      health: "off_track", overdueTasks: 3, highIssues: 2, nextUp: "Electrical inspection",
      healthReasons: [{ code: "overdue_tasks", count: 3 }, { code: "high_issues", count: 2 }],
    })] });
    const open = await mount();
    expect(m.getPortfolio).toHaveBeenCalledWith("p1");
    expect(strip()!.getAttribute("role")).toBe("status");
    expect(strip()!.querySelector(".pill")!.textContent).toBe("Off track");
    const links = [...strip()!.querySelectorAll("button.hs-link")];
    expect(links.map((l) => l.textContent)).toEqual(["3 tasks overdue", "2 high issues"]);
    await act(async () => { (links[1] as HTMLButtonElement).click(); });
    expect(open).toHaveBeenCalledWith("issues");
    // v151 (Part A2): the stage-checklist hint no longer renders in the
    // strip -- inside the project it read as a second task list.
    expect(strip()!.querySelector(".hs-next")).toBeNull();
    expect(strip()!.textContent).not.toContain("Electrical inspection");
  });

  it("is calm for a healthy project and leaves the stage-checklist hint to the Dashboard", async () => {
    m.getPortfolio.mockResolvedValue({ projects: [summary({ nextUp: "Finalize launch copy" })] });
    await mount();
    expect(strip()!.querySelector(".pill")!.textContent).toBe("On track");
    expect(strip()!.textContent).toContain("Nothing flagged");
    expect(strip()!.textContent).not.toContain("Finalize launch copy");
    expect(strip()!.textContent).not.toContain("Next up");
    expect(strip()!.querySelector("button")).toBeNull();
  });

  it("shows a neutral New state, never red, for a project with no tasks", async () => {
    m.getPortfolio.mockResolvedValue({ projects: [summary({ totalTasks: 0, doneTasks: 0 })] });
    await mount();
    const pill = strip()!.querySelector(".pill")!;
    expect(pill.textContent).toBe("New");
    expect(pill.className).toContain("hs-new");
    expect(strip()!.textContent).toContain("No tasks yet");
  });

  it("headlines the verdict and quotes the stated status beneath it (R3, reversing v156)", async () => {
    m.getPortfolio.mockResolvedValue({ projects: [summary({ health: "off_track", statedHealth: "on_track", statedAt: "2026-11-10T09:00:00Z", overdueTasks: 3 })] });
    await mount();
    // One headline pill only, and it is the ENGINE VERDICT — the stated
    // status never wears the pill (this test asserted the opposite
    // under v156; the reversal is the release).
    const pills = [...strip()!.querySelectorAll(".pill")];
    expect(pills.map((p) => p.textContent)).toEqual(["Off track"]);
    // Line 2: the stated status as an attributed, dated quote. This
    // mount passes no isOwner, so the non-owner attribution shows.
    expect(strip()!.textContent).toContain("Stated by the project owner · Nov 10, 2026");
    expect(strip()!.textContent).not.toContain("Evidence suggests");
  });

  it("shows the stated quote even when the stated status and the verdict agree (provenance)", async () => {
    m.getPortfolio.mockResolvedValue({ projects: [summary({ health: "at_risk", statedHealth: "at_risk", statedAt: "2026-11-10T09:00:00Z" })] });
    await mount();
    expect(strip()!.querySelector(".pill")!.textContent).toBe("At risk");
    expect(strip()!.textContent).toContain("Stated by the project owner · Nov 10, 2026");
    expect(strip()!.textContent).not.toContain("Evidence suggests");
  });

  it("a stated status still suppresses the New state, but the pill wears the verdict", async () => {
    m.getPortfolio.mockResolvedValue({ projects: [summary({ totalTasks: 0, doneTasks: 0, health: "on_track", statedHealth: "at_risk", statedAt: "2026-11-10T09:00:00Z" })] });
    await mount();
    const pill = strip()!.querySelector(".pill")!;
    expect(pill.textContent).toBe("On track");
    expect(pill.className).not.toContain("hs-new");
  });

  it("renders nothing when the data cannot load or the project is missing", async () => {
    m.getPortfolio.mockRejectedValue(new Error("nope"));
    await mount();
    expect(strip()).toBeNull();
    act(() => root.unmount()); root = createRoot(container);
    m.getPortfolio.mockResolvedValue({ projects: [] });
    await mount();
    expect(strip()).toBeNull();
  });
});

describe("projectReasonParts", () => {
  it("links each problem to the tab that fixes it and keeps the top two", () => {
    const parts = projectReasonParts(summary({
      escalations: ["Budget"], overdueTasks: 2, highRisks: 1,
      healthReasons: [{ code: "overdue_tasks", count: 2 }, { code: "high_risks", count: 1 }],
    }) as any);
    expect(parts).toEqual([{ text: "Needs escalation", tab: "team" }, { text: "2 tasks overdue", tab: "tasks" }]);
    expect(projectReasonParts(summary({
      highRisks: 1,
      healthReasons: [{ code: "high_risks", count: 1 }],
    }) as any, 1)).toEqual([{ text: "1 high risk", tab: "risks" }, { text: "1 decision waiting", tab: "decisions" }]);
  });
});

describe("HealthStrip placement", () => {
  it("sits under the project title on every tab; on the home tab it renders inside the v172 status tier, and the calm home is the one exception", async () => {
    // @ts-ignore node builtin: the app tsconfig has no node types, vitest runs in node
    const { readFileSync } = await import("node:fs");
    const src: string = readFileSync("src/pages/ProjectHome.tsx", "utf8");
    // v171: a light project's calm home carries no strip (its three quiet
    // cards are the whole surface); everywhere else the strip renders.
    // v172: on the standard/full home the standalone strip is replaced by
    // the StatusTier, which renders the same strip unboxed at its top.
    expect(src).toMatch(/\{id && !onCalmHome && tab !== "home" && <HealthStrip projectId=\{id\}/);
    expect(src).toContain('from "../components/StatusTier"');
    // v172: the in-page tab bars are gone (navigation lives in the
    // sidebar); the strip still sits under the page head, before the
    // tab content renders.
    expect(src.indexOf("<HealthStrip")).toBeLessThan(src.indexOf('tab === "home" && onCalmHome'));
    expect(src.indexOf("<HealthStrip")).toBeGreaterThan(src.indexOf("project-page-head"));
  });
});
