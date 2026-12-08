// @vitest-environment jsdom
//
// The new app (src/next): Reports (mockups R6 report builder, R20 board
// summary), with the server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { getPortfolio: vi.fn(), getStage: vi.fn(), listRisks: vi.fn(), listDecisions: vi.fn(), listTasks: vi.fn(), listReportSchedules: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Reports from "../next/pages/Reports";
import { ToastProvider } from "../next/Toast";
import { MAIN_NAV } from "../next/nav";
import {
  buildReport, compactMoney, decisionLines, defaultSections, mondayOf, reportAsText, stageProgress, topRisks, whereWeAre, workloadLines,
} from "../next/boardReport";

const summary = (o: any = {}) => ({
  id: "p1", name: "Case system modernization", stage: "plan", closed_at: null, health: "on_track",
  totalTasks: 62, doneTasks: 18, overdueTasks: 0, openRisks: 2, highRisks: 2, bac: 5148000, ac: 118000, ...o,
});
const stage = (done = 7, total = 11) => ({ stage: "plan", gatesEnabled: false, checklist: { title: "", items: [], done, total, optionalNote: null }, band: { state: "quiet", message: "" } });
const risk = (o: any) => ({ description: null, probability: "medium", impact: "medium", probability_score: null, impact_score: null, mitigation: null, owner_name: null, status: "open", created_at: "2026-11-01", updated_at: "", resolved_at: null, ...o });
const decision = (o: any) => ({ context: null, options: [], deadline: null, public_token: "t", status: "open", created_at: "2026-11-01", chosen_option: null, responder_name: null, responded_at: null, outcome_confirmed_at: null, records: [], recipients: [], ...o });
const task = (o: any) => ({ description: null, status: "not_started", owner_name: null, start_date: null, due_date: null, stakeholder_id: null, parent_task_id: null, roadmap_item_id: null, ...o });

const RISKS = [
  risk({ id: "r1", title: "Contract award delayed", probability: "high", impact: "high", owner_name: "Contracting Officer" }),
  risk({ id: "r2", title: "Legacy data quality.", probability: "medium", impact: "high", owner_name: "Data Migration Lead" }),
  risk({ id: "r3", title: "Training room unavailable", probability: "low", impact: "low" }),
  risk({ id: "r4", title: "Closed one", status: "resolved" }),
];
const DECISIONS = [
  decision({ id: "d2", title: "Confirm the budget", deadline: "2027-04-02" }),
  decision({ id: "d1", title: "Steering committee meeting day?", deadline: "2026-12-18" }),
  decision({ id: "d3", title: "Old one", status: "resolved" }),
];
const TASKS = [
  task({ id: "t1", owner_name: "Maria", due_date: "2026-12-01" }),
  task({ id: "t2", owner_name: "Maria" }),
  task({ id: "t3", owner_name: "Dana", status: "blocked" }),
  task({ id: "t4", owner_name: "" }),
  task({ id: "t5", owner_name: "Dana", status: "done" }),
];

