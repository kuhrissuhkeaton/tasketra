// @vitest-environment jsdom
//
// The new app (src/next): Projects list, Pick a starting point and the
// guided project home, with the server calls mocked.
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
  getPortfolio: vi.fn(), listUserTemplates: vi.fn(), createProject: vi.fn(), getProject: vi.fn(),
  getStage: vi.fn(), getToday: vi.fn(), listTasks: vi.fn(), updateProject: vi.fn(), getCharterApproval: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Projects from "../next/pages/Projects";
import NewProject from "../next/pages/NewProject";
import ProjectHome, { dueThisWeek } from "../next/pages/ProjectHome";
import { healthWords, nextStage, progressWords, projectHref, stageRail } from "../next/project";
import { startOptions } from "../next/templates";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.getCharterApproval.mockResolvedValue({ approval: null });
  currentUser = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(routes: React.ReactNode, url: string) {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[url]}><Routes>{routes}</Routes></MemoryRouter>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const text = () => container.textContent ?? "";

const summary = (over: any) => ({ id: "p1", name: "Case system", stage: "plan", closed_at: null, health: "on_track", doneTasks: 18, totalTasks: 62, overdueTasks: 0, ...over });

describe("project helpers", () => {
  it("draws the five mockup steps, with Do for execute and Track running throughout", () => {
    expect(stageRail("plan").map((s) => `${s.label}:${s.state}`)).toEqual(["Initiate:done", "Plan:current", "Do:next", "Track:ongoing", "Close:later"]);
    expect(stageRail("execute", true).every((s) => s.state === "done")).toBe(true);
    expect(nextStage("plan")).toBe("execute");
    expect(nextStage("close")).toBeNull();
  });

  it("puts health and progress into words", () => {
    expect(healthWords("at_risk")).toEqual({ label: "At risk", kind: "soon" });
    expect(healthWords(null)).toBeNull();
    expect(progressWords({ doneTasks: 18, totalTasks: 62 })).toBe("18 of 62 tasks done");
    expect(progressWords({ doneTasks: 0, totalTasks: 0 })).toBe("No tasks yet");
  });

  it("links rebuilt areas inside the new app and the rest to the current app", () => {
    expect(projectHref("p1")).toBe("/next/projects/p1");
    expect(projectHref("p1", "charter")).toBe("/next/projects/p1/charter");
    expect(projectHref("p1", "stakeholders")).toBe("/next/projects/p1/team");
    expect(projectHref("p1", "quality")).toBe("/app/projects/p1?tab=quality");
  });

  it("offers the built-in templates, saved ones, then a blank start", () => {
    const opts = startOptions([{ id: "custom:1", name: "My rollout", description: null, summary: "x", counts: { phases: 3, milestones: 1, tasks: 12, risks: 0, stakeholders: 0, assumptions: 0 }, created_at: "" }]);
    expect(opts[0].kind).toBe("builtin");
    expect(opts[0].phases.length).toBeGreaterThan(0);
    expect(opts.at(-2)).toMatchObject({ id: "custom:1", meta: "3 phases, 12 tasks", kind: "saved" });
    expect(opts.at(-1)).toMatchObject({ id: "", kind: "blank" });
  });

  it("lists open tasks due within a week, late ones included, soonest first", () => {
    const t = (id: string, due: string | null, status = "not_started") => ({ id, title: id, status, due_date: due } as any);
    const list = dueThisWeek([t("a", "2026-12-10"), t("b", "2026-12-05"), t("c", "2026-12-20"), t("d", null), t("e", "2026-12-08", "done")], "2026-12-07");
    expect(list.map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("Projects list", () => {
  it("lists open projects with stage, progress and health in words, closed ones apart", async () => {
    mocks.getPortfolio.mockResolvedValue({ projects: [summary({}), summary({ id: "p2", name: "Old pilot", closed_at: "2026-11-01" })] });
    await render(<Route path="/next/projects" element={<Projects />} />, "/next/projects");
    const open = container.querySelector('[aria-label="Open projects"]')!;
    expect(open.textContent).toContain("Case system");
    expect(open.textContent).toContain("Stage: Plan · 18 of 62 tasks done");
    expect(open.textContent).toContain("On track");
    expect(container.querySelector('[aria-label="Closed projects"]')?.textContent).toContain("Old pilot");
    expect(container.querySelector('a[href="/next/projects/new"]')?.textContent).toBe("New project");
  });

  it("offers a template on the first visit, and explains when paused", async () => {
    mocks.getPortfolio.mockResolvedValue({ projects: [] });
    await render(<Route path="/next/projects" element={<Projects />} />, "/next/projects");
    expect(text()).toContain("Let us get your first project going");
    expect(container.querySelector('a[href="/next/projects/new"]')?.textContent).toBe("Start from a template");
    currentUser = { ...currentUser, plan: "paused" };
    await render(<Route path="/next/projects" element={<Projects />} />, "/next/projects");
    expect(text()).toContain("new projects cannot be added until you subscribe");
    expect(container.querySelector('a[href="/next/projects/new"]')).toBeNull();
  });
});

describe("Pick a starting point", () => {
  it("previews the chosen template and creates the project with it", async () => {
    mocks.listUserTemplates.mockResolvedValue({ templates: [] });
    mocks.createProject.mockResolvedValue({ project: { id: "new1" } });
    await render(<>
      <Route path="/next/projects/new" element={<NewProject />} />
      <Route path="/next/projects/:id" element={<p>OPENED</p>} />
    </>, "/next/projects/new");
    const radios = [...container.querySelectorAll('input[type="radio"]')] as HTMLInputElement[];
    expect(radios[0].checked).toBe(true);
    // The submit button names what will happen.
    expect(container.querySelector('button[type="submit"]')?.textContent).toBe("Use this template");

    // A name is required, and the message says so in words.
    await act(async () => { (container.querySelector("form") as HTMLFormElement).requestSubmit(); });
    expect(text()).toContain("Give your project a name.");
    expect(mocks.createProject).not.toHaveBeenCalled();

    const input = container.querySelector<HTMLInputElement>("#nx-project-name")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "Case system");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { (container.querySelector("form") as HTMLFormElement).requestSubmit(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(mocks.createProject).toHaveBeenCalledWith("Case system", undefined, false, { template: radios[0].value });
    expect(text()).toContain("OPENED");
  });

  it("asks an account with no trial to start one, instead of a form it cannot use", async () => {
    currentUser = { ...currentUser, plan: "free" };
    mocks.listUserTemplates.mockResolvedValue({ templates: [] });
    await render(<Route path="/next/projects/new" element={<NewProject />} />, "/next/projects/new");
    expect(text()).toContain("Start your free trial to create projects");
    expect(text()).toContain("You can keep working in the projects you were invited to.");
    expect(container.querySelector('a[href="/app/billing"]')?.textContent).toBe("Start your 14-day free trial");
    expect(container.querySelector("#nx-project-name")).toBeNull();
  });

  it("creates a blank project without a template", async () => {
    mocks.listUserTemplates.mockResolvedValue({ templates: [] });
    await render(<Route path="/next/projects/new" element={<NewProject />} />, "/next/projects/new");
    const blank = [...container.querySelectorAll('input[type="radio"]')].at(-1) as HTMLInputElement;
    await act(async () => { blank.click(); });
    expect(container.querySelector('button[type="submit"]')?.textContent).toBe("Create blank project");
  });
});

describe("Project home", () => {
  const stageData = {
    stage: "initiate", gatesEnabled: false, band: { state: "quiet", message: "" },
    checklist: { title: "", done: 1, total: 2, optionalNote: null, items: [
      { id: "charter", title: "Write the charter", meta: "Purpose is written down", status: "done", tab: "charter", action: "" },
      { id: "tasks", title: "Outline the first tasks", meta: "No tasks yet.", status: "todo", tab: "tasks", action: "" },
    ] },
  };
  const todayData = {
    blockedTasks: [], staleTasks: [], awaitingDecisions: [], urgentIssues: [], urgentRisks: [],
    totalTaskCount: 0, overdueTasks: [], datedTaskCount: 0, stakeholderCount: 0, lastCheckInAt: null, openTasks: [], openTaskCount: 0,
  };
  function setup() {
    mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Benefits Case Management", stage: "initiate", closed_at: null } });
    mocks.getStage.mockResolvedValue(stageData);
    mocks.getToday.mockResolvedValue(todayData);
    mocks.listTasks.mockResolvedValue({ tasks: [] });
    mocks.getPortfolio.mockResolvedValue({ projects: [summary({ stage: "initiate" })] });
  }

  it("shows the stage rail, what this stage produces, one next step and a coach tip", async () => {
    setup();
    await render(<Route path="/next/projects/:id" element={<ProjectHome />} />, "/next/projects/p1");
    expect(container.querySelector("h1")?.textContent).toBe("Benefits Case Management");
    expect(container.querySelector('[aria-current="step"]')?.textContent).toContain("InitiateIn progress");
    expect(text()).toContain("What you will have when Initiate is done");
    expect(text()).toContain("1 of 2 done");
    expect(text()).toContain("Your next step");
    expect(text()).toContain("Coach tip");
    expect(text()).toContain("Nothing is due this week.");
    // Checklist states are in words too.
    const pills = [...container.querySelectorAll(".nx-list .nx-pill")].map((p) => p.textContent);
    expect(pills).toEqual(["Done", "To do"]);
    // Not-yet-rebuilt areas open the current app.
    expect([...container.querySelectorAll('a[href="/next/projects/p1/charter"]')].map((a) => a.textContent)).toContain("Write the charter");
    // The charter at a glance, with the way in.
    expect(container.textContent).toContain("No charter yet. It says why the project exists");
    expect([...container.querySelectorAll('a[href="/next/projects/p1/charter"]')].map((a) => a.textContent)).toContain("Start the charter");
  });

  it("moves to the next stage and reloads", async () => {
    setup();
    mocks.updateProject.mockResolvedValue({ project: {} });
    await render(<Route path="/next/projects/:id" element={<ProjectHome />} />, "/next/projects/p1");
    const move = [...container.querySelectorAll("button")].find((b) => b.textContent === "Move to Plan")!;
    await act(async () => { move.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(mocks.updateProject).toHaveBeenCalledWith("p1", { stage: "plan" });
    expect(mocks.getProject).toHaveBeenCalledTimes(2);
  });

  it("hides the move button for a paused account", async () => {
    setup();
    currentUser = { ...currentUser, plan: "paused" };
    await render(<Route path="/next/projects/:id" element={<ProjectHome />} />, "/next/projects/p1");
    expect([...container.querySelectorAll("button")].some((b) => b.textContent?.startsWith("Move to"))).toBe(false);
  });

  it("says plainly when the project cannot load", async () => {
    setup();
    mocks.getProject.mockRejectedValue(new Error("x"));
    await render(<Route path="/next/projects/:id" element={<ProjectHome />} />, "/next/projects/p1");
    expect(text()).toContain("We could not load this project");
  });
});
