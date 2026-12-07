// @vitest-environment jsdom
//
// v222 (F-R7-1): the Projects list row's reading order. The verdict pill
// must be announced BEFORE the member's stated check-in (the Overview
// order); before this fix the pill sat in the right-hand meta group in
// DOM order, so a screen reader heard "You said On track" before the
// "Off track" verdict. The fix moves the verdict cell between the reason
// line and the stated line in the DOM and lets the .pw-row grid place it
// back in the right-hand group visually.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import type { PortfolioData, PortfolioProjectSummary, Project } from "../lib/api";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "owner@example.com", plan: "founding", tour_completed_at: "2026-01-01T00:00:00Z" },
    loading: false,
    refresh: async () => {},
    logout: async () => {},
  }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const calls = { listProjects: vi.fn(), getPortfolio: vi.fn() };
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      listProjects: () => calls.listProjects(),
      listDeletedProjects: async () => ({ projects: [] }),
      getPortfolio: () => calls.getPortfolio(),
      listUserTemplates: async () => ({ templates: [] }),
      getMyToday: async () => { throw new Error("not needed for the row test"); },
      getMyCalendar: async () => ({ items: [] }),
    },
  };
});

vi.mock("../lib/analytics", () => ({ track: () => {} }));

import Dashboard from "../pages/Dashboard";
import { ConfirmProvider } from "../components/ConfirmDialog";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  const zero = { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() {} };
  (Range.prototype as any).getBoundingClientRect = () => zero;
  (Range.prototype as any).getClientRects = () => [];
});
beforeEach(() => {
  Object.values(calls).forEach((c) => c.mockReset());
  localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

function summary(p: Partial<PortfolioProjectSummary> & { id: string }): PortfolioProjectSummary {
  return {
    name: "Alpha", stage: "plan", nextUp: null, escalations: [],
    totalTasks: 69, doneTasks: 26, overdueTasks: 0, openRisks: 0, highRisks: 0,
    openIssues: 0, highIssues: 0, cpi: null, spi: null,
    objectivesCount: 0, avgObjectiveProgress: null, health: "on_track",
    ...p,
  };
}

function portfolio(projects: PortfolioProjectSummary[]): PortfolioData {
  return {
    kpis: {
      activeProjects: projects.length, atRiskProjects: 0, offTrackProjects: 1, overdueTasks: 0, openRisks: 0, highRisks: 6,
      openIssues: 0, highIssues: 0, totalObjectives: 0, objectivesOnTrack: 0, objectivesAtRisk: 0, objectivesOffTrack: 0,
      objectivesAchieved: 0, avgObjectiveProgress: null,
    },
    taskStatusBreakdown: [{ status: "not_started", count: 69 }],
    issueSeverityBreakdown: [],
    upcomingMilestones: [],
    projects,
  } as unknown as PortfolioData;
}

async function renderDashboard(projects: Project[], summaries: PortfolioProjectSummary[]) {
  calls.listProjects.mockResolvedValue({ projects });
  calls.getPortfolio.mockResolvedValue(portfolio(summaries));
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app"]}>
        <ConfirmProvider>
          <Routes>
            <Route path="/app" element={<Dashboard />} />
          </Routes>
        </ConfirmProvider>
      </MemoryRouter>,
    );
  });
  await flush();
}

function rowFor(name: string): HTMLElement {
  const link = [...container.querySelectorAll(".pw-row .pw-name")].find((n) => n.textContent === name);
  expect(link, `row for ${name}`).toBeTruthy();
  return link!.closest(".pw-row") as HTMLElement;
}

function precedes(a: Element, b: Element): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

