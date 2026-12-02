// R4 start-date contract (Step 1 plan §3.4): payload parity, Today
// bucketing precedence, and the display forms' boundary rules. The
// display forms themselves are pinned in formatContract.test.ts; this
// file pins where tasks LAND.
import { describe, it, expect } from "vitest";
import { bucketTasks, type TodayTask } from "../lib/today";

const TODAY = "2026-10-14";

function t(id: string, patch: Partial<TodayTask> = {}): TodayTask {
  return {
    id, title: id, status: "not_started", owner_name: null,
    due_date: null, start_date: null,
    project_id: "p1", project_name: "P", project_stage: "plan",
    ...patch,
  };
}

describe("payload parity (S1)", () => {
  it("my-today selects and returns start_date wherever it returns due_date", async () => {
    // @ts-ignore node builtin: the app tsconfig has no node types, vitest runs in node
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../../netlify/functions/my-today.mts", import.meta.url), "utf8");
    expect(src).toContain("t.start_date");
    // v185 (TA1): the mapping now runs through dateKey() so a Date-shaped
    // driver value cannot corrupt the day key; the parity contract --
    // start_date selected and returned wherever due_date is -- is what
    // this pins, so it asserts both fields ride the same formatter.
    expect(src).toContain("start_date: dateKey(t.start_date)");
    expect(src).toContain("due_date: dateKey(t.due_date)");
    const type = readFileSync(new URL("../lib/api.ts", import.meta.url), "utf8");
    expect(type).toContain("start_date: string | null");
  });
});

describe("bucketTasks precedence (S5)", () => {
  it("blocked beats starting today", () => {
    const b = bucketTasks([t("a", { status: "blocked", start_date: TODAY, due_date: "2026-10-20" })], TODAY);
    expect(b.waiting.map((x) => x.id)).toEqual(["a"]);
    expect(b.starting).toEqual([]);
  });

  it("overdue (by due date) beats starting today", () => {
    const b = bucketTasks([t("a", { start_date: TODAY, due_date: "2026-10-10" })], TODAY);
    expect(b.overdue.map((x) => x.id)).toEqual(["a"]);
    expect(b.starting).toEqual([]);
  });

  it("due today beats starting today", () => {
    const b = bucketTasks([t("a", { start_date: TODAY, due_date: TODAY })], TODAY);
    expect(b.today.map((x) => x.id)).toEqual(["a"]);
    expect(b.starting).toEqual([]);
  });

  it("starting today beats this week", () => {
    const b = bucketTasks([t("a", { start_date: TODAY, due_date: "2026-10-18" })], TODAY);
    expect(b.starting.map((x) => x.id)).toEqual(["a"]);
    expect(b.week).toEqual([]);
  });

  it("a start-only task starting today lands in Starting today, not Later", () => {
    const b = bucketTasks([t("a", { start_date: TODAY })], TODAY);
    expect(b.starting.map((x) => x.id)).toEqual(["a"]);
    expect(b.later).toEqual([]);
  });

  it("a future-start task with no due date stays in Later (its row shows Starts …)", () => {
    const b = bucketTasks([t("a", { start_date: "2026-12-12" })], TODAY);
    expect(b.later.map((x) => x.id)).toEqual(["a"]);
    expect(b.starting).toEqual([]);
  });

  it("a passed start date never makes a task overdue (S6)", () => {
    const b = bucketTasks([t("a", { start_date: "2026-10-01", due_date: "2026-10-20" })], TODAY);
    expect(b.overdue).toEqual([]);
    expect(b.week.map((x) => x.id)).toEqual(["a"]);
  });

  it("start after due is stored as-is and buckets by the due date (S7)", () => {
    const task = t("a", { start_date: "2026-10-20", due_date: "2026-10-10" });
    const b = bucketTasks([task], TODAY);
    expect(b.overdue.map((x) => x.id)).toEqual(["a"]);
    expect(task.start_date).toBe("2026-10-20");
    expect(task.due_date).toBe("2026-10-10");
  });

  it("one task lands in exactly one group", () => {
    const all = [
      t("a", { status: "blocked", start_date: TODAY, due_date: TODAY }),
      t("b", { start_date: TODAY, due_date: "2026-10-01" }),
      t("c", { start_date: TODAY, due_date: TODAY }),
      t("d", { start_date: TODAY, due_date: "2026-10-16" }),
      t("e", { due_date: "2026-10-16" }),
      t("f", { start_date: "2026-11-01" }),
      t("g", { due_date: "2026-12-01" }),
    ];
    const b = bucketTasks(all, TODAY);
    const landed = [...b.waiting, ...b.overdue, ...b.today, ...b.starting, ...b.week, ...b.later].map((x) => x.id).sort();
    expect(landed).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
  });
});
