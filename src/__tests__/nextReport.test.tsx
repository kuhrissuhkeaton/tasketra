// @vitest-environment jsdom
//
// The new app (src/next): the weekly status report (mockup U6), drafted
// from the week's work, with the server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let currentUser: any = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = {
  getProject: vi.fn(), getWeeklyReport: vi.fn(), listTasks: vi.fn(), getToday: vi.fn(), getPortfolio: vi.fn(), createStatusUpdate: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Report from "../next/pages/Report";
import { ToastProvider } from "../next/Toast";
import { draftReport, dueNextWeek, lines, reportText, riskLines, snapshot, weekOf, weekTitle } from "../next/report";
import { projectHref } from "../next/project";

const report = (over: any = {}): any => ({
  rangeDays: 7, generatedAt: "2026-12-09T12:00:00Z",
  tasksCompleted: [
    { id: "c1", title: "Held project kickoff meeting", owner_name: "Jordan Lee", updated_at: "2026-12-07T10:00:00Z" },
    { id: "c2", title: "Confirmed business case with sponsor", owner_name: null, updated_at: "2026-12-08T10:00:00Z" },
  ],
  tasksAdded: [], issuesOpened: [], issuesResolved: [], risksResolved: [], decisionsMade: [],
  risksOpened: [{ id: "r2", title: "Vendor may slip", probability: "medium", impact: "high", owner_name: null, created_at: "2026-12-08T00:00:00Z" }],
  statusUpdates: [],
  snapshot: { open_tasks: 9, blocked_tasks: 1, open_issues: 0, urgent_issues: 0, open_risks: 2, open_decisions: 1 },
  stage: "initiate",
  budget: { bac: 100000, ac: 2000, cpi: null, spi: null, eac: null, percentComplete: null, tasksDone: 4, tasksTotal: 13 },
  charter: null,
  ...over,
});
const today = (over: any = {}): any => ({
  urgentRisks: [{ id: "r1", title: "Legacy documentation is incomplete", probability: "high", impact: "high", owner_name: "Solution Architect", status: "open" }],
  awaitingDecisions: [{ id: "d1", title: "Confirm steering committee meeting day", created_at: "2026-12-01T00:00:00Z", deadline: "2026-12-18", recipients: [], public_token: "x" }],
  overdueTasks: [], blockedTasks: [], staleTasks: [], urgentIssues: [],
  ...over,
});
const task = (over: any) => ({ id: "t", project_id: "p1", title: "Task", status: "not_started", due_date: null, parent_task_id: null, ...over });
const TASKS = [
  task({ id: "n1", title: "Get charter signed", due_date: "2026-12-14" }),
  task({ id: "n2", title: "Finish stakeholder list", due_date: "2026-12-16" }),
  task({ id: "n3", title: "Already done", due_date: "2026-12-15", status: "done" }),
  task({ id: "n4", title: "Later work", due_date: "2026-12-28" }),
];
const WEEK = weekOf("2026-12-09");