describe("Projects list row reading order (F-R7-1)", () => {
  it("announces the verdict pill before the stated check-in line", async () => {
    const project: Project = {
      id: "p1", name: "Clinic Construction", description: null,
      created_at: "2026-10-01T00:00:00Z", last_activity_at: "2026-11-27T00:00:00Z",
      is_owner: true, stage: "plan", open_decisions: 4,
    };
    await renderDashboard([project], [summary({
      id: "p1", name: "Clinic Construction", stage: "plan",
      health: "off_track", highRisks: 6,
      statedHealth: "on_track", statedAt: "2026-11-11T12:00:00Z",
    })]);

    const row = rowFor("Clinic Construction");
    const name = row.querySelector(".pw-name")!;
    const reason = row.querySelector(".pw-reason")!;
    const health = row.querySelector(".pw-cell-health")!;
    const stated = row.querySelector(".pw-stated")!;
    const activity = row.querySelector(".pw-activity")!;
    const stage = row.querySelector(".pw-cell-stage")!;
    const progress = row.querySelector(".pw-progress")!;
    const menu = row.querySelector('button[aria-label="Actions for Clinic Construction"]')!;

    expect(health.textContent).toContain("Off track");
    expect(stated.textContent).toContain("You said On track");

    // The full target order: name → reason → verdict → stated → activity
    // → stage → progress → actions menu.
    const order = [name, reason, health, stated, activity, stage, progress, menu];
    for (let i = 0; i < order.length - 1; i++) {
      expect(precedes(order[i], order[i + 1]),
        `${order[i].className || order[i].tagName} should precede ${order[i + 1].className || order[i + 1].tagName}`).toBe(true);
    }
    // The F-R7-1 assertion itself, named plainly.
    expect(precedes(health, stated)).toBe(true);
  });

  it("a closed project's Closed pill rides in the same early cell", async () => {
    const project: Project = {
      id: "p2", name: "Wrapped Up", description: null,
      created_at: "2026-09-01T00:00:00Z", last_activity_at: "2026-11-20T00:00:00Z",
      is_owner: true, stage: "plan", closed_at: "2026-11-20T00:00:00Z",
    };
    await renderDashboard([project], [summary({
      id: "p2", name: "Wrapped Up", stage: "plan", health: "on_track",
      statedHealth: "on_track", statedAt: "2026-11-11T12:00:00Z",
    })]);

    const row = rowFor("Wrapped Up");
    const reason = row.querySelector(".pw-reason")!;
    const health = row.querySelector(".pw-cell-health")!;
    const activity = row.querySelector(".pw-activity")!;
    const stage = row.querySelector(".pw-cell-stage")!;
    const progress = row.querySelector(".pw-progress")!;

    expect(health.textContent).toContain("Closed");
    // The stated line is suppressed on closed rows, as before.
    expect(row.querySelector(".pw-stated")).toBeNull();
    // The Closed pill precedes the rest of the row's meta, as the verdict does.
    expect(precedes(reason, health)).toBe(true);
    expect(precedes(health, activity)).toBe(true);
    expect(precedes(health, stage)).toBe(true);
    expect(precedes(health, progress)).toBe(true);
  });
});

// The visual contract the DOM move relies on: jsdom cannot run the
// cascade, so — like the v220 background contract — this reads the
// stylesheet and the row source and pins the rules that keep the pill
// in its right-hand slot.
// @ts-ignore node types are not in the app tsconfig
const readText = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;

describe("row grid contract (visual identity)", () => {
  it("the row is a grid and the verdict cell spans the text stack in column 2", async () => {
    const css = await readText("src/index.css");
    expect(css).toMatch(/^\.pw-row \{[^}]*display: grid/m);
    expect(css).toContain(".pw-row .pw-cell-health { grid-column: 2; grid-row: 1 / span 2; }");
    expect(css).toContain(".pw-meta { grid-column: 3; grid-row: 1 / span 2; margin-left: -2px; }");
    expect(css).toContain(".pw-tail { grid-column: 1; grid-row: 2;");
  });

  it("the Dashboard source renders the verdict cell between reason and stated", async () => {
    const src = await readText("src/pages/Dashboard.tsx");
    const list = src.slice(src.indexOf('"pw-list"'));
    const reasonIdx = list.indexOf("pw-reason");
    const healthIdx = list.indexOf("pw-cell-health");
    const statedIdx = list.indexOf("pw-stated");
    expect(reasonIdx).toBeGreaterThan(-1);
    expect(healthIdx).toBeGreaterThan(reasonIdx);
    expect(statedIdx).toBeGreaterThan(healthIdx);
  });
});
