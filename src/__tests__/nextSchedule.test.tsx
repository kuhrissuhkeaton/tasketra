// @vitest-environment jsdom
//
// The new app (src/next): task detail (mockup U4) and the timeline (U5),
// with the schedule maths tested on its own and the server calls mocked.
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
  getProject: vi.fn(), listTasks: vi.fn(), listRoadmapItems: vi.fn(), listTaskDependencies: vi.fn(),
  getProjectPeople: vi.fn(), updateTask: vi.fn(), createTask: vi.fn(), getPortfolio: vi.fn(),
  createRoadmapItem: vi.fn(), updateRoadmapItem: vi.fn(), deleteRoadmapItem: vi.fn(), restoreRoadmapItem: vi.fn(), setProjectRoadmapShareEnabled: vi.fn(),
  addTaskDependency: vi.fn(), removeTaskDependency: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Tasks from "../next/pages/Tasks";
import Timeline from "../next/pages/Timeline";
import { ToastProvider } from "../next/Toast";
import { addDays, criticalPath, dateWindow, daysFrom, slipPreview, span } from "../next/schedule";
import { STATUS_LABEL, groupByPhase, longDay, stepsOf, waitCandidates } from "../next/tasks";
import { taskHref } from "../next/project";
import { datesProblem, datesToSend, itemSub, phaseProgress, phaseWhen, planSections, pointDate } from "../next/plan";

const task = (over: any) => ({
  id: "t", project_id: "p1", title: "Task", status: "not_started", start_date: null, due_date: null,
  owner_user_id: null, owner_name: null, description: null, priority: null, parent_task_id: null,
  roadmap_item_id: null, created_at: "2026-11-01T00:00:00Z", ...over,
});

// A (Jan 1-10) -> B (Jan 11-20); C (Jan 1-5) stands alone.
const A = task({ id: "a", title: "Write the plan", start_date: "2027-01-01", due_date: "2027-01-10" });
const B = task({ id: "b", title: "Build the forms", start_date: "2027-01-11", due_date: "2027-01-20" });
const C = task({ id: "c", title: "Book the room", start_date: "2027-01-01", due_date: "2027-01-05" });
const LINKS = [{ id: "l1", task_id: "b", depends_on_task_id: "a", task_title: "Build the forms", depends_on_title: "Write the plan" }];

describe("schedule maths", () => {
  it("does day arithmetic on day keys", () => {
    expect(addDays("2027-01-30", 3)).toBe("2027-02-02");
    expect(daysFrom("2027-01-01", "2027-01-11")).toBe(10);
    expect(span(C)).toEqual({ start: "2027-01-01", end: "2027-01-05" });
    expect(span(task({ due_date: "2027-03-01" }))).toEqual({ start: "2027-03-01", end: "2027-03-01" });
    expect(span(task({}))).toBeNull();
    expect(dateWindow([A, B, C], ["2026-12-20"])).toEqual({ start: "2026-12-20", end: "2027-01-20" });
    expect(dateWindow([task({})])).toBeNull();
  });

  it("finds the critical path and the slack on everything else", () => {
    const { critical, slack } = criticalPath([A, B, C], LINKS);
    expect([...critical].sort()).toEqual(["a", "b"]);
    expect(slack.get("c")).toBe(15);
  });

  it("leaves finished tasks out of the critical path", () => {
    const { critical } = criticalPath([{ ...A, status: "done" }, B, C], LINKS);
    expect(critical.has("a")).toBe(false);
    expect(critical.has("b")).toBe(true);
  });

  it("survives a loop in the dependency data", () => {
    const loop = [...LINKS, { id: "l2", task_id: "a", depends_on_task_id: "b" }];
    expect(() => criticalPath([A, B], loop)).not.toThrow();
  });

  it("previews a slip: the task moves, and so does what waits on it, keeping its length", () => {
    const moves = slipPreview([A, B, C], LINKS, "a", 7);
    expect(moves.map((m) => `${m.id}:${m.toStart}..${m.toEnd}`)).toEqual(["a:2027-01-08..2027-01-17", "b:2027-01-18..2027-01-27"]);
    expect(slipPreview([A, B, C], LINKS, "c", 7).map((m) => m.id)).toEqual(["c"]);
    expect(slipPreview([A, B, C], LINKS, "a", 0)).toEqual([]);
  });
});

