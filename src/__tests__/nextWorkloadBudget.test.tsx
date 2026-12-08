// @vitest-environment jsdom
//
// The new app (src/next): Workload (mockup R1) and Budget (mockup R2),
// from the data the app records today, with the server calls mocked.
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
  getWorkload: vi.fn(), getProject: vi.fn(), getBudget: vi.fn(), setBudget: vi.fn(), addCostEntry: vi.fn(), deleteCostEntry: vi.fn(),
  setCapacity: vi.fn(), addTimeOff: vi.fn(), deleteTimeOff: vi.fn(), addBudgetLine: vi.fn(), updateBudgetLine: vi.fn(), deleteBudgetLine: vi.fn(), restoreBudgetLine: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Workload from "../next/pages/Workload";
import Budget from "../next/pages/Budget";
import { ToastProvider } from "../next/Toast";
import { busiest, capacityMap, daysOffFor, fit, fmtHours, holidaysIn, hoursGrid, initials, load, suggestFix, workdays, workloadGrid, workloadWeeks } from "../next/workload";
import { budgetSummary, fiscalYearOf, lineTotals, paceWords, parseMoney, reserveLeft, spendByFiscalYear } from "../next/budget";
import { todayKeyInZone } from "../lib/format";
import { addDays } from "../next/schedule";

const W = (owner: string, dueDate: string | null, projectId = "p1", projectName = "Case system") => ({ owner, dueDate, projectId, projectName, projectHealth: "on_track" });
const START = "2026-12-06"; // a Sunday
const TODAY = "2026-12-08";

describe("workload counting", () => {
  it("makes four Sunday-to-Saturday weeks", () => {
    expect(workloadWeeks(START).map((w) => `${w.start}..${w.end} ${w.label}`)).toEqual([
      "2026-12-06..2026-12-12 Week of Dec 6", "2026-12-13..2026-12-19 Week of Dec 13",
      "2026-12-20..2026-12-26 Week of Dec 20", "2026-12-27..2027-01-02 Week of Dec 27",
    ]);
  });

  it("counts tasks due per person per week, with late, undated and later work apart", () => {
    const tasks = [
      W("Maria", "2026-12-09"), W("Maria", "2026-12-10"), W("Maria", "2026-12-15"), W("Maria", "2026-12-01"),
      W("Lee", "2026-12-28"), W("Lee", null), W("Lee", "2027-02-01"),
      W("Unassigned", "2026-12-09"), W("Unassigned", null, "p2", "Portal"), W("Unassigned", "2026-12-10", "p2", "Portal"),
    ];
    const g = workloadGrid(tasks as any, START, TODAY);
    expect(g.people.map((p) => p.owner)).toEqual(["Maria", "Lee"]); // late work first
    expect(g.people[0]).toMatchObject({ weeks: [2, 1, 0, 0], late: 1, undated: 0, total: 4 });
    expect(g.people[1]).toMatchObject({ weeks: [0, 0, 0, 1], late: 0, undated: 1, later: 1, total: 3 });
    expect(g.noOwnerCount).toBe(3);
    expect(g.noOwner.map((u) => `${u.projectName}:${u.count}`)).toEqual(["Portal:2", "Case system:1"]);
  });

  it("filters to one project", () => {
    const g = workloadGrid([W("Maria", "2026-12-09"), W("Lee", "2026-12-09", "p2")] as any, START, TODAY, "p2");
    expect(g.people.map((p) => p.owner)).toEqual(["Lee"]);
  });

  it("names how full a week is, the busiest week, and initials", () => {
    expect([0, 2, 3, 5].map(load)).toEqual(["none", "light", "busy", "heavy"]);
    expect(busiest({ owner: "M", weeks: [1, 4, 2, 0], late: 0, undated: 0, later: 0, total: 7 }, workloadWeeks(START))).toBe("Week of Dec 13 (4 due)");
    expect(busiest({ owner: "M", weeks: [0, 0, 0, 0], late: 0, undated: 0, later: 0, total: 0 }, workloadWeeks(START))).toBeNull();
    expect(initials("Maria de la Santos")).toBe("MS");
    expect(initials("Cher")).toBe("C");
  });
});

const BUDGET = (o: any = {}) => ({
  budgetAtCompletion: 100000, contingencyReserve: 10000, taskStats: { totalTasks: 10, doneTasks: 3, dueTasks: 4 },
  costEntries: [
    { id: "c1", description: "Vendor invoice", amount: 20000, incurred_date: "2026-11-30", created_at: "" },
    { id: "c2", description: "Training room", amount: 5000, incurred_date: "2026-12-03", created_at: "" },
  ],
  metrics: { pvPercent: 0.4, evPercent: 0.3, ac: 25000, pv: 40000, ev: 30000, cv: null, sv: null, cpi: 1.2, spi: 0.75, eac: null, vac: null, tcpi: null },
  ...o,
});