describe("report helpers", () => {
  it("writes money short", () => {
    expect(compactMoney(5148000)).toBe("$5.15M");
    expect(compactMoney(2000000)).toBe("$2M");
    expect(compactMoney(468000)).toBe("$468K");
    expect(compactMoney(950)).toBe("$950");
    expect(compactMoney(null)).toBe("--");
  });

  it("shows stages before the current one as done and the current one from its checklist", () => {
    const bars = stageProgress("plan", stage(7, 11).checklist as any, false);
    expect(bars.map((b) => [b.label, b.percent, b.current])).toEqual([["Initiate", 100, false], ["Plan", 64, true], ["Do", 0, false], ["Close", 0, false]]);
    expect(stageProgress("plan", stage(0, 0).checklist as any, true).every((b) => b.percent === 100)).toBe(true);
  });

  it("says where the project is in plain words", () => {
    expect(whereWeAre({ stage: "plan", closed: false, stagePercent: 64, overdue: 0, blocked: 0 })).toBe("Plan is 64% complete. Nothing is late or blocked.");
    expect(whereWeAre({ stage: "execute", closed: false, stagePercent: 20, overdue: 3, blocked: 1 })).toBe("Do is 20% complete. 3 tasks are late. 1 task is blocked.");
  });

  it("lists the worst open risks with owners, and counts the ones without", () => {
    const r = topRisks(RISKS as any, 2);
    expect(r.lines.map((l) => l.text)).toEqual(["Contract award delayed. Owner: Contracting Officer.", "Legacy data quality. Owner: Data Migration Lead."]);
    expect(r).toMatchObject({ high: 2, total: 3, unowned: 1 });
    expect(topRisks(RISKS as any, 5).lines[2].text).toBe("Training room unavailable. No owner yet.");
  });

  it("lists open decisions, soonest first", () => {
    expect(decisionLines(DECISIONS as any)).toEqual(["Steering committee meeting day, by Dec 18.", "Confirm the budget, by Apr 2."]);
  });

  it("counts open work per person, with no owner last", () => {
    expect(workloadLines(TASKS as any, "2026-12-08")).toEqual([
      { owner: "Maria", open: 2, late: 1 }, { owner: "Dana", open: 1, late: 0 }, { owner: "No owner", open: 1, late: 0 },
    ]);
  });

  it("gives executives a short list and the team its workload", () => {
    expect(defaultSections("sponsor")).not.toContain("workload");
    expect(defaultSections("team")).toContain("workload");
    expect(defaultSections("client")).not.toContain("budget");
    const exec = buildReport({ summary: summary() as any, stage: stage() as any, risks: RISKS as any, decisions: DECISIONS as any, tasks: TASKS as any, audience: "sponsor", todayKey: "2026-12-08" });
    expect(exec.risks.lines).toHaveLength(2);
    expect(exec.weekOf).toBe("Week of Dec 7, 2026");
    expect(exec.where).toBe("Plan is 64% complete. 1 task is blocked.");
    expect(exec.budget).toEqual({ total: "$5.15M", spent: "$118K", spentPercent: 2 });
    const team = buildReport({ summary: summary() as any, stage: stage() as any, risks: RISKS as any, decisions: DECISIONS as any, tasks: TASKS as any, audience: "team", todayKey: "2026-12-08" });
    expect(team.risks.lines).toHaveLength(3);
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
  });

  it("turns the report into plain text, only with the chosen parts", () => {
    const r = buildReport({ summary: summary() as any, stage: stage() as any, risks: RISKS as any, decisions: DECISIONS as any, tasks: TASKS as any, audience: "sponsor", todayKey: "2026-12-08" });
    const text = reportAsText(r, ["health", "budget"]);
    expect(text).toContain("Overall: On track.");
    expect(text).toContain("Budget: $5.15M, 2% spent.");
    expect(text).not.toContain("Top risks");
  });

  it("is a ready page in the main nav", () => {
    expect(MAIN_NAV.find((n) => n.label === "Reports")!.ready).toBe(true);
  });
});

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.getPortfolio.mockImplementation(async (id?: string) => ({
    projects: id ? [summary({ id, name: id === "p2" ? "Pilot rollout" : "Case system modernization" })] : [summary(), summary({ id: "p2", name: "Pilot rollout" }), summary({ id: "p3", name: "Old project", closed_at: "2026-01-01" })],
  }));
  mocks.getStage.mockResolvedValue(stage());
  mocks.listRisks.mockResolvedValue({ risks: RISKS });
  mocks.listDecisions.mockResolvedValue({ decisions: DECISIONS });
  mocks.listTasks.mockResolvedValue({ tasks: TASKS });
  mocks.listReportSchedules.mockResolvedValue({ schedules: [] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(url = "/next/reports") {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[url]}><ToastProvider><Routes><Route path="/next/reports" element={<Reports />} /></Routes></ToastProvider></MemoryRouter>);
  });
  for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const text = () => container.textContent ?? "";
const button = (match: string) => [...container.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes(match)) as HTMLButtonElement;
const checkbox = (label: string) => [...container.querySelectorAll("label")].find((l) => l.textContent === label)!.querySelector("input") as HTMLInputElement;
const preview = () => container.querySelector(".nx-rb-doc")?.textContent ?? "";
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); }

describe("Reports page", () => {
  it("writes an executive summary for the first open project", async () => {
    await render();
    expect(mocks.listRisks).toHaveBeenCalledWith("p1");
    expect(preview()).toContain("Case system modernization");
    expect(preview()).toContain("Prepared for the executive sponsor.");
    expect(preview()).toContain("18 of 62");
    expect(preview()).toContain("$5.15M");
    expect(preview()).toContain("Steering committee meeting day, by Dec 18.");
    expect(preview()).toContain("Contract award delayed. Owner: Contracting Officer.");
    expect(preview()).not.toContain("Training room unavailable");
    expect(preview()).not.toContain("Open work by person");
    expect(container.querySelector('[aria-label="Plan progress"]')!.getAttribute("aria-valuenow")).toBe("64");
  });

  it("changes the detail for the team, and lets you leave parts out", async () => {
    await render();
    await click(button("Team"));
    expect(preview()).toContain("Prepared for the project team.");
    expect(preview()).toContain("Open work by person");
    expect(preview()).toContain("Training room unavailable");
    expect(preview()).not.toContain("Budget");
    await click(checkbox("Risks"));
    expect(preview()).not.toContain("Top risks");
    await click(checkbox("Budget"));
    expect(preview()).toContain("$5.15M");
  });

  it("opens the project named in the link", async () => {
    await render("/next/reports?project=p2");
    expect(mocks.listRisks).toHaveBeenCalledWith("p2");
    expect(preview()).toContain("Pilot rollout");
  });

  it("copies the report as text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await render();
    await click(button("Copy as text"));
    expect(writeText.mock.calls[0][0]).toContain("Overall: On track.");
    expect(text()).toContain("Copied");
  });

  it("opens the print window for a PDF", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    await render();
    await click(button("Download as PDF"));
    expect(print).toHaveBeenCalled();
    print.mockRestore();
  });

  it("says when there is nothing to report on", async () => {
    mocks.getPortfolio.mockResolvedValue({ projects: [] });
    await render();
    expect(text()).toContain("No projects to report on yet");
  });

  it("shows a kind message when a project will not load", async () => {
    mocks.listRisks.mockRejectedValue(new Error("down"));
    await render();
    expect(button("Try again")).toBeDefined();
  });
});