describe("task helpers", () => {
  it("uses plain status words", () => {
    expect(STATUS_LABEL).toEqual({ not_started: "To do", in_progress: "Doing", blocked: "Blocked", done: "Done" });
  });

  it("groups top-level tasks by phase in date order, then the rest", () => {
    const items: any[] = [
      { id: "ph2", type: "phase", title: "Build", start_date: "2027-02-01" },
      { id: "ph1", type: "phase", title: "Plan", start_date: "2027-01-01" },
    ];
    const tasks: any[] = [
      task({ id: "1", title: "Forms", roadmap_item_id: "ph2" }),
      task({ id: "2", title: "Charter", roadmap_item_id: "ph1" }),
      task({ id: "3", title: "Loose end" }),
      task({ id: "4", title: "A step", parent_task_id: "2" }),
    ];
    expect(groupByPhase(tasks, items).map((g) => `${g.title}:${g.tasks.map((t) => t.id).join(",")}`)).toEqual(["Plan:2", "Build:1", "Not in a phase:3"]);
    expect(stepsOf(tasks, "2").map((t) => t.id)).toEqual(["4"]);
  });

  it("writes a long day without the time zone shifting it", () => {
    expect(longDay("2026-12-14")).toBe("Monday, Dec 14, 2026");
    expect(longDay(null)).toBeNull();
  });

  it("links a task inside the new app", () => {
    expect(taskHref("p1", "t9")).toBe("/next/projects/p1/tasks/t9");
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
  mocks.listRoadmapItems.mockResolvedValue({ items: [{ id: "m1", type: "milestone", title: "Plan approved", start_date: "2027-01-10", end_date: null }] });
  mocks.listTaskDependencies.mockResolvedValue({ links: LINKS });
  mocks.getProjectPeople.mockResolvedValue({ people: [{ key: "u:u2", userId: "u2", name: "Sam Ortiz" }] });
  mocks.updateTask.mockResolvedValue({});
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(path: string, element: React.ReactNode, url: string) {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider><Routes><Route path={path} element={element} /></Routes></ToastProvider>
      </MemoryRouter>,
    );
  });
  await flush();
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;
async function choose(el: HTMLSelectElement, value: string) {
  await act(async () => {
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
}
async function click(el: HTMLElement) {
  await act(async () => { el.click(); });
  await flush();
}

describe("Tasks and task detail", () => {
  const TASK_URL = "/next/projects/p1/tasks/a";
  const TASK_PATH = "/next/projects/:id/tasks/:taskId";

  it("lists tasks and opens the detail with one owner, one date and what it waits on", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(TASK_PATH, <Tasks />, "/next/projects/p1/tasks/b");
    expect(text()).toContain("Write the plan");
    expect(text()).toContain("Book the room");
    expect(text()).toContain("Who is doing it");
    expect(text()).toContain("Every task needs one owner.");
    expect(text()).toContain("Waits on");
    expect(container.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("To do");
    expect(container.querySelector('nav[aria-label="Project"]')).not.toBeNull();
  });

  it("moves a task to someone, saves it, and offers Undo", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(TASK_PATH, <Tasks />, TASK_URL);
    await choose(container.querySelector("#nx-owner") as HTMLSelectElement, "u:u2");
    expect(mocks.updateTask).toHaveBeenCalledWith("a", { owner_user_id: "u2", owner_name: "Sam Ortiz" });
    expect(text()).toContain("Task moved to Sam Ortiz");
    await click(button("Undo"));
    expect(mocks.updateTask).toHaveBeenLastCalledWith("a", { owner_user_id: null, owner_name: null });
  });

  it("changes status and marks done", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(TASK_PATH, <Tasks />, TASK_URL);
    await click(button("Doing"));
    expect(mocks.updateTask).toHaveBeenCalledWith("a", { status: "in_progress" });
    expect(container.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("Doing");
    await click(button("Mark done"));
    expect(mocks.updateTask).toHaveBeenLastCalledWith("a", { status: "done" });
    expect(text()).toContain("Marked done");
  });

  it("records hours of work, keeps 0 as a real estimate, clears it, and checks it", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [{ ...A, effort_hours: null }, B, C] });
    await render(TASK_PATH, <Tasks />, TASK_URL);
    const field = container.querySelector("#nx-effort") as HTMLInputElement;
    expect(field.placeholder).toBe("Not estimated");
    expect(container.querySelector('label[for="nx-effort"]')?.textContent).toBe("Hours of work");
    const typeAndLeave = async (v: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, v);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { field.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
      await flush();
    };
    await typeAndLeave("6");
    expect(mocks.updateTask).toHaveBeenCalledWith("a", { effort_hours: 6 });
    expect(text()).toContain("6 hours of work saved");
    await typeAndLeave("lots");
    expect(text()).toContain("Enter hours as a number from 0 to 1000, or leave it empty.");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    await typeAndLeave("0");
    expect(mocks.updateTask).toHaveBeenLastCalledWith("a", { effort_hours: 0 });
    await typeAndLeave("");
    expect(mocks.updateTask).toHaveBeenLastCalledWith("a", { effort_hours: null });
    expect(text()).toContain("Hours removed");
  });

  it("puts a change back and says so when it does not save", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    mocks.updateTask.mockRejectedValue(new Error("down"));
    await render(TASK_PATH, <Tasks />, TASK_URL);
    await click(button("Doing"));
    expect(container.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("To do");
    expect(text()).toContain("That change did not save");
  });

  it("adds a task and opens it", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A] });
    mocks.createTask.mockResolvedValue({ task: task({ id: "n", title: "Order badges" }) });
    await render("/next/projects/:id/tasks/*", <Tasks />, "/next/projects/p1/tasks");
    const input = container.querySelector("#nx-new-task") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Order badges");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Add"));
    expect(mocks.createTask).toHaveBeenCalledWith("p1", "Order badges");
    expect(text()).toContain("Task added");
  });

  it("asks for a name before adding", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A] });
    await render("/next/projects/:id/tasks/*", <Tasks />, "/next/projects/p1/tasks");
    await click(button("Add"));
    expect(mocks.createTask).not.toHaveBeenCalled();
    expect(text()).toContain("Name the task first.");
  });

  it("v250: points to the project's files in the new design, never the classic app", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(TASK_PATH, <Tasks />, TASK_URL);
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "Project files")!;
    expect(link.getAttribute("href")).toBe("/next/projects/p1#nx-files");
    expect(text()).not.toContain("Comments and files");
    expect(container.querySelector('a[href^="/app/"]')).toBeNull();
  });

  it("is view only while the account is paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(TASK_PATH, <Tasks />, TASK_URL);
    expect(container.querySelector("#nx-new-task")).toBeNull();
    expect(button("Mark done")).toBeUndefined();
    expect(button("Doing").disabled).toBe(true);
    expect(text()).toContain("this task is view only");
  });

  it("shows a kind message when the tasks will not load", async () => {
    mocks.listTasks.mockRejectedValue(new Error("down"));
    await render(TASK_PATH, <Tasks />, TASK_URL);
    expect(text()).not.toMatch(/\b[45]\d\d\b/);
    expect(button("Try again")).toBeDefined();
  });
});