describe("budget wording", () => {
  it("sums the budget up in plain numbers", () => {
    expect(budgetSummary(BUDGET() as any)).toEqual({ total: 100000, reserve: 10000, spent: 25000, left: 75000, spentPct: 25, reservePct: 10, plannedPct: 40 });
    expect(budgetSummary(BUDGET({ budgetAtCompletion: null }) as any).total).toBeNull();
  });

  it("puts the spending pace into words", () => {
    expect(paceWords(1.2)?.label).toBe("Spending on plan");
    expect(paceWords(0.9)?.label).toBe("Spending a little fast");
    expect(paceWords(0.6)?.kind).toBe("late");
    expect(paceWords(null)).toBeNull();
  });

  it("reads money the way people type it", () => {
    expect(parseMoney("$1,250.50")).toBe(1250.5);
    expect(parseMoney(" 250000 ")).toBe(250000);
    expect(parseMoney("12k")).toBeNull();
    expect(parseMoney("")).toBeNull();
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
  mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system" } });
  mocks.getBudget.mockResolvedValue(BUDGET());
  mocks.setBudget.mockResolvedValue({ ok: true });
  mocks.deleteCostEntry.mockResolvedValue({ ok: true });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(url: string, path: string, element: React.ReactNode) {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[url]}><ToastProvider><Routes><Route path={path} element={element} /></Routes></ToastProvider></MemoryRouter>);
  });
  await flush();
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const input = (label: string) => [...container.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label))!.querySelector("input") as HTMLInputElement;

describe("Workload page", () => {
  it("shows each person's weeks in a real table, and tasks with no owner", async () => {
    const today = todayKeyInZone();
    mocks.getWorkload.mockResolvedValue({ windowStart: addDays(today, -1), milestones: [], tasks: [W("Maria", addDays(today, 1)), W("Maria", addDays(today, -3)), W("Unassigned", addDays(today, 2))] });
    await render("/next/workload", "/next/workload", <Workload />);
    const row = [...container.querySelectorAll("tbody tr")][0];
    expect(row.querySelector("th")?.textContent).toContain("Maria");
    expect(row.textContent).toContain("1task due");
    expect(row.querySelector(".nx-load-late")?.textContent).toBe("1late");
    expect(container.querySelector("caption")?.textContent).toBe("Open tasks due for each person, by week");
    expect(text()).toContain("Tasks with no owner");
    expect(container.querySelector('a[href="/next/projects/p1/tasks"]')).not.toBeNull();
  });

  it("says so when there is nothing to show", async () => {
    mocks.getWorkload.mockResolvedValue({ windowStart: "2026-12-06", milestones: [], tasks: [] });
    await render("/next/workload", "/next/workload", <Workload />);
    expect(text()).toContain("No open work to show");
  });

  it("shows a kind message when it will not load", async () => {
    mocks.getWorkload.mockRejectedValue(new Error("down"));
    await render("/next/workload", "/next/workload", <Workload />);
    expect(button("Try again")).toBeDefined();
  });
});

