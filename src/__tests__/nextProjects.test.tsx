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
  listDocuments: vi.fn(), listProjectFileRegister: vi.fn(), uploadDocument: vi.fn(), deleteDocument: vi.fn(), restoreItem: vi.fn(), documentDownloadUrl: vi.fn(),
  createStatusUpdate: vi.fn(), createTask: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Projects from "../next/pages/Projects";
import NewProject from "../next/pages/NewProject";
import ProjectHome, { dueThisWeek } from "../next/pages/ProjectHome";
import { healthWords, nextStage, progressWords, projectHref, stageRail } from "../next/project";
import { startOptions } from "../next/templates";
import { ToastProvider } from "../next/Toast";
import { EMPTY_FILE_FILTERS, fileKind, fileProblem, filterProjectFiles } from "../next/files";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.getCharterApproval.mockResolvedValue({ approval: null });
  mocks.listDocuments.mockResolvedValue({ documents: [], storage: { usedBytes: 0, capBytes: 1 } });
  mocks.documentDownloadUrl.mockImplementation((id: string) => `/api/documents?id=${id}`);
  currentUser = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(routes: React.ReactNode, url: string) {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[url]}><ToastProvider><Routes>{routes}</Routes></ToastProvider></MemoryRouter>);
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
    expect(projectHref("p1")).toBe("/projects/p1");
    expect(projectHref("p1", "charter")).toBe("/projects/p1/charter");
    expect(projectHref("p1", "stakeholders")).toBe("/projects/p1/team");
    expect(projectHref("p1", "closure")).toBe("/projects/p1/close");
    expect(projectHref("p1", "trash")).toBe("/projects/p1/trash");
    expect(projectHref("p1", "export")).toBe("/projects/p1/decision-record");
    expect(projectHref("p1", "connections")).toBe("/projects/p1/settings#nx-ps-webhook-card");
    expect(projectHref("p1", "templates")).toBe("/projects/p1/settings#nx-ps-tpl-card");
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
    await render(<Route path="/projects" element={<Projects />} />, "/projects");
    const open = container.querySelector('[aria-label="Open projects"]')!;
    expect(open.textContent).toContain("Case system");
    expect(open.textContent).toContain("Stage: Plan · 18 of 62 tasks done");
    expect(open.textContent).toContain("On track");
    expect(container.querySelector('[aria-label="Closed projects"]')?.textContent).toContain("Old pilot");
    expect(container.querySelector('a[href="/projects/new"]')?.textContent).toBe("New project");
  });

  it("offers a template on the first visit, and explains when paused", async () => {
    mocks.getPortfolio.mockResolvedValue({ projects: [] });
    await render(<Route path="/projects" element={<Projects />} />, "/projects");
    expect(text()).toContain("Let us get your first project going");
    expect(container.querySelector('a[href="/projects/new"]')?.textContent).toBe("Start from a template");
    currentUser = { ...currentUser, plan: "paused" };
    await render(<Route path="/projects" element={<Projects />} />, "/projects");
    expect(text()).toContain("new projects cannot be added until you subscribe");
    expect(container.querySelector('a[href="/projects/new"]')).toBeNull();
  });
});