describe("Timeline", () => {
  const PATH = "/next/projects/:id/timeline";
  const URL = "/next/projects/p1/timeline";

  it("draws bars, marks the critical path in words, and shows gates", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(PATH, <Timeline />, URL);
    expect(container.querySelectorAll(".nx-gantt-bar").length).toBe(3);
    expect(container.querySelectorAll(".nx-bar-critical").length).toBe(2);
    expect(text()).toContain("on the critical path");
    expect(text()).toContain("15 days of slack");
    expect(container.querySelectorAll(".nx-gantt-gate").length).toBe(1);
    expect(text()).toContain("Plan approved");
  });

  it("hides the critical path when asked", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(PATH, <Timeline />, URL);
    await click(container.querySelector('input[type="checkbox"]') as HTMLInputElement);
    expect(container.querySelectorAll(".nx-bar-critical").length).toBe(0);
  });

  it("previews a slip, then applies it with Undo", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(PATH, <Timeline />, URL);
    const [taskSelect, daysSelect] = container.querySelectorAll<HTMLSelectElement>(".nx-whatif select");
    await choose(daysSelect, "7");
    await choose(taskSelect, "a");
    expect(text()).toContain('What if "Write the plan" slips one week?');
    expect(text()).toContain("1 other task moves.");
    expect(container.querySelectorAll(".nx-bar-ghost").length).toBe(2);
    expect(mocks.updateTask).not.toHaveBeenCalled();

    await click(button("Apply change"));
    expect(mocks.updateTask).toHaveBeenCalledWith("a", { start_date: "2027-01-08", due_date: "2027-01-17" });
    expect(mocks.updateTask).toHaveBeenCalledWith("b", { start_date: "2027-01-18", due_date: "2027-01-27" });
    expect(text()).toContain("2 dates moved");

    await click(button("Undo"));
    expect(mocks.updateTask).toHaveBeenCalledWith("a", { start_date: "2027-01-01", due_date: "2027-01-10" });
    expect(mocks.updateTask).toHaveBeenCalledWith("b", { start_date: "2027-01-11", due_date: "2027-01-20" });
  });

  it("puts back what moved when applying fails part way", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    mocks.updateTask.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("down")).mockResolvedValue({});
    await render(PATH, <Timeline />, URL);
    const [taskSelect, daysSelect] = container.querySelectorAll<HTMLSelectElement>(".nx-whatif select");
    await choose(daysSelect, "7");
    await choose(taskSelect, "a");
    await click(button("Apply change"));
    expect(mocks.updateTask).toHaveBeenLastCalledWith("a", { start_date: "2027-01-01", due_date: "2027-01-10" });
    expect(text()).toContain("Nothing moved");
  });

  it("asks for dates when nothing is dated", async () => {
    mocks.listRoadmapItems.mockResolvedValue({ items: [] });
    mocks.listTasks.mockResolvedValue({ tasks: [task({ id: "x", title: "Undated" })] });
    await render(PATH, <Timeline />, URL);
    expect(text()).toContain("Add dates to see your timeline");
    expect(text()).toContain("1 task has no dates yet.");
  });

  it("has no what-if while the account is paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(PATH, <Timeline />, URL);
    expect(container.querySelector(".nx-whatif")).toBeNull();
    expect(container.querySelectorAll(".nx-gantt-bar").length).toBe(3);
  });
});

