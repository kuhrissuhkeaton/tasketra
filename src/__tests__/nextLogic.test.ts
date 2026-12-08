// The new app (src/next): plain-words trial and today logic, and the nav map.
import { describe, it, expect } from "vitest";
import { firstChargeAmount, greeting, trialDayOf, trialDaysLeft, trialDetail, trialHeadline, trialPercentUsed } from "../next/trial";
import { comingUpCount, dueState, firstName, localISODate, todayList, type MyTask } from "../next/today";
import { activeNav, MAIN_NAV, MORE_NAV, navHref } from "../next/nav";

const NOW = new Date("2026-12-12T15:00:00Z").getTime();

describe("trial wording", () => {
  it("counts whole days left, rounding up, never below zero", () => {
    expect(trialDaysLeft("2026-12-21T15:00:00Z", NOW)).toBe(9);
    expect(trialDaysLeft("2026-12-21T16:00:00Z", NOW)).toBe(10);
    expect(trialDaysLeft("2026-12-01T00:00:00Z", NOW)).toBe(0);
    expect(trialDaysLeft(null, NOW)).toBeNull();
    expect(trialDaysLeft("not a date", NOW)).toBeNull();
  });

  it("says the headline in plain words, singular and plural", () => {
    expect(trialHeadline(9)).toBe("9 days left in your free trial.");
    expect(trialHeadline(1)).toBe("1 day left in your free trial.");
    expect(trialHeadline(0)).toBe("Your free trial ends today.");
  });

  it("names the day of the trial and how much is used", () => {
    expect(trialDayOf(9)).toBe("Day 6 of 14");
    expect(trialDayOf(14)).toBe("Day 1 of 14");
    expect(trialDayOf(0)).toBe("Day 14 of 14");
    expect(trialPercentUsed(7)).toBe(50);
    expect(trialPercentUsed(20)).toBe(0);
  });

  it("uses the chosen interval's price for the first charge", () => {
    expect(firstChargeAmount("month")).toBe("$29");
    expect(firstChargeAmount(null)).toBe("$29");
    expect(firstChargeAmount("year")).toBe("$290");
  });

  it("promises no charge once cancelled", () => {
    const base = { trialEnd: "2026-12-21T15:00:00Z", interval: "month" as const };
    expect(trialDetail({ ...base, cancelAtPeriodEnd: false })).toBe("Your first charge of $29 is on Dec 21. Cancel before then and you pay nothing.");
    expect(trialDetail({ ...base, cancelAtPeriodEnd: true })).toMatch(/will not be charged/);
  });

  it("greets by time of day", () => {
    expect(greeting(new Date(2026, 11, 7, 9))).toBe("Good morning");
    expect(greeting(new Date(2026, 11, 7, 14))).toBe("Good afternoon");
    expect(greeting(new Date(2026, 11, 7, 20))).toBe("Good evening");
  });
});

const task = (over: Partial<MyTask>): MyTask => ({
  id: over.id ?? "t", title: over.title ?? "Task", status: "not_started", owner_name: null,
  due_date: null, start_date: null, project_id: "p1", project_name: "Pilot", project_stage: "plan", ...over,
});

describe("today list", () => {
  const today = "2026-12-07";

  it("labels late, today and upcoming in words", () => {
    expect(dueState("2026-12-05", today)).toEqual({ kind: "late", label: "2 days late" });
    expect(dueState("2026-12-06", today)).toEqual({ kind: "late", label: "1 day late" });
    expect(dueState("2026-12-07", today)).toEqual({ kind: "today", label: "Today" });
    expect(dueState("2026-12-08", today)).toEqual({ kind: "soon", label: "Tomorrow" });
    expect(dueState("2026-12-10", today)).toEqual({ kind: "soon", label: "In 3 days" });
    expect(dueState(null, today)).toBeNull();
  });

  it("keeps open late and due-today tasks, oldest first, and drops done ones", () => {
    const list = todayList([
      task({ id: "a", due_date: "2026-12-07", title: "Today task" }),
      task({ id: "b", due_date: "2026-12-05", title: "Late task" }),
      task({ id: "c", due_date: "2026-12-09" }),
      task({ id: "d", due_date: null }),
      task({ id: "e", due_date: "2026-12-01", status: "done" }),
    ], today);
    expect(list.map((t) => t.id)).toEqual(["b", "a"]);
  });

  it("counts what is coming in the next week", () => {
    expect(comingUpCount([
      task({ due_date: "2026-12-08" }),
      task({ due_date: "2026-12-14" }),
      task({ due_date: "2026-12-15" }),
      task({ due_date: "2026-12-09", status: "done" }),
    ], today)).toBe(2);
  });

  it("uses only a real first name, never an email", () => {
    expect(firstName("Jordan Lee")).toBe("Jordan");
    expect(firstName("  ")).toBeNull();
    expect(firstName(null)).toBeNull();
  });

  it("formats the local date", () => {
    expect(localISODate(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});

describe("navigation map", () => {
  it("matches the mockups: six main places, then More", () => {
    expect(MAIN_NAV.map((n) => n.label)).toEqual(["Home", "My work", "Projects", "Timeline", "Reports", "People"]);
    expect(MORE_NAV.map((n) => n.label)).toEqual(["Programs", "Meetings", "Workload", "Budget", "Risks and decisions", "Inbox", "Help", "Settings"]);
  });

  it("finds the section for a path, including deeper pages", () => {
    expect(activeNav("/next")?.label).toBe("Home");
    expect(activeNav("/next/")?.label).toBe("Home");
    expect(activeNav("/next/projects/abc")?.label).toBe("Projects");
    expect(activeNav("/next/nowhere")).toBeUndefined();
    expect(navHref(MAIN_NAV[0])).toBe("/next");
    expect(navHref(MORE_NAV[0])).toBe("/next/programs");
  });
});