describe("Budget page", () => {
  const PATH = "/next/projects/:id/budget";
  const URL = "/next/projects/p1/budget";

  it("shows the totals and the spending, newest first", async () => {
    await render(URL, PATH, <Budget />);
    expect(text()).toContain("Total budget$100,000");
    expect(text()).toContain("Includes $10,000 reserve");
    expect(text()).toContain("Spent so far$25,000");
    expect(text()).toContain("25% of budget");
    expect(text()).toContain("Left to commit or spend$75,000");
    expect(text()).toContain("Reserve left$10,000");
    expect(text()).toContain("Untouched");
    expect(text()).toContain("No categories yet");
    expect(text()).toContain("Spending on plan");
    expect([...container.querySelectorAll(".nx-list .nx-row-title")].map((e) => e.textContent)).toEqual(["Training room", "Vendor invoice"]);
    expect(container.querySelector(".nx-budget-bar")?.getAttribute("aria-label")).toBe("25% of the budget spent; 40% of the work was due by now");
  });

  it("asks for a budget first when none is set, and checks the numbers", async () => {
    mocks.getBudget.mockResolvedValue(BUDGET({ budgetAtCompletion: null, contingencyReserve: null }));
    await render(URL, PATH, <Budget />);
    expect(text()).toContain("Set the budget");
    await type(input("Total budget"), "12k");
    await click(button("Save budget"));
    expect(mocks.setBudget).not.toHaveBeenCalled();
    expect(text()).toContain("Enter the total budget as a number");
    await type(input("Total budget"), "$250,000");
    await type(input("Reserve"), "300000");
    await click(button("Save budget"));
    expect(text()).toContain("cannot be bigger");
    await type(input("Reserve"), "25,000");
    await click(button("Save budget"));
    expect(mocks.setBudget).toHaveBeenCalledWith("p1", 250000, 25000, null);
    expect(text()).toContain("Budget saved");
  });

  it("adds spending", async () => {
    mocks.addCostEntry.mockResolvedValue({ costEntry: { id: "c3", description: "Badges", amount: 1250, incurred_date: "2026-12-08", created_at: "" } });
    await render(URL, PATH, <Budget />);
    await type(input("What for"), "Badges");
    await type(input("Amount"), "$1,250");
    await click(button("Add"));
    expect(mocks.addCostEntry).toHaveBeenCalledWith("p1", "Badges", 1250, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), null);
    expect(text()).toContain("Spending added");
  });

  it("removes spending with Undo", async () => {
    mocks.addCostEntry.mockResolvedValue({ costEntry: {} });
    await render(URL, PATH, <Budget />);
    await click(button("Remove Vendor invoice"));
    expect(mocks.deleteCostEntry).toHaveBeenCalledWith("c1");
    await click(button("Undo"));
    expect(mocks.addCostEntry).toHaveBeenCalledWith("p1", "Vendor invoice", 20000, "2026-11-30", null);
  });

  it("is view only while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    await render(URL, PATH, <Budget />);
    expect(button("Change the budget")).toBeUndefined();
    expect(button("Remove Vendor invoice")).toBeUndefined();
    expect(container.querySelector(".nx-addspend")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Round 3: hours against capacity, budget categories and fiscal years.

const H = (owner: string, dueDate: string | null, effortHours: number | null, o: any = {}) => ({
  id: `${owner}-${dueDate}-${effortHours}`, title: `${owner} task`, startDate: null, owner, dueDate, effortHours,
  projectId: "p1", projectName: "Case system", projectHealth: "on_track", ...o,
});

describe("hours against capacity", () => {
  it("counts only weekdays, and a weekend-only task on its due day", () => {
    expect(workdays("2026-12-07", "2026-12-13")).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(workdays("2026-12-12", "2026-12-13")).toEqual(["2026-12-13"]);
  });

  it("spreads each task's hours over the weekdays it is open, from today at the earliest", () => {
    const tasks = [
      // Tue Dec 8 (today) to Fri Dec 11: 4 weekdays, 8h -> 2h a day, all in week 1.
      H("Maria", "2026-12-11", 8, { startDate: "2026-12-01" }),
      // Thu Dec 10 to Tue Dec 15: Thu, Fri, Mon, Tue -> 2h in week 1, 2h in week 2.
      H("Maria", "2026-12-15", 4, { startDate: "2026-12-10" }),
      H("Maria", "2026-12-01", 3), // late
      H("Maria", null, 5), // no date
      H("Maria", "2026-12-09", null), // not estimated
      H("Unassigned", "2026-12-09", 6),
    ];
    const g = hoursGrid(tasks as any, START, TODAY, capacityMap([{ person: " maria ", hoursPerWeek: 9 }]));
    const m = g.people[0];
    expect(m.capacity).toBe(9);
    expect(m.weeks).toEqual([10, 2, 0, 0]);
    expect(m).toMatchObject({ late: 3, undated: 5, unestimated: 1, open: 5 });
    expect(g.noOwnerHours).toBe(6);
  });

  it("puts each week into words first", () => {
    expect(fit(30, 40)).toEqual({ kind: "light", label: "30h of 40h", note: "10h free" });
    expect(fit(32, 40)).toEqual({ kind: "busy", label: "32h of 40h", note: "8h free" });
    expect(fit(36, 40).kind).toBe("busy");
    expect(fit(46, 40)).toEqual({ kind: "over", label: "46h of 40h", note: "Over by 6h" });
    expect(fit(0, 40)).toEqual({ kind: "none", label: "0h of 40h", note: "40h free" });
    expect(fit(7.25, null)).toEqual({ kind: "open", label: "7.3h", note: "planned" });
    expect(fmtHours(7)).toBe("7h");
  });

  it("suggests moving a task out of the first week someone is over, to whoever has room", () => {
    const tasks = [
      H("Maria", "2026-12-09", 6, { id: "big", title: "Review draft requirements" }),
      H("Maria", "2026-12-10", 4, { id: "small", title: "Send notes" }),
      H("Lee", "2026-12-10", 2),
    ];
    const g = hoursGrid(tasks as any, START, TODAY, capacityMap([{ person: "Maria", hoursPerWeek: 8 }, { person: "Lee", hoursPerWeek: 10 }]));
    const fix = suggestFix(g.people, g.weeks)!;
    expect(fix).toMatchObject({ owner: "Maria", over: 2, to: "Lee", toFree: 8, hours: 6 });
    expect(fix.task.id).toBe("big");
    expect(fix.week.label).toBe("Week of Dec 6");
    // Nobody over: nothing to suggest.
    const calm = hoursGrid([H("Lee", "2026-12-10", 2)] as any, START, TODAY, capacityMap([{ person: "Lee", hoursPerWeek: 10 }]));
    expect(suggestFix(calm.people, calm.weeks)).toBeNull();
  });
});

describe("budget categories and fiscal years", () => {
  const LINES = [
    { id: "l1", category: "Vendor", planned: 60000, committed: 30000, sortOrder: 0 },
    { id: "l2", category: "Training", planned: 10000, committed: 0, sortOrder: 1 },
  ];
  const E = (id: string, amount: number, date: string, line: string | null) => ({ id, description: id, amount, incurred_date: date, created_at: "", budget_line_id: line });

  it("adds up planned, committed and spent, counting what is promised or paid once", () => {
    const t = lineTotals(LINES, [E("a", 20000, "2026-11-30", "l1"), E("b", 12000, "2026-12-01", "l2"), E("c", 500, "2026-12-02", null), E("d", 100, "2026-12-02", "gone")] as any);
    expect(t).toEqual({ planned: 70000, committed: 30000, spentInLines: 32000, unsorted: 600, obligated: 30000 + 12000 + 600 });
  });

  it("only draws on the reserve once the rest of the budget is used", () => {
    expect(reserveLeft(100000, 10000, 50000)).toBe(10000);
    expect(reserveLeft(100000, 10000, 94000)).toBe(6000);
    expect(reserveLeft(100000, 10000, 120000)).toBe(0);
  });

  it("names fiscal years by the year they end, or by calendar year", () => {
    expect(fiscalYearOf("2026-12-08", 10)).toEqual({ key: 2027, label: "FY27", range: "Oct 1, 2026 to Sep 30, 2027" });
    expect(fiscalYearOf("2026-09-30", 10).label).toBe("FY26");
    expect(fiscalYearOf("2026-03-01", 7).range).toBe("Jul 1, 2025 to Jun 30, 2026");
    expect(fiscalYearOf("2026-03-01", null)).toEqual({ key: 2026, label: "2026", range: "Jan 1 to Dec 31, 2026" });
    const years = spendByFiscalYear([E("a", 5, "2026-09-30", null), E("b", 7, "2026-10-01", null), E("c", 1, "2027-01-15", null)] as any, 10);
    expect(years.map((y) => `${y.label}:${y.amount}`)).toEqual(["FY26:5", "FY27:8"]);
  });
});

describe("Workload page, hours", () => {
  const today = () => todayKeyInZone();
  function nextWeekday(from: string, n = 0) {
    let k = from;
    let seen = 0;
    for (;;) {
      const d = new Date(`${k}T12:00:00Z`).getUTCDay();
      if (d !== 0 && d !== 6) { if (seen === n) return k; seen++; }
      k = addDays(k, 1);
    }
  }

  it("shows hours of capacity, says who is over in words, and suggests a fix", async () => {
    const t = today();
    const day = nextWeekday(t);
    mocks.getWorkload.mockResolvedValue({
      windowStart: addDays(t, -new Date(`${t}T12:00:00Z`).getUTCDay()), milestones: [],
      capacity: [{ person: "Maria", hoursPerWeek: 4 }, { person: "Lee", hoursPerWeek: 40 }],
      tasks: [H("Maria", day, 6, { id: "t1", title: "Review draft", startDate: day }), H("Lee", day, 2, { startDate: day }), H("Lee", null, null)],
    });
    await render("/next/workload", "/next/workload", <Workload />);
    expect(container.querySelector("caption")?.textContent).toBe("Hours planned for each person, by week, against their hours a week");
    const over = container.querySelector(".nx-fit-over")!;
    expect(over.textContent).toBe("6h of 4hOver by 2h");
    expect(text()).toContain("4h a week");
    expect(text()).toContain("1 task has no hours yet");
    expect(text()).toContain("Maria is over by 2h the week of");
    expect(text()).toContain('Move "Review draft" (6h) to Lee, who has 38h free that week.');
    expect(container.querySelector('a[href="/next/projects/p1/tasks/t1"]')?.textContent).toBe("Open the task to move it");
    await click(button("Not now"));
    expect(text()).not.toContain("Suggested fix");
  });

  it("starts on task counts until anyone records hours, and can switch", async () => {
    mocks.getWorkload.mockResolvedValue({ windowStart: "2026-12-06", milestones: [], tasks: [W("Maria", "2026-12-09")] });
    await render("/next/workload", "/next/workload", <Workload />);
    expect(container.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("Tasks due");
    await click([...container.querySelectorAll('[role="radio"]')].find((b) => b.textContent === "Hours") as HTMLElement);
    expect(text()).toContain("No task has hours yet");
  });

  it("sets someone's hours a week, with Undo", async () => {
    mocks.setCapacity.mockResolvedValue({});
    mocks.getWorkload.mockResolvedValue({ windowStart: "2026-12-06", milestones: [], capacity: [], tasks: [H("Maria", null, 3)] });
    await render("/next/workload", "/next/workload", <Workload />);
    expect(text()).toContain("Hours a week not set");
    await click(button("Set hours a week for Maria"));
    const field = container.querySelector("#nx-cap-maria") as HTMLInputElement;
    await type(field, "200");
    await click(button("Save"));
    expect(text()).toContain("Enter hours from 0 to 168.");
    await type(field, "32");
    await click(button("Save"));
    expect(mocks.setCapacity).toHaveBeenCalledWith("Maria", 32);
    expect(text()).toContain("32h a week");
    await click(button("Undo"));
    expect(mocks.setCapacity).toHaveBeenLastCalledWith("Maria", null);
    expect(text()).toContain("Hours a week not set");
  });

  it("is view only while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    mocks.getWorkload.mockResolvedValue({ windowStart: "2026-12-06", milestones: [], capacity: [], tasks: [H("Maria", null, 3)] });
    await render("/next/workload", "/next/workload", <Workload />);
    expect(button("Set hours a week for Maria")).toBeUndefined();
  });
});

describe("Budget page, categories", () => {
  const PATH = "/next/projects/:id/budget";
  const URL = "/next/projects/p1/budget";
  const WITH_LINES = () => BUDGET({
    fiscalYearStartMonth: 10,
    budgetLines: [
      { id: "l1", category: "Vendor", planned: 60000, committed: 30000, spent: 20000, sortOrder: 0 },
      { id: "l2", category: "Training", planned: 10000, committed: 0, spent: 0, sortOrder: 1 },
    ],
    costEntries: [
      { id: "c1", description: "Vendor invoice", amount: 20000, incurred_date: "2026-11-30", created_at: "", budget_line_id: "l1" },
      { id: "c2", description: "Training room", amount: 5000, incurred_date: "2026-12-03", created_at: "", budget_line_id: null },
    ],
  });

  it("shows planned, committed and spent per category, with totals and fiscal years", async () => {
    mocks.getBudget.mockResolvedValue(WITH_LINES());
    await render(URL, PATH, <Budget />);
    expect(text()).toContain("Committed$30,000");
    expect(text()).toContain("30% of budget");
    // 100,000 - (30,000 committed on Vendor + 0 + 5,000 unsorted)
    expect(text()).toContain("Left to commit or spend$65,000");
    const rows = [...container.querySelectorAll(".nx-cat-table tbody tr")].map((r) => r.textContent);
    expect(rows[0]).toContain("Vendor");
    expect(rows[0]).toContain("$60,000$30,000$20,000");
    expect(rows[2]).toContain("Not in a category");
    expect(container.querySelector(".nx-cat-table tfoot")?.textContent).toContain("Total$70,000$30,000$25,000");
    expect(text()).toContain("$20,000 of the budget is not in a category yet, not counting the reserve");
    expect(container.querySelector(".nx-cat-bar")?.getAttribute("aria-label")).toBe("50% committed, 33% spent");
    expect(text()).toContain("Your fiscal year starts in October.");
    expect(text()).toContain("FY27");
    expect(text()).toContain("Training room");
    expect(text()).toContain("Dec 3, 2026 · Not in a category");
  });

  it("adds a category and checks the numbers", async () => {
    mocks.addBudgetLine.mockResolvedValue({ budgetLine: { id: "l3", category: "Licenses", planned: 8000, committed: 0, sortOrder: 2 } });
    await render(URL, PATH, <Budget />);
    await click(button("Add category"));
    expect(text()).toContain("Name the category, like Training.");
    await type(container.querySelector("#nx-line-new-cat") as HTMLInputElement, "Licenses");
    await type(container.querySelector("#nx-line-new-plan") as HTMLInputElement, "lots");
    await click(button("Add category"));
    expect(text()).toContain("Enter the planned amount as a number");
    await type(container.querySelector("#nx-line-new-plan") as HTMLInputElement, "$8,000");
    await click(button("Add category"));
    expect(mocks.addBudgetLine).toHaveBeenCalledWith("p1", "Licenses", 8000, 0);
    expect(container.querySelector(".nx-cat-table")?.textContent).toContain("Licenses");
    expect(text()).toContain("Category added");
  });

  it("edits a category in place, with Undo", async () => {
    mocks.getBudget.mockResolvedValue(WITH_LINES());
    mocks.updateBudgetLine.mockResolvedValue({});
    await render(URL, PATH, <Budget />);
    await click(button("Edit: Training"));
    await type(container.querySelector("#nx-line-l2-com") as HTMLInputElement, "4000");
    await click(button("Save"));
    expect(mocks.updateBudgetLine).toHaveBeenCalledWith("l2", { category: "Training", planned: 10000, committed: 4000 });
    expect(text()).toContain("Committed$34,000");
    await click(button("Undo"));
    expect(mocks.updateBudgetLine).toHaveBeenLastCalledWith("l2", { category: "Training", planned: 10000, committed: 0 });
    expect(text()).toContain("Committed$30,000");
  });

  it("removes a category with Undo, which restores it", async () => {
    mocks.getBudget.mockResolvedValue(WITH_LINES());
    mocks.deleteBudgetLine.mockResolvedValue({ ok: true });
    mocks.restoreBudgetLine.mockResolvedValue({ ok: true });
    await render(URL, PATH, <Budget />);
    await click(button("Remove: Training"));
    expect(mocks.deleteBudgetLine).toHaveBeenCalledWith("l2");
    expect(container.querySelector(".nx-cat-table")?.textContent).not.toContain("Training$");
    await click(button("Undo"));
    expect(mocks.restoreBudgetLine).toHaveBeenCalledWith("l2");
  });

  it("files new spending under a category, and saves the fiscal year with the budget", async () => {
    mocks.getBudget.mockResolvedValue(WITH_LINES());
    mocks.addCostEntry.mockResolvedValue({ costEntry: { id: "c3", description: "Seats", amount: 900, incurred_date: "2026-12-08", created_at: "" } });
    await render(URL, PATH, <Budget />);
    await type(input("What for"), "Seats");
    await type(input("Amount"), "900");
    const select = [...container.querySelectorAll(".nx-addspend select")][0] as HTMLSelectElement;
    await act(async () => { select.value = "l2"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await click(button("Add"));
    expect(mocks.addCostEntry).toHaveBeenCalledWith("p1", "Seats", 900, expect.any(String), "l2");
    expect(text()).toContain("$900 for Seats in Training");

    await click(button("Change the budget"));
    const fy = [...container.querySelectorAll(".nx-budget-form select")][0] as HTMLSelectElement;
    expect(fy.value).toBe("10");
    await act(async () => { fy.value = "7"; fy.dispatchEvent(new Event("change", { bubbles: true })); });
    await click(button("Save budget"));
    expect(mocks.setBudget).toHaveBeenCalledWith("p1", 100000, 10000, 7);
  });

  it("is view only while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    mocks.getBudget.mockResolvedValue(WITH_LINES());
    await render(URL, PATH, <Budget />);
    expect(button("Edit: Vendor")).toBeUndefined();
    expect(container.querySelector(".nx-lineform")).toBeNull();
    expect(text()).toContain("Vendor");
  });
});

describe("Workload page on phones (R10)", () => {
  // Dated from the real today: the page uses the real clock.
  const today = todayKeyInZone();
  const start = addDays(today, -new Date(`${today}T12:00:00Z`).getUTCDay()); // this week's Sunday
  const sat = addDays(start, 6); // a Saturday-only task counts on its due day, never before today
  const labels = workloadWeeks(start).map((w) => w.label);
  const data = () => ({
    windowStart: start, milestones: [],
    capacity: [{ person: "Maria", hoursPerWeek: 4 }, { person: "Lee", hoursPerWeek: 40 }],
    tasks: [
      H("Maria", addDays(start, 11), 6, { startDate: addDays(start, 8) }), // Mon to Thu of week 2: over
      H("Lee", sat, 3, { startDate: sat }),
      H("Lee", "2020-01-01", 2), // late
      H("Sam", sat, 1, { startDate: sat }), // no capacity set
    ],
  });
  const phone = () => container.querySelector(".nx-wl-phone") as HTMLElement;
  const cards = () => [...phone().querySelectorAll(".nx-wl-card")].map((c) => c.textContent);
  const phoneButton = (label: string) => [...phone().querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label || b.textContent === label) as HTMLButtonElement;

  it("shows one week at a time, in words, and steps through the weeks", async () => {
    mocks.getWorkload.mockResolvedValue(data());
    await render("/next/workload", "/next/workload", <Workload />);
    expect(phone().querySelector("h2")?.textContent).toBe(labels[0]);
    expect(phoneButton("Previous week").disabled).toBe(true);
    expect(cards().find((c) => c?.includes("Lee"))).toContain("3h of 40h37h free");
    expect(cards().find((c) => c?.includes("Lee"))).toContain("Also 2h late");
    expect(cards().find((c) => c?.includes("Sam"))).toContain("Hours a week not set");
    await click(phoneButton("Next week"));
    expect(phone().querySelector("h2")?.textContent).toBe(labels[1]);
    const maria = phone().querySelector(".nx-wl-card-over")!;
    expect(maria.textContent).toContain("6h of 4h");
    expect(maria.textContent).toContain("Over by 2h");
    expect(maria.querySelector(".nx-wl-meter-over")?.getAttribute("style")).toContain("width: 100%");
    await click(phoneButton("Next week"));
    await click(phoneButton("Next week"));
    expect(phoneButton("Next week").disabled).toBe(true);
  });

  it("sets hours a week from a card, with its own field", async () => {
    mocks.setCapacity.mockResolvedValue({});
    mocks.getWorkload.mockResolvedValue(data());
    await render("/next/workload", "/next/workload", <Workload />);
    await click(phoneButton("Set hours a week for Sam"));
    const field = phone().querySelector("#nx-cap-sam-phone") as HTMLInputElement;
    expect(phone().querySelector('label[for="nx-cap-sam-phone"]')?.textContent).toBe("Hours a week for Sam");
    await type(field, "20");
    await click(phoneButton("Save"));
    expect(mocks.setCapacity).toHaveBeenCalledWith("Sam", 20);
    expect(cards().find((c) => c?.includes("Sam"))).toContain("1h of 20h");
  });

  it("counts tasks due by week when that view is chosen", async () => {
    mocks.getWorkload.mockResolvedValue({ windowStart: start, milestones: [], tasks: [W("Maria", sat), W("Maria", sat), W("Maria", "2020-01-01")] });
    await render("/next/workload", "/next/workload", <Workload />);
    expect(cards()[0]).toContain("2 tasks due");
    expect(cards()[0]).toContain("1 late");
  });

  it("has no hours controls while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    mocks.getWorkload.mockResolvedValue(data());
    await render("/next/workload", "/next/workload", <Workload />);
    expect(phoneButton("Set hours a week for Sam")).toBeUndefined();
    expect(phoneButton("Next week")).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Time off and holidays

describe("time off in the hours", () => {
  const OFF = [
    { id: "o1", person: " maria ", startDate: "2026-12-11", endDate: "2026-12-14", note: null }, // Fri, Sat, Sun, Mon: 2 weekdays
    { id: "o2", person: null, startDate: "2026-12-25", endDate: "2026-12-25", note: "Holiday" }, // a Friday
    { id: "o3", person: "Lee", startDate: "2026-12-09", endDate: "2026-12-09", note: null },
  ];

  it("finds each person's weekdays off, holidays included", () => {
    expect([...daysOffFor("Maria", OFF)].sort()).toEqual(["2026-12-11", "2026-12-14", "2026-12-25"]);
    expect([...daysOffFor("Dana", OFF)]).toEqual(["2026-12-25"]);
    const weeks = workloadWeeks(START);
    expect(weeks.map((w) => holidaysIn(w, OFF))).toEqual([[], [], ["2026-12-25"], []]);
  });

  it("takes a fifth of the week off per weekday away, and plans no work on those days", () => {
    // Wed Dec 9 to Fri Dec 11; Maria is off Friday, so 6h land on Wed and Thu only.
    const tasks = [H("Maria", "2026-12-11", 6, { startDate: "2026-12-09" }), H("Dana", "2026-12-21", 1)];
    const g = hoursGrid(tasks as any, START, TODAY, capacityMap([{ person: "Maria", hoursPerWeek: 40 }]), undefined, OFF);
    const maria = g.people.find((p) => p.owner === "Maria")!;
    expect(maria.daysOff).toEqual([1, 1, 1, 0]);
    expect(maria.weekCapacity).toEqual([32, 32, 32, 40]);
    expect(maria.weeks).toEqual([6, 0, 0, 0]);
    // All the days a task is open are off: it still counts on its due day.
    const g2 = hoursGrid([H("Lee", "2026-12-09", 3, { startDate: "2026-12-09" })] as any, START, TODAY, capacityMap([]), undefined, OFF);
    expect(g2.people[0].weeks).toEqual([3, 0, 0, 0]);
  });

  it("suggests fixes against the week's reduced hours", () => {
    const tasks = [
      H("Maria", "2026-12-10", 30, { id: "m", title: "Big", startDate: "2026-12-09" }),
      H("Maria", "2026-12-10", 4, { id: "s", title: "Small", startDate: "2026-12-09" }),
      H("Lee", "2026-12-10", 1, { startDate: "2026-12-10" }),
    ];
    const caps = capacityMap([{ person: "Maria", hoursPerWeek: 40 }, { person: "Lee", hoursPerWeek: 40 }]);
    expect(suggestFix(hoursGrid(tasks as any, START, TODAY, caps).people, workloadWeeks(START))).toBeNull(); // 34 of 40: fine
    // Maria is off Friday (34 of 32); Lee is off Wednesday (1 of 32, so 31 free).
    const g = hoursGrid(tasks as any, START, TODAY, caps, undefined, OFF);
    const fix = suggestFix(g.people, g.weeks)!;
    expect(fix).toMatchObject({ owner: "Maria", over: 2, to: "Lee", toFree: 31, hours: 30 });
  });
});

describe("Workload page, time off", () => {
  const today = todayKeyInZone();
  const sunday = addDays(today, -new Date(`${today}T12:00:00Z`).getUTCDay());
  const fri = addDays(sunday, 12); // Friday of week 2
  const labels = workloadWeeks(sunday).map((w) => w.label);
  const data = (timeOff: any[] = []) => ({
    windowStart: sunday, milestones: [], timeOff,
    capacity: [{ person: "Maria", hoursPerWeek: 40 }],
    tasks: [H("Maria", addDays(sunday, 13), 4, { startDate: addDays(sunday, 13) }), H("Lee", null, 2)],
  });
  const card = () => container.querySelector(".nx-timeoff") as HTMLElement;

  it("marks holidays on the week and takes days off out of that week's hours", async () => {
    mocks.getWorkload.mockResolvedValue(data([
      { id: "o1", person: null, startDate: fri, endDate: fri, note: "Holiday" },
      { id: "o2", person: "Maria", startDate: addDays(sunday, 9), endDate: addDays(sunday, 9), note: "Dentist" },
    ]));
    await render("/next/workload", "/next/workload", <Workload />);
    const heads = [...container.querySelectorAll(".nx-wl-desk thead th")].map((th) => th.textContent);
    expect(heads[2]).toBe(`${labels[1]}Holiday: ${fmtDayNoYear(fri)}`);
    const maria = [...container.querySelectorAll(".nx-wl-desk tbody tr")].find((r) => r.textContent?.includes("Maria"))!;
    // Week 2: 40h less a day off and the holiday is 24h; the 4h task is due that Saturday.
    expect(maria.querySelectorAll("td")[1].textContent).toBe("4h of 24h20h free2 days off");
    expect(card().textContent).toContain("Everyone (holiday)");
    expect(card().textContent).toContain("Dentist");
  });

  it("adds time off for one person, with Undo, and checks the dates", async () => {
    mocks.getWorkload.mockResolvedValue(data());
    mocks.addTimeOff.mockResolvedValue({ timeOff: { id: "n1", person: "Maria", startDate: fri, endDate: fri, note: null } });
    mocks.deleteTimeOff.mockResolvedValue({ ok: true });
    await render("/next/workload", "/next/workload", <Workload />);
    expect(card().textContent).toContain("No time off in these weeks");
    await click(button("Add time off"));
    expect(text()).toContain("Choose the first day off.");
    await type(input("First day off"), fri);
    await type(input("Last day off"), addDays(fri, -2));
    await click(button("Add time off"));
    expect(text()).toContain("The last day off cannot be before the first.");
    await type(input("Last day off"), "");
    await click(button("Add time off"));
    expect(mocks.addTimeOff).toHaveBeenCalledWith("Lee", fri, fri, undefined); // people listed by name: Lee first
    expect(text()).toContain("Time off added for Lee");
    expect(card().textContent).toContain(fmtDayNoYear(fri));
    await click(button("Undo"));
    expect(mocks.deleteTimeOff).toHaveBeenCalledWith("n1");
    expect(card().textContent).toContain("No time off in these weeks");
  });

  it("removes time off, and Undo puts it back", async () => {
    const entry = { id: "o1", person: null, startDate: fri, endDate: fri, note: "Holiday" };
    mocks.getWorkload.mockResolvedValue(data([entry]));
    mocks.deleteTimeOff.mockResolvedValue({ ok: true });
    mocks.addTimeOff.mockResolvedValue({ timeOff: { ...entry, id: "o9" } });
    await render("/next/workload", "/next/workload", <Workload />);
    await click(button(`Remove time off: Everyone, ${fmtDayNoYear(fri)}`));
    expect(mocks.deleteTimeOff).toHaveBeenCalledWith("o1");
    const listed = () => card().querySelector(".nx-list")?.textContent ?? "";
    expect(listed()).toBe("");
    await click(button("Undo"));
    expect(mocks.addTimeOff).toHaveBeenCalledWith(null, fri, fri, "Holiday");
    expect(listed()).toContain("Everyone (holiday)");
  });

  it("shows time off but cannot change it while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    mocks.getWorkload.mockResolvedValue(data([{ id: "o1", person: null, startDate: fri, endDate: fri, note: null }]));
    await render("/next/workload", "/next/workload", <Workload />);
    expect(card().textContent).toContain("Everyone (holiday)");
    expect(card().querySelector("form")).toBeNull();
    expect(card().querySelector("button")).toBeNull();
  });
});

function fmtDayNoYear(key: string) {
  const [, m, d] = key.split("-").map(Number);
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${d}`;
}