describe("report drafting", () => {
  it("finds this week and next, Monday to Friday", () => {
    expect(WEEK).toEqual({ start: "2026-12-07", end: "2026-12-11", nextStart: "2026-12-14", nextEnd: "2026-12-18" });
    expect(weekOf("2026-12-13").start).toBe("2026-12-07"); // Sunday belongs to the week before
    expect(weekOf("2026-12-07").start).toBe("2026-12-07");
    expect(weekTitle(WEEK)).toBe("Weekly status: Dec 7 to Dec 11");
  });

  it("lists open tasks due next week only", () => {
    expect(dueNextWeek(TASKS as any, WEEK).map((t) => t.id)).toEqual(["n1", "n2"]);
  });

  it("writes risks and waiting decisions in plain words", () => {
    expect(riskLines(report(), today())).toEqual([
      "Legacy documentation is incomplete. Owner: Solution Architect.",
      "New risk: Vendor may slip.",
      "Decision needed by Dec 18: Confirm steering committee meeting day.",
    ]);
  });

  it("drafts a summary when there is no check-in", () => {
    const d = draftReport({ report: report(), today: today(), tasks: TASKS as any, week: WEEK, health: "on_track", stage: "initiate" });
    expect(d.health).toBe("on_track");
    expect(d.summary).toBe("Initiate is on track. 2 tasks finished this week and 2 tasks are due next week.");
    expect(lines(d.done)).toEqual(["Held project kickoff meeting", "Confirmed business case with sponsor"]);
    expect(lines(d.next)).toEqual(["Get charter signed", "Finish stakeholder list"]);
  });

  it("leads with the PM's latest check-in and its health", () => {
    const r = report({ statusUpdates: [
      { id: "s1", body: "old", rawBody: "Old note", health: "on_track", created_at: "2026-12-07T00:00:00Z", author_user_id: "u1", can_edit: true },
      { id: "s2", body: "new", rawBody: "Charter is with the sponsor.", health: "at_risk", created_at: "2026-12-09T00:00:00Z", author_user_id: "u1", can_edit: true },
    ] });
    const d = draftReport({ report: r, today: today(), tasks: [], week: WEEK, health: "on_track", stage: "initiate" });
    expect(d.health).toBe("at_risk");
    expect(d.summary).toBe("Charter is with the sponsor.");
  });

  it("mentions late work in the drafted summary", () => {
    const d = draftReport({ report: report(), today: today({ overdueTasks: [{ id: "x", title: "x", due_date: "2026-12-01" }] }), tasks: [], week: WEEK, health: null, stage: null });
    expect(d.summary).toContain("1 task is past due.");
  });

  it("shows a live snapshot", () => {
    expect(snapshot(report(), today())).toEqual([
      { label: "Schedule", value: "nothing late" },
      { label: "Budget", value: "2% used" },
      { label: "Tasks", value: "4 of 13 done" },
      { label: "Open", value: "9 tasks, 1 blocked task" },
      { label: "Decisions waiting", value: "1" },
    ]);
    expect(snapshot(report({ budget: null }), null).map((s) => s.label)).not.toContain("Budget");
  });

  it("turns the report into email or chat text, skipping empty sections", () => {
    const d = { health: "on_track" as const, summary: "All good.", done: "One\n\nTwo", next: "", risks: "A risk" };
    const email = reportText(d, "Case system", WEEK, "email", [{ label: "Budget", value: "2% used" }]);
    expect(email).toContain("Case system: weekly status, Dec 7 to Dec 11");
    expect(email).toContain("Overall: On track\nAll good.");
    expect(email).toContain("Done this week\n- One\n- Two");
    expect(email).not.toContain("Next week");
    expect(email).toContain("Snapshot\nBudget: 2% used");
    const chat = reportText(d, "Case system", WEEK, "chat", []);
    expect(chat).toContain("*Done this week*\n• One\n• Two");
  });

  it("links Share status to the new report", () => {
    expect(projectHref("p1", "report")).toBe("/next/projects/p1/status");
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
  currentUser = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
  mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system", stage: "initiate" } });
  mocks.getWeeklyReport.mockResolvedValue(report());
  mocks.listTasks.mockResolvedValue({ tasks: [] });
  mocks.getToday.mockResolvedValue(today());
  mocks.getPortfolio.mockResolvedValue({ projects: [{ id: "p1", health: "on_track" }] });
  mocks.createStatusUpdate.mockResolvedValue({ statusUpdate: {} });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render() {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/next/projects/p1/status"]}>
        <ToastProvider><Routes><Route path="/next/projects/:id/status" element={<Report />} /></Routes></ToastProvider>
      </MemoryRouter>,
    );
  });
  await flush();
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }
async function type(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("Weekly status page", () => {
  it("drafts the report from the week's work", async () => {
    await render();
    expect(text()).toContain("Weekly status:");
    expect((container.querySelector("#nx-r-done-text") as HTMLTextAreaElement).value).toContain("Held project kickoff meeting");
    expect((container.querySelector("#nx-r-risks-text") as HTMLTextAreaElement).value).toContain("Decision needed by Dec 18");
    expect(text()).toContain("From 2 completed tasks");
    expect(text()).toContain("Drafted from 4 updates this week.");
    expect(text()).toContain("Sending and scheduling from Tasketra are not ready yet.");
  });

  it("lets the PM edit, then redraft back to the original", async () => {
    await render();
    const summary = container.querySelector("#nx-r-summary") as HTMLTextAreaElement;
    await type(summary, "Charter signed today.");
    expect((container.querySelector("#nx-r-preview") as HTMLTextAreaElement).value).toContain("Charter signed today.");
    await click(button("Redraft"));
    expect((container.querySelector("#nx-r-summary") as HTMLTextAreaElement).value).not.toContain("Charter signed today.");
    expect(button("Redraft")).toBeUndefined();
  });

  it("switches the preview to a chat message", async () => {
    await render();
    await click(button("Chat message"));
    expect((container.querySelector("#nx-r-preview") as HTMLTextAreaElement).value).toContain("*Done this week*");
    expect(button("Copy chat message")).toBeDefined();
  });

  it("copies the report and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await render();
    await click(button("Copy for email"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Case system: weekly status"));
    expect(text()).toContain("Report copied");
  });

  it("saves the report to the project's updates with its health", async () => {
    await render();
    await click(button("At risk"));
    await click(button("Save to project updates"));
    expect(mocks.createStatusUpdate).toHaveBeenCalledWith("p1", expect.stringContaining("Overall: At risk"), "at_risk");
    expect(text()).toContain("Saved to this project's updates");
  });

  it("offers print for PDF", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    await render();
    await click(button("PDF"));
    await click(button("Print or save as PDF"));
    expect(print).toHaveBeenCalled();
    print.mockRestore();
  });

  it("is view only while paused, but can still be copied", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    await render();
    expect((container.querySelector("#nx-r-summary") as HTMLTextAreaElement).disabled).toBe(true);
    expect(button("Save to project updates")).toBeUndefined();
    expect(button("Copy for email")).toBeDefined();
  });

  it("still drafts when the extra calls fail", async () => {
    mocks.getToday.mockRejectedValue(new Error("down"));
    mocks.getPortfolio.mockRejectedValue(new Error("down"));
    await render();
    expect((container.querySelector("#nx-r-done-text") as HTMLTextAreaElement).value).toContain("Held project kickoff meeting");
  });

  it("shows a kind message when the report will not load", async () => {
    mocks.getWeeklyReport.mockRejectedValue(new Error("down"));
    await render();
    expect(button("Try again")).toBeDefined();
  });
});