describe("Pick a starting point", () => {
  it("previews the chosen template and creates the project with it", async () => {
    mocks.listUserTemplates.mockResolvedValue({ templates: [] });
    mocks.createProject.mockResolvedValue({ project: { id: "new1" } });
    await render(<>
      <Route path="/projects/new" element={<NewProject />} />
      <Route path="/projects/:id" element={<p>OPENED</p>} />
    </>, "/projects/new");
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
    await render(<Route path="/projects/new" element={<NewProject />} />, "/projects/new");
    expect(text()).toContain("Start your free trial to create projects");
    expect(text()).toContain("You can keep working in the projects you were invited to.");
    expect(container.querySelector('a[href="/app/billing"]')?.textContent).toBe("Start your 14-day free trial");
    expect(container.querySelector("#nx-project-name")).toBeNull();
  });

  it("creates a blank project without a template", async () => {
    mocks.listUserTemplates.mockResolvedValue({ templates: [] });
    await render(<Route path="/projects/new" element={<NewProject />} />, "/projects/new");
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
  function setup(project: Record<string, unknown> = {}) {
    mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Benefits Case Management", stage: "initiate", closed_at: null, ...project } });
    mocks.getStage.mockResolvedValue(stageData);
    mocks.getToday.mockResolvedValue(todayData);
    mocks.listTasks.mockResolvedValue({ tasks: [] });
    mocks.getPortfolio.mockResolvedValue({ projects: [summary({ stage: "initiate" })] });
  }

  it("shows the stage rail, what this stage produces, one next step and a coach tip", async () => {
    setup();
    await render(<Route path="/projects/:id" element={<ProjectHome />} />, "/projects/p1");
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
    expect([...container.querySelectorAll('a[href="/projects/p1/charter"]')].map((a) => a.textContent)).toContain("Write the charter");
    // The charter at a glance, with the way in.
    expect(container.textContent).toContain("No charter yet. It says why the project exists");
    expect([...container.querySelectorAll('a[href="/projects/p1/charter"]')].map((a) => a.textContent)).toContain("Start the charter");
  });

  async function fill(input: HTMLInputElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  const firstTaskForm = () => container.querySelector<HTMLFormElement>(".nx-first-task");

  it("adds the first task from Overview and opens task detail", async () => {
    setup({ can_manage: true });
    mocks.createTask.mockResolvedValue({ task: { id: "t1" } });
    await render(<>
      <Route path="/projects/:id" element={<ProjectHome />} />
      <Route path="/projects/:id/tasks/:taskId" element={<p>Task detail opened</p>} />
    </>, "/projects/p1");
    const form = firstTaskForm()!;
    const title = form.querySelector<HTMLInputElement>('input:not([type="date"])')!;
    const due = form.querySelector<HTMLInputElement>('input[type="date"]')!;
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => { submit.click(); });
    expect(mocks.createTask).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(title);
    await fill(title, "  Schedule the kickoff meeting  ");
    await fill(due, "2027-01-15");
    await act(async () => { submit.click(); });
    expect(mocks.createTask).toHaveBeenCalledExactlyOnceWith("p1", "Schedule the kickoff meeting", undefined, "2027-01-15");
    expect(text()).toContain("Task detail opened");
  });

  it("retains the task draft when saving fails so it can be retried", async () => {
    setup({ can_manage: true });
    mocks.createTask.mockRejectedValue(new Error("offline"));
    await render(<Route path="/projects/:id" element={<ProjectHome />} />, "/projects/p1");
    const form = firstTaskForm()!;
    const title = form.querySelector<HTMLInputElement>("input")!;
    const submit = form.querySelector<HTMLButtonElement>("button")!;
    await fill(title, "Kickoff");
    await act(async () => { submit.click(); });
    expect(form.querySelector('[role="alert"]')?.textContent).toContain("could not add");
    expect(title.value).toBe("Kickoff");
    expect(submit.disabled).toBe(false);
    expect(mocks.createTask).toHaveBeenCalledExactlyOnceWith("p1", "Kickoff", undefined, undefined);
  });

  it.each([
    ["without planning permissions", { can_manage: false }, "active", 0],
    ["when paused", { can_manage: true }, "paused", 0],
    ["when closed", { can_manage: true, closed_at: "2026-12-15" }, "active", 0],
    ["in delivery", { can_manage: true, stage: "execute" }, "active", 0],
    ["when all existing tasks are complete", { can_manage: true }, "active", 1],
  ] as const)("keeps the normal Overview %s", async (_scenario, project, plan, taskCount) => {
    setup(project);
    currentUser = { ...currentUser, plan };
    mocks.getToday.mockResolvedValue({ ...todayData, totalTaskCount: taskCount });
    await render(<Route path="/projects/:id" element={<ProjectHome />} />, "/projects/p1");
    expect(firstTaskForm()).toBeNull();
  });

  it("moves to the next stage and reloads", async () => {
    setup();
    mocks.updateProject.mockResolvedValue({ project: {} });
    await render(<Route path="/projects/:id" element={<ProjectHome />} />, "/projects/p1");
    const move = [...container.querySelectorAll("button")].find((b) => b.textContent === "Move to Plan")!;
    await act(async () => { move.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(mocks.updateProject).toHaveBeenCalledWith("p1", { stage: "plan" });
    expect(mocks.getProject).toHaveBeenCalledTimes(2);
  });

  it("hides the move button for a paused account", async () => {
    setup();
    currentUser = { ...currentUser, plan: "paused" };
    await render(<Route path="/projects/:id" element={<ProjectHome />} />, "/projects/p1");
    expect([...container.querySelectorAll("button")].some((b) => b.textContent?.startsWith("Move to"))).toBe(false);
  });

  it("says plainly when the project cannot load", async () => {
    setup();
    mocks.getProject.mockRejectedValue(new Error("x"));
    await render(<Route path="/projects/:id" element={<ProjectHome />} />, "/projects/p1");
    expect(text()).toContain("We could not load this project");
  });
});

describe("Quick check-in on the project Home (v250)", () => {
  const stageData = { stage: "execute", gatesEnabled: false, band: { state: "quiet", message: "" }, checklist: { title: "", done: 0, total: 0, optionalNote: null, items: [] } };
  // Tasks, dates and a stakeholder exist, so the next step is the check-in.
  const dueForCheckIn = {
    blockedTasks: [], staleTasks: [], awaitingDecisions: [], urgentIssues: [], urgentRisks: [],
    totalTaskCount: 3, overdueTasks: [], datedTaskCount: 3, stakeholderCount: 1, lastCheckInAt: null, openTasks: [], openTaskCount: 3,
  };
  const justCheckedIn = { ...dueForCheckIn, lastCheckInAt: new Date().toISOString() };
  function setup(project: any = {}) {
    mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system", stage: "execute", closed_at: null, ...project } });
    mocks.getStage.mockResolvedValue(stageData);
    mocks.getToday.mockResolvedValue(dueForCheckIn);
    mocks.listTasks.mockResolvedValue({ tasks: [] });
    mocks.getPortfolio.mockResolvedValue({ projects: [summary({ stage: "execute" })] });
  }
  const buttonNamed = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === name) as HTMLButtonElement | undefined;
  async function click(el: HTMLElement) {
    await act(async () => { el.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
  async function type(el: HTMLTextAreaElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const open = () => render(<Route path="/projects/:id" element={<ProjectHome />} />, "/projects/p1");

  it("writes the check-in right on the card, with no link to the classic app", async () => {
    setup();
    await open();
    expect(text()).toContain("Post your first check-in");
    expect(container.querySelector('a[href^="/app/"]')).toBeNull();
    await click(buttonNamed("Write a check-in")!);
    expect(container.querySelector("legend")?.textContent).toBe("How is it going?");
    // Each status is a labelled choice in words; the first one takes focus.
    const radios = [...container.querySelectorAll<HTMLInputElement>('input[name="nx-checkin-health"]')];
    expect(radios.map((r) => r.closest("label")?.textContent)).toEqual(["On track", "At risk", "Off track"]);
    expect(document.activeElement).toBe(radios[0]);
    expect(container.querySelector('label[for="nx-checkin-note"]')?.textContent).toBe("A line or two");
  });

  it("posts the status and the note, says so, and moves the next step on", async () => {
    setup();
    mocks.createStatusUpdate.mockResolvedValue({ statusUpdate: {} });
    await open();
    await click(buttonNamed("Write a check-in")!);
    mocks.getToday.mockResolvedValue(justCheckedIn);
    await click(container.querySelectorAll<HTMLInputElement>('input[name="nx-checkin-health"]')[1]);
    await type(container.querySelector("#nx-checkin-note") as HTMLTextAreaElement, "  Vendor is a week late.  ");
    await click(buttonNamed("Post check-in")!);
    expect(mocks.createStatusUpdate).toHaveBeenCalledWith("p1", "Vendor is a week late.", "at_risk");
    expect(text()).toContain("Check-in posted");
    expect(mocks.getToday).toHaveBeenCalledTimes(2);
    expect(container.querySelector("#nx-checkin-note")).toBeNull();
    expect(text()).not.toContain("Post your first check-in");
  });

  it("a status alone is enough", async () => {
    setup();
    mocks.createStatusUpdate.mockResolvedValue({ statusUpdate: {} });
    await open();
    await click(buttonNamed("Write a check-in")!);
    await click(container.querySelectorAll<HTMLInputElement>('input[name="nx-checkin-health"]')[0]);
    await click(buttonNamed("Post check-in")!);
    expect(mocks.createStatusUpdate).toHaveBeenCalledWith("p1", "", "on_track");
  });

  it("asks kindly for a status or a line before posting, and Cancel closes it", async () => {
    setup();
    await open();
    await click(buttonNamed("Write a check-in")!);
    await click(buttonNamed("Post check-in")!);
    expect(mocks.createStatusUpdate).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Choose how it is going, or write a line or two.");
    await click(buttonNamed("Cancel")!);
    expect(container.querySelector("#nx-checkin-note")).toBeNull();
    expect(buttonNamed("Write a check-in")).toBeDefined();
  });

  it("keeps what was written and passes on the server's plain reason when it does not post", async () => {
    setup();
    mocks.createStatusUpdate.mockRejectedValue(new Error("Stakeholders can look but not change anything here."));
    await open();
    await click(buttonNamed("Write a check-in")!);
    await type(container.querySelector("#nx-checkin-note") as HTMLTextAreaElement, "Going fine.");
    await click(buttonNamed("Post check-in")!);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Stakeholders can look but not change anything here.");
    expect((container.querySelector("#nx-checkin-note") as HTMLTextAreaElement).value).toBe("Going fine.");
    expect(buttonNamed("Post check-in")!.disabled).toBe(false);
  });

  it("offers no check-in while paused or once the project is closed", async () => {
    setup();
    currentUser = { ...currentUser, plan: "paused" };
    await open();
    expect(text()).toContain("Post your first check-in");
    expect(buttonNamed("Write a check-in")).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(container);
    currentUser = { ...currentUser, plan: "active" };
    setup({ closed_at: "2026-12-01T00:00:00Z" });
    await open();
    expect(buttonNamed("Write a check-in")).toBeUndefined();
  });
});

describe("Files on the project Overview", () => {
  const stageData = { stage: "plan", gatesEnabled: false, band: { state: "quiet", message: "" }, checklist: { title: "", done: 0, total: 0, optionalNote: null, items: [] } };
  const todayData = { blockedTasks: [], staleTasks: [], awaitingDecisions: [], urgentIssues: [], urgentRisks: [], totalTaskCount: 0, overdueTasks: [], datedTaskCount: 0, stakeholderCount: 0, lastCheckInAt: null, openTasks: [], openTaskCount: 0 };
  const doc = (o: any) => ({ mime_type: "application/pdf", size_bytes: 1258291, created_at: "2026-12-03T10:00:00Z", previewable: true, ...o });
  const FILES = [
    doc({ id: "f2", filename: "Vendor contract.docx", previewable: false, size_bytes: 52000, created_at: "2026-12-05T10:00:00Z" }),
    doc({ id: "f1", filename: "Signed charter.pdf" }),
  ];
  function setup(project: any = {}) {
    mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system", stage: "plan", closed_at: null, can_manage: true, charter_original_document_id: "f1", ...project } });
    mocks.getStage.mockResolvedValue(stageData);
    mocks.getToday.mockResolvedValue(todayData);
    mocks.listTasks.mockResolvedValue({ tasks: [] });
    mocks.getPortfolio.mockResolvedValue({ projects: [] });
    mocks.listProjectFileRegister.mockResolvedValue({ documents: FILES });
  }
  const page = () => render(<Route path="/projects/:id" element={<ProjectHome />} />, "/projects/p1");
  const card = () => container.querySelector(".nx-files")!;
  const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label) as HTMLButtonElement | undefined;
  const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  async function pick(files: File[]) {
    const input = card().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable: true, value: files });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
  }

  it("names what a file is and checks it the way the server does", () => {
    expect(fileKind("plan.PDF")).toBe("PDF");
    expect(fileKind("budget.xlsx")).toBe("Excel");
    expect(fileKind("notes.txt")).toBe("File");
    expect(fileProblem({ name: "notes.txt", size: 10 })).toBe('"notes.txt" can\'t be added. Use a PDF, Word, Excel or image file.');
    expect(fileProblem({ name: "big.pdf", size: 6 * 1024 * 1024 })).toBe('"big.pdf" is 6.0 MB. Files can be up to 5 MB.');
    expect(fileProblem({ name: "ok.png", size: 1000 })).toBeNull();
  });

  it("combines filename search, kind and date filters without changing file order", () => {
    const files = [
      doc({ id: "new", filename: "Vendor signed contract.DOCX", created_at: "2026-12-08T12:00:00Z" }),
      doc({ id: "wrong-kind", filename: "Vendor signed contract.pdf", created_at: "2026-12-08T12:00:00Z" }),
      doc({ id: "old", filename: "Signed contract for vendor.docx", created_at: "2026-12-01T12:00:00Z" }),
      doc({ id: "unknown-date", filename: "Signed vendor contract.docx", created_at: "invalid" }),
    ];
    expect(filterProjectFiles(files, { ...EMPTY_FILE_FILTERS, search: "  CONTRACT vendor ", type: "Word", added: "7" }, "2026-12-10").map(({ id }) => id)).toEqual(["new"]);
    expect(filterProjectFiles(files, { ...EMPTY_FILE_FILTERS, search: "vendor contract" }, "2026-12-10")).toEqual(files);
  });

  it("v250: the Files card is the target of a task's Project files link", async () => {
    setup();
    await render(<Route path="/projects/:id" element={<ProjectHome />} />, "/projects/p1#nx-files");
    expect(container.querySelector("section#nx-files h2")?.textContent).toBe("Files (2)");
  });

  it("lists the files with kind, size and date, and keeps the charter original safe", async () => {
    setup();
    await page();
    expect(card().querySelector("h2")?.textContent).toBe("Files (2)");
    expect(card().textContent).toContain("Word · 50.8 KB · Added Dec 5");
    expect(card().textContent).toContain("PDF · 1.2 MB · Added Dec 3 · Charter original");
    const link = [...card().querySelectorAll("a")].find((a) => a.textContent?.startsWith("Signed charter.pdf"))!;
    expect(link.getAttribute("href")).toBe("/api/documents?id=f1");
    expect(link.textContent).toContain("(opens in a new tab)");
    expect(button("Remove Vendor contract.docx")).toBeDefined();
    expect(button("Remove Signed charter.pdf")).toBeUndefined();
    expect(card().textContent).toContain("The charter original is changed on the Charter tab.");
  });

  it("adds a file", async () => {
    setup();
    mocks.uploadDocument.mockResolvedValue({ document: doc({ id: "f3", filename: "Budget.xlsx", previewable: false, size_bytes: 2048, created_at: "2026-12-09T10:00:00Z" }) });
    await page();
    const file = new File(["x"], "Budget.xlsx");
    await pick([file]);
    expect(mocks.uploadDocument).toHaveBeenCalledWith("p1", file);
    expect(card().querySelector("h2")?.textContent).toBe("Files (3)");
    expect(text()).toContain('Added "Budget.xlsx"');
  });

  it("says kindly why a file cannot be added, without sending it", async () => {
    setup();
    await page();
    await pick([new File(["x"], "notes.txt")]);
    expect(mocks.uploadDocument).not.toHaveBeenCalled();
    expect(card().querySelector('[role="alert"]')?.textContent).toBe('"notes.txt" can\'t be added. Use a PDF, Word, Excel or image file.');
  });

  it("passes on the server's plain reason when an upload is refused", async () => {
    setup();
    mocks.uploadDocument.mockRejectedValue(new Error("Storage limit reached (25 GB used across your projects). Delete some files to free up room."));
    await page();
    await pick([new File(["x"], "plan.pdf")]);
    expect(card().querySelector('[role="alert"]')?.textContent).toContain("Delete some files to free up room.");
  });

  it("removes a file, and Undo brings it back", async () => {
    setup();
    mocks.deleteDocument.mockResolvedValue({ ok: true });
    mocks.restoreItem.mockResolvedValue({ ok: true });
    await page();
    await act(async () => { button("Remove Vendor contract.docx")!.click(); });
    await flush();
    expect(mocks.deleteDocument).toHaveBeenCalledWith("f2");
    expect(card().querySelector("h2")?.textContent).toBe("Files (1)");
    await act(async () => { button("Undo")!.click(); });
    await flush();
    expect(mocks.restoreItem).toHaveBeenCalledWith("document", "f2");
    expect(card().querySelector("h2")?.textContent).toBe("Files (2)");
  });

  it("is view only for people who cannot change the plan, and while paused", async () => {
    setup({ can_manage: false });
    await page();
    expect(button("Add a file")).toBeUndefined();
    expect(button("Remove Vendor contract.docx")).toBeUndefined();
    expect(card().textContent).toContain("Vendor contract.docx");
    act(() => root.unmount());
    root = createRoot(container);
    setup();
    currentUser = { ...currentUser, plan: "paused" };
    await page();
    expect(button("Add a file")).toBeUndefined();
  });

  it("invites a first file when there are none, and keeps the page up if files will not load", async () => {
    setup();
    mocks.listProjectFileRegister.mockResolvedValue({ documents: [] });
    await page();
    expect(card().textContent).toContain("No files yet. Keep the signed charter, contracts or specs here");
    expect(button("Add a file")).toBeDefined();
    act(() => root.unmount());
    root = createRoot(container);
    mocks.listProjectFileRegister.mockRejectedValue(new Error("down"));
    await page();
    expect(container.querySelector("h1")?.textContent).toBe("Case system");
    expect(card().textContent).toContain("We could not load the files.");
    mocks.listProjectFileRegister.mockResolvedValue({ documents: FILES });
    await act(async () => { button("Try again")!.click(); });
    await flush();
    expect(card().querySelector("h2")?.textContent).toBe("Files (2)");
  });
});