describe("plan helpers", () => {
  const item = (o: any) => ({ id: "i", type: "milestone", title: "x", description: null, swimlane: "General", start_date: null, end_date: null, status: "not_started", created_by: null, created_at: "", updated_at: "", ...o });
  it("says when a phase runs, in words", () => {
    expect(phaseWhen({ start_date: "2027-01-05", end_date: "2027-02-20" })).toBe("Jan 5 to Feb 20, 2027");
    expect(phaseWhen({ start_date: "2026-12-01", end_date: "2027-02-20" })).toBe("Dec 1, 2026 to Feb 20, 2027");
    expect(phaseWhen({ start_date: "2027-01-05", end_date: null })).toBe("From Jan 5, 2027");
    expect(phaseWhen({ start_date: null, end_date: null })).toBe("No dates yet");
  });
  it("describes progress, status and a lane of its own", () => {
    expect(phaseProgress({ task_total: 8, task_done: 3 })).toBe("3 of 8 tasks done");
    expect(phaseProgress({ task_total: 0 })).toBeNull();
    expect(itemSub(item({ type: "phase", start_date: "2027-01-05", end_date: "2027-02-20", status: "in_progress", task_total: 1, task_done: 0, swimlane: "Design" })))
      .toBe("Jan 5 to Feb 20, 2027 · In progress · 0 of 1 task done · Lane: Design");
    expect(itemSub(item({ type: "note" }))).toBe("No date");
  });
  it("sorts phases by start, dates by day, notes last; older milestones keep their day in end_date", () => {
    const s = planSections([
      item({ id: "n", type: "note" }), item({ id: "m2", start_date: "2027-03-01" }), item({ id: "m1", end_date: "2027-02-01" }),
      item({ id: "p2", type: "phase", start_date: "2027-02-01" }), item({ id: "p1", type: "phase", start_date: "2027-01-01" }),
    ] as any);
    expect(s.phases.map((i) => i.id)).toEqual(["p1", "p2"]);
    expect(s.dates.map((i) => i.id)).toEqual(["m1", "m2"]);
    expect(s.notes.map((i) => i.id)).toEqual(["n"]);
    expect(pointDate({ start_date: null, end_date: "2027-02-01" })).toBe("2027-02-01");
  });
  it("refuses an end before the start, and keeps one day for a milestone", () => {
    expect(datesProblem("phase", "2027-02-01", "2027-01-01")).toContain("before the start");
    expect(datesProblem("milestone", "2027-02-01", "2027-01-01")).toBeNull();
    expect(datesToSend("milestone", "2027-02-01", "2027-03-01")).toEqual({ startDate: "2027-02-01", endDate: null });
    expect(datesToSend("phase", "", "")).toEqual({ startDate: null, endDate: null });
  });
});

