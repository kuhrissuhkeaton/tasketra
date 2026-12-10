// @vitest-environment jsdom
//
// The first-run screen on /app and the checklist inside the project it starts.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "owner@example.com", plan: "founding", tour_completed_at: "2026-01-01T00:00:00Z" },
    loading: false,
    refresh: async () => {},
    logout: async () => {},
  }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const calls = { listProjects: vi.fn(), getPortfolio: vi.fn(), createProject: vi.fn() };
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
      createProject: (...a: unknown[]) => calls.createProject(...a),
    },
  };
});

const track = vi.fn();
vi.mock("../lib/analytics", () => ({ track: (...a: unknown[]) => track(...a) }));

import { FirstRunChecklist } from "../components/FirstRunChecklist";
import { isFirstRun, applyActivity, readChecklist, startChecklist, noteProjectActivity } from "../lib/firstRun";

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
  track.mockReset();
  localStorage.clear();
  calls.createProject.mockResolvedValue({ project: { id: "new1", name: "x", description: null, created_at: "" }, templateApplied: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;

describe("isFirstRun", () => {
  it("covers no projects, and one project with no tasks", () => {
    expect(isFirstRun([], {})).toBe(true);
    expect(isFirstRun([{ id: "a" }], { a: 0 })).toBe(true);
    expect(isFirstRun([{ id: "a" }], { a: 4 })).toBe(false);
    expect(isFirstRun([{ id: "a" }, { id: "b" }], { a: 0, b: 0 })).toBe(false);
    expect(isFirstRun([{ id: "a" }], {})).toBe(false);
  });
});

describe("applyActivity", () => {
  it("fires each analytics milestone once", () => {
    let p = { projectId: "p", reviewed: false, taskEdits: 0, invited: false, dismissed: false };
    const fired: string[] = [];
    for (const kind of ["task", "task", "task", "task", "invite", "invite", "review"] as const) {
      const r = applyActivity(p, kind);
      p = r.next;
      fired.push(...r.events);
    }
    expect(fired).toEqual(["first_task_edited", "three_tasks_added", "teammate_invited"]);
    expect(p).toMatchObject({ reviewed: true, taskEdits: 4, invited: true });
  });
});

describe("FirstRunChecklist", () => {
  async function renderChecklist(projectId: string, tab = "home", hidden = false) {
    const onOpenTab = vi.fn();
    await act(async () => {
      root.render(<FirstRunChecklist userId="u1" projectId={projectId} tab={tab} hidden={hidden} onOpenTab={onOpenTab} />);
    });
    return onOpenTab;
  }

  it("shows only in the project it was started for", async () => {
    startChecklist("u1", "p1");
    await renderChecklist("p2");
    expect(container.querySelector(".first-run-checklist")).toBeNull();
  });

  it("tracks the three steps and persists them", async () => {
    startChecklist("u1", "p1");
    const onOpenTab = await renderChecklist("p1");
    const items = () => [...container.querySelectorAll(".first-run-steps li")].map((li) => li.textContent);
    expect(items()).toEqual(["Review your plan", "Add or edit 3 tasks0 of 3", "Invite a teammate"]);

    await act(async () => { button("Review your plan").click(); });
    expect(onOpenTab).toHaveBeenCalledWith("roadmap");

    await act(async () => { noteProjectActivity("p1", "task"); noteProjectActivity("p2", "task"); });
    expect(container.textContent).toContain("1 of 3");
    expect(track).toHaveBeenCalledWith("first_task_edited");

    await act(async () => { noteProjectActivity("p1", "task"); noteProjectActivity("p1", "task"); noteProjectActivity("p1", "invite"); });
    expect(track).toHaveBeenCalledWith("three_tasks_added");
    expect(track).toHaveBeenCalledWith("teammate_invited");
    expect(readChecklist("u1")).toMatchObject({ taskEdits: 3, invited: true });
  });

  it("marks the plan reviewed when a plan tab is opened", async () => {
    startChecklist("u1", "p1");
    await renderChecklist("p1", "roadmap");
    expect(readChecklist("u1")?.reviewed).toBe(true);
    expect(container.querySelector(".first-run-steps li.done")?.textContent).toContain("Review your plan");
  });

  it("can be dismissed, and stays dismissed", async () => {
    startChecklist("u1", "p1");
    await renderChecklist("p1");
    await act(async () => { (container.querySelector('button[aria-label="Dismiss checklist"]') as HTMLButtonElement).click(); });
    expect(container.querySelector(".first-run-checklist")).toBeNull();
    expect(readChecklist("u1")?.dismissed).toBe(true);
    act(() => root.unmount());
    root = createRoot(container);
    await renderChecklist("p1");
    expect(container.querySelector(".first-run-checklist")).toBeNull();
  });

  it("is not drawn during the product tour but still counts", async () => {
    startChecklist("u1", "p1");
    await renderChecklist("p1", "home", true);
    expect(container.querySelector(".first-run-checklist")).toBeNull();
    await act(async () => { noteProjectActivity("p1", "task"); });
    expect(readChecklist("u1")?.taskEdits).toBe(1);
  });
});
