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
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Tasks from "../next/pages/Tasks";
import Timeline from "../next/pages/Timeline";
import { ToastProvider } from "../next/Toast";
import { addDays, criticalPath, dateWindow, daysFrom, slipPreview, span } from "../next/schedule";
import { STATUS_LABEL, groupByPhase, longDay, stepsOf } from "../next/tasks";
import { taskHref } from "../next/project";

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
    expect(text()).toContain("Depends on");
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