describe("Timeline: phases and milestones", () => {
  const PATH = "/next/projects/:id/timeline";
  const URL = "/next/projects/p1/timeline";
  const PHASE = { id: "ph1", type: "phase", title: "Build", description: null, swimlane: "General", start_date: "2027-01-01", end_date: "2027-01-31", status: "in_progress", task_total: 2, task_done: 1 };
  const MS = { id: "m1", type: "milestone", title: "Plan approved", description: null, swimlane: "General", start_date: "2027-01-10", end_date: null, status: "not_started" };
  const manager = () => mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system", can_manage: true } });
  const field = <T extends Element>(sel: string) => container.querySelector(sel) as T;
  async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
    await act(async () => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
  }
  async function submit(form: HTMLFormElement) { await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); await flush(); }
  const labelled = (label: string) => [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label) as HTMLButtonElement;

  beforeEach(() => {
    mocks.listTasks.mockResolvedValue({ tasks: [{ ...A, roadmap_item_id: "ph1" }, B, C] });
    mocks.listRoadmapItems.mockResolvedValue({ items: [PHASE, MS] });
    mocks.createRoadmapItem.mockResolvedValue({ item: {} });
    mocks.updateRoadmapItem.mockResolvedValue({ item: {} });
    mocks.deleteRoadmapItem.mockResolvedValue({ ok: true });
    mocks.restoreRoadmapItem.mockResolvedValue({ ok: true });
    mocks.setProjectRoadmapShareEnabled.mockResolvedValue({ project: {} });
  });

  it("draws each phase as a band with its tasks under it, said in words", async () => {
    await render(PATH, <Timeline />, URL);
    expect(container.querySelectorAll(".nx-gantt-band").length).toBe(1);
    expect(text()).toContain("Jan 1 to Jan 31, 2027, In progress, 1 of 2 tasks done");
    expect(text()).toContain("Not in a phase");
    expect(text()).toContain("Phase");
  });

  it("lists phases and milestones; view only for someone who can't manage the project", async () => {
    await render(PATH, <Timeline />, URL);
    expect(text()).toContain("Phases and milestones");
    expect(text()).toContain("Milestones and dates");
    expect(text()).toContain("Jan 10, 2027 · Not started");
    expect(button("Add a phase")).toBeUndefined();
    expect(labelled("Edit Build")).toBeUndefined();
    expect(container.querySelector(".nx-plan-share")).toBeNull();
  });

  it("adds a phase with labelled fields, and refuses an end before the start", async () => {
    manager();
    await render(PATH, <Timeline />, URL);
    await click(button("Add a phase"));
    const form = field<HTMLFormElement>("form[aria-label='Add a phase']");
    form.querySelectorAll("input, select, textarea").forEach((el) => expect(form.querySelector(`label[for="${el.id}"]`)).not.toBeNull());
    await type(field("#nx-plan-title-new"), "Test");
    await type(field("#nx-plan-start-new"), "2027-03-10");
    await type(field("#nx-plan-end-new"), "2027-03-01");
    await submit(form);
    expect(text()).toContain("The end date is before the start date.");
    expect(mocks.createRoadmapItem).not.toHaveBeenCalled();
    await type(field("#nx-plan-end-new"), "2027-03-31");
    await submit(form);
    expect(mocks.createRoadmapItem).toHaveBeenCalledWith("p1", { type: "phase", title: "Test", status: "not_started", description: undefined, startDate: "2027-03-10", endDate: "2027-03-31" });
    expect(document.body.textContent).toContain("Test was added");
  });

  it("edits a milestone's date and keeps it as one day", async () => {
    manager();
    await render(PATH, <Timeline />, URL);
    await click(labelled("Edit Plan approved"));
    await type(field("#nx-plan-start-m1"), "2027-01-17");
    await submit(field<HTMLFormElement>("form[aria-label='Edit Plan approved']"));
    expect(mocks.updateRoadmapItem).toHaveBeenCalledWith("m1", { type: "milestone", title: "Plan approved", status: "not_started", description: "", startDate: "2027-01-17", endDate: null });
  });

  it("asks before removing a phase, says its tasks stay, and offers Undo", async () => {
    manager();
    await render(PATH, <Timeline />, URL);
    await click(labelled("Remove Build"));
    expect(text()).toContain("Its tasks stay in the plan and show as not in a phase.");
    await click(button("Remove Build"));
    expect(mocks.deleteRoadmapItem).toHaveBeenCalledWith("ph1");
    await click(button("Undo"));
    expect(mocks.restoreRoadmapItem).toHaveBeenCalledWith("ph1");
  });

  it("turns on a link to share the plan, and shows it once on", async () => {
    manager();
    await render(PATH, <Timeline />, URL);
    // The server turns it on; the page reloads the project and shows the link.
    mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system", can_manage: true, roadmap_share_enabled: true, roadmap_share_token: "tok" } });
    await click(button("Turn on a link"));
    expect(mocks.setProjectRoadmapShareEnabled).toHaveBeenCalledWith("p1", true);
    expect(field<HTMLInputElement>("#nx-plan-share-url").value).toContain("/r/tok");
    expect(button("Turn the link off")).toBeDefined();
  });

  it("shows the plan even before any task has dates", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [] });
    await render(PATH, <Timeline />, URL);
    expect(container.querySelector(".nx-gantt-band")).not.toBeNull();
    expect(container.querySelector(".nx-whatif")).toBeNull();
  });
});

