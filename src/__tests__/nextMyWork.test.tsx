// @vitest-environment jsdom
//
// The new app (src/next): My work (mockups OptionB_Today, U7_Mobile), with
// the server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let currentUser: any;
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { getMyToday: vi.fn(), updateTask: vi.fn(), listTimeOff: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import MyWork from "../next/pages/MyWork";
import { ToastProvider } from "../next/Toast";
import { busiestNote, hoursByDay, isMyTask, myDaysOff, myWork, offNote, unestimated, weekStrip, workWeek } from "../next/mywork";
import { MAIN_NAV } from "../next/nav";
import { todayKeyInZone } from "../lib/format";
import { addDays } from "../next/schedule";

const ME = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee" };
const task = (o: any) => ({ status: "not_started", owner_name: "Jordan Lee", owner_user_id: null, start_date: null, due_date: null, project_id: "p1", project_name: "Case system", project_stage: "plan", ...o });

describe("my work helpers", () => {
  const TODAY = "2026-12-08"; // a Tuesday
  const TASKS = [
    task({ id: "late", title: "Send site access list", due_date: "2026-12-06" }),
    task({ id: "today", title: "Review intake form", due_date: TODAY }),
    task({ id: "starts", title: "Start data inventory", start_date: TODAY }),
    task({ id: "thu", title: "Prepare demo", due_date: "2026-12-10" }),
    task({ id: "thu2", title: "Book the room", due_date: "2026-12-10" }),
    task({ id: "blocked", title: "Waiting on IT", due_date: "2026-12-09", status: "blocked" }),
    task({ id: "far", title: "Plan the retro", due_date: "2027-01-20" }),
    task({ id: "done", title: "Finished", due_date: TODAY, status: "done" }),
    task({ id: "maria", title: "Maria's task", owner_name: "Maria", due_date: TODAY }),
    task({ id: "nobody", title: "No owner", owner_name: "", due_date: TODAY }),
  ];

  it("counts only tasks you own, and keeps unowned work out but counted", () => {
    const g = myWork(TASKS as any, ME, "legacy", TODAY);
    expect(g.late.map((t) => t.id)).toEqual(["late"]);
    expect(g.today.map((t) => t.id)).toEqual(["today", "starts"]);
    expect(g.week.map((t) => t.id)).toEqual(["thu2", "thu"]); // same day: by title
    expect(g.waiting.map((t) => t.id)).toEqual(["blocked"]);
    expect(g.later.map((t) => t.id)).toEqual(["far"]);
    expect(g.unowned).toBe(1);
  });

  it("matches by member under member_first, and by name otherwise", () => {
    expect(isMyTask({ owner_name: "jordan", owner_user_id: null }, ME, "legacy")).toBe(true);
    expect(isMyTask({ owner_name: "", owner_user_id: null }, ME, "legacy")).toBe(false);
    expect(isMyTask({ owner_name: "Jordan Lee", owner_user_id: null }, ME, "member_first")).toBe(false);
    expect(isMyTask({ owner_name: "J. Lee", owner_user_id: "u1" }, ME, "member_first")).toBe(true);
  });

  it("lays out Monday to Friday and names the busiest day ahead", () => {
    expect(workWeek(TODAY)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(workWeek("2026-12-12")[0]).toBe("2026-12-14"); // Saturday looks ahead
    expect(workWeek("2026-12-13")[0]).toBe("2026-12-14"); // and so does Sunday
    const days = weekStrip(TASKS.filter((t) => t.owner_name === "Jordan Lee") as any, TODAY);
    expect(days.map((d) => d.count)).toEqual([0, 1, 1, 2, 0]);
    expect(days[1].isToday).toBe(true);
    expect(days[0].isPast).toBe(true);
    expect(busiestNote(days)).toBe("Thursday is your heaviest day this week: 2 tasks due.");
    expect(busiestNote(days.map((d) => ({ ...d, count: 0 })))).toBeNull();
  });

  it("spreads hours over each task's weekdays, and puts late hours on today", () => {
    const mine = [
      task({ id: "a", due_date: "2026-12-10", effort_hours: 6 }), // Tue..Thu: 2h a day
      task({ id: "b", due_date: "2026-12-04", effort_hours: 3 }), // late: all on today
      task({ id: "c", start_date: "2026-12-11", due_date: "2026-12-15", effort_hours: 9 }), // Fri, Mon, Tue: 3h Friday
      task({ id: "d", due_date: "2026-12-09", effort_hours: null }),
      task({ id: "e", due_date: null, effort_hours: 4 }),
    ];
    const h = hoursByDay(mine as any, TODAY);
    expect(Object.fromEntries(h)).toEqual({ "2026-12-08": 5, "2026-12-09": 2, "2026-12-10": 2, "2026-12-11": 3, "2026-12-14": 3, "2026-12-15": 3 });
    const days = weekStrip(mine as any, TODAY);
    expect(days.map((d) => d.hours)).toEqual([0, 5, 2, 2, 3]);
    expect(busiestNote(days)).toBe("Today is your heaviest day this week: about 5h of work.");
    expect(unestimated(mine as any)).toBe(1);
    // On a weekend, late hours land on Monday of the week ahead.
    expect(Object.fromEntries(hoursByDay([task({ due_date: "2026-12-04", effort_hours: 2 })] as any, "2026-12-12"))).toEqual({ "2026-12-14": 2 });
  });

  it("finds your days off: holidays and entries under any of your names", () => {
    const off = myDaysOff([
      { id: "1", person: null, startDate: "2026-12-10", endDate: "2026-12-10", note: "Holiday" },
      { id: "2", person: " jordan ", startDate: "2026-12-11", endDate: "2026-12-14", note: null }, // Fri..Mon, weekend skipped
      { id: "3", person: "Maria", startDate: "2026-12-09", endDate: "2026-12-09", note: null },
    ], ME);
    expect([...off].sort()).toEqual(["2026-12-10", "2026-12-11", "2026-12-14"]);
    expect(myDaysOff([{ id: "4", person: "jordan@example.com", startDate: "2026-12-09", endDate: "2026-12-09", note: null }], ME).has("2026-12-09")).toBe(true);
    expect(myDaysOff(null, ME).size).toBe(0);
  });

  it("leaves your days off out of the hours, and moves late hours to your next working day", () => {
    const off = new Set(["2026-12-08", "2026-12-10"]); // today (Tue) and Thu off
    const mine = [
      task({ id: "a", due_date: "2026-12-11", effort_hours: 6 }), // Tue..Fri; working Wed, Fri: 3h each
      task({ id: "b", due_date: "2026-12-01", effort_hours: 2 }), // late: today is off, so Wed
      task({ id: "c", due_date: "2026-12-10", start_date: "2026-12-10", effort_hours: 4 }), // only day is off: stays on Thu
    ];
    expect(Object.fromEntries(hoursByDay(mine as any, TODAY, off))).toEqual({ "2026-12-09": 5, "2026-12-11": 3, "2026-12-10": 4 });
    const days = weekStrip(mine as any, TODAY, off);
    expect(days.map((d) => d.off)).toEqual([false, true, false, true, false]);
    expect(offNote(days)).toBe("You are off on Tuesday and Thursday. Your hours are spread over your other days.");
    expect(offNote(weekStrip(mine as any, TODAY))).toBeNull();
  });

  it("is a ready page in the main nav", () => {
    expect(MAIN_NAV.find((n) => n.label === "My work")!.ready).toBe(true);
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
  currentUser = { ...ME, plan: "active", emailVerified: true };
  // The page uses the real clock: date the tasks from it.
  const today = todayKeyInZone();
  mocks.getMyToday.mockResolvedValue({
    truncated: false,
    owner_resolution: "legacy",
    recentlyDone: [{ id: "x", updated_at: new Date().toISOString() }],
    tasks: [
      task({ id: "late", title: "Send site access list", due_date: addDays(today, -2) }),
      task({ id: "today", title: "Review intake form", due_date: today }),
      task({ id: "far", title: "Plan the retro", due_date: addDays(today, 40) }),
      task({ id: "maria", title: "Maria's task", owner_name: "Maria", due_date: today }),
      task({ id: "nobody", title: "Nobody's task", owner_name: null, due_date: today }),
    ],
  });
  mocks.updateTask.mockResolvedValue({});
  mocks.listTimeOff.mockResolvedValue({ timeOff: [] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render() {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/my-work"]}><ToastProvider><Routes><Route path="/my-work" element={<MyWork />} /></Routes></ToastProvider></MemoryRouter>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const text = () => container.textContent ?? "";
const button = (match: string) => [...container.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").includes(match)) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); }

describe("My work page", () => {
  it("shows your late and today's work, and leaves other people's out", async () => {
    await render();
    expect(text()).toContain("Send site access list");
    expect(text()).toContain("2 days late");
    expect(text()).toContain("Review intake form");
    expect(text()).not.toContain("Maria's task");
    expect(text()).not.toContain("Nobody's task");
    expect(text()).toContain("2 tasks of yours need you today.");
    expect(text()).toContain("1 closed across your projects today.");
    expect(text()).toContain("1 open task in your projects has no owner");
    expect(container.querySelector('a[href="/projects/p1/tasks/late"]')).not.toBeNull();
  });

  it("offers a starting task and lists unassigned work separately", async () => {
    await render();
    expect(container.querySelector("#nx-mw-start")?.parentElement?.textContent).toContain("Send site access list");
    await click(button("Unassigned (1)"));
    expect(container.querySelector("table")?.textContent).toContain("Nobody's task");
    expect(container.querySelector("table")?.textContent).not.toContain("Maria's task");
    await click(button("Waiting on (0)"));
    expect(text()).toContain("None of your tasks are blocked.");
  });

  it("keeps later work folded until you ask", async () => {
    await render();
    expect(text()).not.toContain("Plan the retro");
    const show = button("Show");
    expect(show.getAttribute("aria-expanded")).toBe("false");
    await click(show);
    expect(text()).toContain("Plan the retro");
  });

  it("marks a task done, with Undo", async () => {
    await render();
    await click(button("Mark done: Send site access list"));
    expect(mocks.updateTask).toHaveBeenCalledWith("late", { status: "done" });
    expect(text()).not.toContain("2 days late");
    expect(text()).toContain("2 closed across your projects today.");
    await click(button("Undo"));
    expect(mocks.updateTask).toHaveBeenLastCalledWith("late", { status: "not_started" });
    expect(text()).toContain("2 days late");
  });

  it("puts the task back when the save fails", async () => {
    mocks.updateTask.mockRejectedValue(new Error("down"));
    await render();
    await click(button("Mark done: Review intake form"));
    expect(text()).toContain("Review intake form");
    expect(text()).toContain("That change did not save");
  });

  it("shows hours of work in the week when tasks have them", async () => {
    const today = todayKeyInZone();
    mocks.getMyToday.mockResolvedValue({ truncated: false, recentlyDone: [], tasks: [
      task({ id: "s", title: "Sized", due_date: today, effort_hours: 4 }),
      task({ id: "u", title: "Unsized", due_date: today }),
    ] });
    await render();
    const week = container.querySelector("#nx-mw-week")!.parentElement!;
    expect(week.querySelector('[aria-label="about 4h of work"]')).not.toBeNull();
    expect(week.textContent).toContain("1 of your 2 tasks has no hours yet");
  });

  it("marks your days off in the week and spreads hours around them", async () => {
    const today = todayKeyInZone();
    const week = workWeek(today);
    const offDay = week.find((d) => d > today) ?? null;
    if (!offDay) return; // Friday or a weekend: no day ahead in this week to take off
    mocks.listTimeOff.mockResolvedValue({ timeOff: [{ id: "o1", person: "Jordan Lee", startDate: offDay, endDate: offDay, note: null }] });
    await render();
    expect(mocks.listTimeOff).toHaveBeenCalledWith(week[0]);
    const week$ = container.querySelector("#nx-mw-week")!.parentElement!;
    expect(week$.querySelectorAll(".nx-mw-day-off")).toHaveLength(1);
    expect(week$.textContent).toContain("Off");
    expect(week$.textContent).toContain("You are off on");
  });

  it("still works when days off cannot load", async () => {
    mocks.listTimeOff.mockRejectedValue(new Error("not there yet"));
    await render();
    expect(text()).toContain("Send site access list");
    expect(container.querySelector(".nx-mw-day-off")).toBeNull();
  });

  it("leaves hours out when nobody estimated anything", async () => {
    await render();
    const week = container.querySelector("#nx-mw-week")!.parentElement!;
    expect(week.querySelector(".nx-mw-day-hours")).toBeNull();
    expect(week.textContent).toContain("None of your tasks has hours yet");
  });

  it("says so when nothing is yours", async () => {
    mocks.getMyToday.mockResolvedValue({ truncated: false, recentlyDone: [], tasks: [] });
    await render();
    expect(text()).toContain("Nothing is assigned to you right now");
  });

  it("is view only while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    await render();
    expect(text()).toContain("Send site access list");
    expect(button("Mark done")).toBeUndefined();
  });

  it("shows a kind message when it will not load", async () => {
    mocks.getMyToday.mockRejectedValue(new Error("down"));
    await render();
    expect(button("Try again")).toBeDefined();
  });
});
