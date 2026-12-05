// @vitest-environment jsdom
//
// Today screen (v185, redesign Phase 2): the honest headline, the
// Waiting on you panel, the Tasks panel with view tabs over one list,
// the Projects panel (status with its reason), the milestones strip,
// and the kept Wrap up panel. Jump back in is retired (F-2).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { localDateKey, addDays } from "../lib/today";
import { fmtDay } from "../lib/format";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", email: "karissa@x.co", display_name: "Karissa Keaton", plan: "free" }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const m = vi.hoisted(() => ({ getMyToday: vi.fn(), getPortfolio: vi.fn(), updateTask: vi.fn(), createTask: vi.fn() }));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, ...m } };
});

import Today from "../pages/Today";

const today = localDateKey(new Date());
const task = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: `Task ${id}`, status: "not_started", owner_name: null, due_date: today,
  project_id: "p1", project_name: "Harbor Street", project_stage: "execute", ...over,
});
const decision = (id: string, over: Record<string, unknown> = {}) => ({
  id, projectId: "p1", projectName: "Harbor Street", title: `Decision ${id}`, context: null,
  deadline: addDays(today, 3), createdAt: new Date(Date.now() - 5 * 86400000).toISOString(),
  recipients: ["Sponsor"], publicToken: "tok", ...over,
});
const portfolio = (over: Record<string, unknown> = {}) => ({
  kpis: {}, taskStatusBreakdown: [], issueSeverityBreakdown: [],
  projects: [
    { id: "p1", name: "Harbor Street", stage: "execute", health: "off_track", statedHealth: "on_track", statedAt: new Date(Date.now() - 86400000).toISOString(), isOwner: true },
    { id: "p2", name: "Launch", stage: "execute", health: "on_track", isOwner: true },
  ],
  upcomingMilestones: [
    { id: "m1", title: "Inspection", date: addDays(today, 3), status: "not_done", projectId: "p1", projectName: "Harbor Street" },
    { id: "m2", title: "Handover", date: addDays(today, 5), status: "not_done", projectId: "p2", projectName: "Launch" },
    { id: "m3", title: "Go live", date: addDays(today, 9), status: "not_done", projectId: "p2", projectName: "Launch" },
    { id: "m4", title: "Review", date: addDays(today, 12), status: "not_done", projectId: "p1", projectName: "Harbor Street" },
  ],
  undatedMilestones: 0,
  openDecisions: [],
  openRisks: [
    { id: "r1", projectId: "p1", projectName: "Harbor Street", title: "Risk 1", probability: "high", impact: "high", probability_score: 4, impact_score: 4, status: "open", ownerName: null, created_at: new Date().toISOString() },
  ],
  openIssues: [],
  ...over,
});

let container: HTMLDivElement; let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.updateTask.mockResolvedValue({ task: {} });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });

async function mount(tasks: unknown[], pf: Record<string, unknown> = {}) {
  m.getMyToday.mockResolvedValue({ tasks, recentlyDone: [], truncated: false });
  m.getPortfolio.mockResolvedValue(portfolio(pf));
  await act(async () => { root.render(<MemoryRouter><Today /></MemoryRouter>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}
const btn = (label: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label) as HTMLButtonElement | undefined;
const tab = (label: string) => Array.from(container.querySelectorAll('[role="tab"]')).find((b) => b.textContent?.includes(label)) as HTMLButtonElement | undefined;

describe("Today (Phase 2)", () => {
  it("leads with the waiting decisions: headline, evidence, one lime action, soonest first", async () => {
    await mount([task("1")], {
      openDecisions: [
        decision("later", { deadline: addDays(today, 10), title: "Approve the budget?" }),
        decision("soon", { deadline: addDays(today, 3), title: "Approve the project charter?" }),
      ],
    });
    expect(container.querySelector("h1")?.textContent).toBe("2 decisions are waiting on you");
    expect(container.textContent).toContain(`needed by ${fmtDay(addDays(today, 3))}`);
    const primaries = container.querySelectorAll(".btn-primary");
    expect(primaries.length).toBe(1);
    expect(primaries[0].textContent).toBe("Review the charter decision");
    expect(primaries[0].getAttribute("href")).toBe("/app/projects/p1?tab=decisions");
    // The panel lists soonest first and names the decider.
    const rows = Array.from(container.querySelectorAll('[aria-label="Waiting on you"] .tn-row'));
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain("Approve the project charter?");
    expect(rows[0].textContent).toContain("waiting on Sponsor");
    expect(rows[0].textContent).toContain(`Needed by ${fmtDay(addDays(today, 3))}`);
    expect(container.textContent).toContain("See all decisions");
    // F-2: Jump back in is gone.
    expect(container.textContent).not.toContain("Jump back in");
  });

  it("shows real due dates as pills and groups the Tasks panel by due date", async () => {
    await mount([
      task("week", { due_date: addDays(today, 3) }),
      task("late", { due_date: addDays(today, -2) }),
      task("now"),
      task("nodate", { due_date: null }),
    ]);
    const panel = container.querySelector('[aria-label="Tasks"]')!;
    const titles = Array.from(panel.querySelectorAll(".tn-row .tn-row-title")).map((n) => n.textContent);
    expect(titles).toEqual(["Task late", "Task now", "Task week", "Task nodate"]);
    expect(panel.textContent).toContain("2d late");
    expect(panel.textContent).toContain("Due today");
    expect(panel.textContent).toContain(`Due ${fmtDay(addDays(today, 3))}`);
    expect(panel.textContent).toContain("No date");
    // No inline date editing on Today any more (T-F10: editing lives in Detail).
    expect(panel.querySelector('input[type="date"]')).toBeNull();
  });

  it("view tabs filter one list: No owner, Blocked, Done", async () => {
    await mount([
      task("owned", { owner_name: "Sam" }),
      task("blocked", { status: "blocked" }),
      task("plain"),
    ]);
    await act(async () => { tab("No owner")!.click(); });
    let panel = container.querySelector('[aria-label="Tasks"]')!;
    expect(panel.textContent).toContain("Task plain");
    expect(panel.textContent).toContain("Task blocked");
    expect(panel.textContent).not.toContain("Task owned");
    await act(async () => { tab("Blocked")!.click(); });
    panel = container.querySelector('[aria-label="Tasks"]')!;
    expect(panel.textContent).toContain("Task blocked");
    expect(panel.textContent).not.toContain("Task plain");
    await act(async () => { tab("Done")!.click(); });
    panel = container.querySelector('[aria-label="Tasks"]')!;
    expect(panel.textContent).toContain("Nothing closed yet today.");
  });

  it("marks a task done and offers Undo in the Done view", async () => {
    await mount([task("2")]);
    await act(async () => { btn("Mark done: Task 2")!.click(); });
    expect(m.updateTask).toHaveBeenCalledWith("2", { status: "done" });
    await act(async () => { tab("Done")!.click(); });
    const panel = container.querySelector('[aria-label="Tasks"]')!;
    expect(panel.textContent).toContain("You closed 1 task today.");
    expect(panel.textContent).toContain("Task 2");
    await act(async () => { btn("Undo")!.click(); });
    expect(m.updateTask).toHaveBeenLastCalledWith("2", { status: "not_started" });
  });

  it("v212: the Due next circle carries a tooltip saying what it does", async () => {
    await mount([task("2")]);
    const check = btn("Mark done: Task 2")!;
    expect(check).toBeTruthy();
    expect(check.getAttribute("title")).toBe("Mark done: Task 2");
  });

  it("v212: marking done shows the Undo bar, and its Undo restores the task's real prior status", async () => {
    await mount([task("7", { status: "in_progress" })]);
    await act(async () => { btn("Mark done: Task 7")!.click(); });
    expect(m.updateTask).toHaveBeenCalledWith("7", { status: "done" });
    const bar = container.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("marked done");
    expect(bar?.textContent).toContain("Task 7");
    await act(async () => { btn("Undo")!.click(); });
    expect(m.updateTask).toHaveBeenLastCalledWith("7", { status: "in_progress" });
    expect(container.querySelector(".tk-undo")).toBeNull();
  });

  it("quick-add creates the task in the chosen project, due today", async () => {
    m.createTask.mockResolvedValue({ task: task("9", { title: "New one", owner_name: "Karissa Keaton" }) });
    await mount([task("2")]);
    const input = container.querySelector<HTMLInputElement>("#tw-add-title")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setter.call(input, "New one"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => { container.querySelector("form.tn-quickadd")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(m.createTask).toHaveBeenCalledWith("p1", "New one", "Karissa Keaton", today);
    expect(container.textContent).toContain("New one");
  });

  it("says so when no task has an owner, with the true count and the fix", async () => {
    await mount([task("1"), task("2"), task("3")]);
    const panel = container.querySelector('[aria-label="Tasks"]')!;
    expect(panel.textContent).toContain("No owners yet.");
    expect(panel.textContent).toContain("None of the 3 open tasks has an owner.");
    expect(panel.textContent).toContain("Assign owners in each project's Tasks tab");
  });

  it("Projects panel: status pill with its reason (high risks + what you said)", async () => {
    await mount([task("1")]);
    const panel = container.querySelector('[aria-label="Projects"]')!;
    expect(panel.textContent).toContain("Harbor Street");
    expect(panel.textContent).toContain("1 high risk");
    expect(panel.textContent).toContain("You said On track");
    expect(panel.textContent).toContain("Off track");
  });

  it("milestones strip shows the first three of the shared list as cards", async () => {
    await mount([task("1")]);
    const miles = container.querySelectorAll(".tn-mile");
    expect(miles.length).toBe(3);
    expect(miles[0].textContent).toContain("Inspection");
    expect(container.textContent).not.toContain("Review");
  });

  it("wrap up still moves today's tasks to tomorrow (F-3: panel kept)", async () => {
    await mount([task("2"), task("3")]);
    await act(async () => { btn("Wrap up the day")!.click(); });
    expect(container.textContent).toContain("Check-in note you can paste anywhere");
    await act(async () => { btn("Move 2 to tomorrow")!.click(); });
    expect(m.updateTask).toHaveBeenCalledWith("2", { due_date: addDays(today, 1) });
    expect(m.updateTask).toHaveBeenCalledWith("3", { due_date: addDays(today, 1) });
  });

  it("a clear day says so honestly", async () => {
    await mount([task("5", { due_date: addDays(today, 20) })]);
    expect(container.querySelector("h1")?.textContent).toBe("Your day is clear");
    expect(container.textContent).toContain("Nothing is overdue, nothing is due today, and nothing is waiting on you.");
  });

  it("the Getting started card has a labeled Dismiss button that tucks it into the slim line (v185.1)", async () => {
    localStorage.clear();
    await mount([task("1")]);
    // The card is up (a first project exists, the checklist is not
    // done): its dismiss is a real labeled button, not the old 20px
    // multiplication sign nobody could find.
    const dismiss = container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss the getting-started checklist"]')!;
    expect(dismiss).not.toBeNull();
    expect(dismiss.textContent).toBe("Dismiss");
    expect(dismiss.classList.contains("getting-started-dismiss")).toBe(true);
    await act(async () => { dismiss.click(); });
    // Dismissing is a pause: the slim progress line with Keep going.
    const slim = container.querySelector(".getting-started-slim")!;
    expect(slim).not.toBeNull();
    expect(slim.textContent).toContain("Getting started");
    expect(Array.from(slim.querySelectorAll("button")).some((b) => b.textContent === "Keep going")).toBe(true);
    localStorage.clear();
  });

  it("first-time user with no projects sees one clear next step", async () => {
    m.getMyToday.mockResolvedValue({ tasks: [], recentlyDone: [], truncated: false });
    m.getPortfolio.mockResolvedValue(portfolio({ projects: [], upcomingMilestones: [] }));
    await act(async () => { root.render(<MemoryRouter><Today /></MemoryRouter>); });
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(container.querySelector("h1")?.textContent).toBe("Nothing on your plate yet");
    const link = Array.from(container.querySelectorAll("a")).find((a) => a.textContent === "Start a project")!;
    expect(link.getAttribute("href")).toBe("/app/projects");
  });
});