describe("waits on", () => {
  const TASK_PATH = "/next/projects/:id/tasks/:taskId";
  const manager = () => mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system", can_manage: true } });
  const labelled = (label: string) => [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label) as HTMLButtonElement;
  async function submit(form: HTMLFormElement) { await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); await flush(); }

  it("offers only tasks that would not make a loop", () => {
    const tasks = [A, B, C, task({ id: "d", title: "Deploy" }), task({ id: "s", title: "A step", parent_task_id: "a" })];
    const links = [...LINKS, { id: "l2", task_id: "d", depends_on_task_id: "b" }];
    // a: b waits on a, d waits on b, so neither b nor d can be offered to a.
    expect(waitCandidates(tasks as any, links, "a").map((t) => t.id)).toEqual(["c"]);
    // d already waits on b; a and c are fine.
    expect(waitCandidates(tasks as any, links, "d").map((t) => t.id)).toEqual(["c", "a"]);
  });

  it("is view only for someone who can't manage the project", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(TASK_PATH, <Tasks />, "/next/projects/p1/tasks/b");
    expect(text()).toContain("Write the plan");
    expect(container.querySelector("#nx-waits-pick")).toBeNull();
    expect(labelled("Stop waiting on Write the plan")).toBeUndefined();
  });

  it("shows what waits for this task", async () => {
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    await render(TASK_PATH, <Tasks />, "/next/projects/p1/tasks/a");
    expect(text()).toContain("Waiting for this");
    expect(text()).toContain("Nothing. It can start any time.");
  });

  it("adds a task it waits on, with Undo", async () => {
    manager();
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    mocks.addTaskDependency.mockResolvedValue({ link: { id: "l9", task_id: "b", depends_on_task_id: "c", task_title: "Build the forms", depends_on_title: "Book the room" } });
    mocks.removeTaskDependency.mockResolvedValue({ ok: true });
    await render(TASK_PATH, <Tasks />, "/next/projects/p1/tasks/b");
    const select = container.querySelector("#nx-waits-pick") as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(["", "c"]);
    expect(container.querySelector('label[for="nx-waits-pick"]')).not.toBeNull();
    await choose(select, "c");
    await submit(select.form!);
    expect(mocks.addTaskDependency).toHaveBeenCalledWith("p1", "b", "c");
    expect(document.body.textContent).toContain('Now waits on "Book the room"');
    expect(labelled("Stop waiting on Book the room")).toBeDefined();
    await click(button("Undo"));
    expect(mocks.removeTaskDependency).toHaveBeenCalledWith("l9");
  });

  it("removes a link, with Undo putting it back", async () => {
    manager();
    mocks.listTasks.mockResolvedValue({ tasks: [A, B, C] });
    mocks.removeTaskDependency.mockResolvedValue({ ok: true });
    mocks.addTaskDependency.mockResolvedValue({ link: LINKS[0] });
    await render(TASK_PATH, <Tasks />, "/next/projects/p1/tasks/b");
    await click(labelled("Stop waiting on Write the plan"));
    expect(mocks.removeTaskDependency).toHaveBeenCalledWith("l1");
    expect(text()).toContain("Nothing. It can start any time.");
    await click(button("Undo"));
    expect(mocks.addTaskDependency).toHaveBeenCalledWith("p1", "b", "a");
  });
});
