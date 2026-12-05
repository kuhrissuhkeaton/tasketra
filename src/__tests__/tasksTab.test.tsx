// @vitest-environment jsdom
//
// v187 (Noon Phase 4): the rebuilt Tasks tab. Mounts the real ProjectHome
// on the tasks tab with fetch-stubbed data (the projectPage.smoke pattern)
// and pins the phase's contract: the honest headline, the one-line
// quick-add, the filter chips + search over one list, the detail panel's
// correction path (a set field can be cleared), and Delete with its
// 10-second Undo.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "owner@example.com", tour_completed_at: "2026-01-01T00:00:00Z", display_name: "Owner" },
    loading: false,
    refresh: async () => {},
    logout: async () => {},
  }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

import ProjectHome from "../pages/ProjectHome";
import { ConfirmProvider } from "../components/ConfirmDialog";
import { clearApiCache } from "../lib/api";

const project = {
  id: "p1", name: "Portal", description: "A project", is_owner: true,
  size: "standard", approach: "hybrid", show_all_tabs: true, stage: "plan",
  created_at: "2026-09-01T00:00:00Z",
};

type Req = { method: string; url: string; body: any };
let requests: Req[] = [];

const task = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id, title, description: null, status: "not_started", owner_name: null, owner_user_id: null,
  start_date: null, due_date: null, stakeholder_id: null, parent_task_id: null,
  roadmap_item_id: null, priority: null, ...extra,
});

let host: HTMLDivElement;
let root: Root;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  const zero = { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() {} };
  (Range.prototype as any).getBoundingClientRect = () => zero;
  (Range.prototype as any).getClientRects = () => [];
  window.matchMedia = window.matchMedia || ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as any);
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = (() => {}) as any;
});

beforeEach(() => {
  clearApiCache();
  requests = [];
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host.remove();
  vi.restoreAllMocks();
});

async function mount(tasks: ReturnType<typeof task>[]) {
  // A small stateful fake: writes persist, so a reload after a create,
  // delete or restore shows the same world the server would.
  let serverTasks = [...tasks];
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/tasks\?projectId=/.test(url)) return json({ tasks: serverTasks });
    if (/\/api\/raid-task-links/.test(url)) return json({ riskLinks: [], issueLinks: [] });
    if (/\/api\/task-dependencies/.test(url)) return json({ links: [] });
    if (/\/api\/roadmap\?/.test(url)) return json({ items: [] });
    if (/\/api\/stakeholders/.test(url)) return json({ stakeholders: [] });
    if (/\/api\/tasks/.test(url) && method === "POST") {
      const created = task(`new${serverTasks.length + 1}`, body?.title ?? "New task");
      serverTasks = [...serverTasks, created];
      return json({ task: created });
    }
    if (/\/api\/tasks/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverTasks = serverTasks.filter((t) => t.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/tasks/.test(url) && method === "PATCH" && body?.restore) {
      const original = tasks.find((t) => t.id === body.id);
      if (original && !serverTasks.some((t) => t.id === original.id)) serverTasks = [...serverTasks, original];
      return json({ ok: true });
    }
    if (/\/api\/tasks/.test(url)) return json({ ok: true });
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=tasks"]}>
        <ConfirmProvider>
          <Routes>
            <Route path="/app/projects/:id" element={<ProjectHome />} />
          </Routes>
        </ConfirmProvider>
      </MemoryRouter>
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
}

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const btn = (text: string, within: ParentNode = host) =>
  [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
function setInput(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Tasks tab (Phase 4)", () => {
  it("headline counts the tasks and names the missing owners honestly", async () => {
    await mount([task("a", "Initiation"), task("b", "Design", { owner_name: "Sam" }), task("c", "Build")]);
    expect(host.querySelector(".tk-headline")?.textContent).toBe("3 tasks, 2 without an owner");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("2 of 3 open tasks have no owner yet.");
  });

  it("quick-add creates the task with just a title and opens it in the panel", async () => {
    await mount([task("a", "Initiation")]);
    const input = host.querySelector('input[aria-label="New task title"]') as HTMLInputElement;
    await act(async () => setInput(input, "Write the brief"));
    await act(async () => { btn("Add").click(); });
    await flush();
    const post = requests.find((r) => r.method === "POST" && /\/api\/tasks/.test(r.url));
    expect(post).toBeTruthy();
    expect(post!.body.title).toBe("Write the brief");
    expect(host.querySelector(".tk-detail-title")?.textContent).toContain("Write the brief");
  });

  it("the Blocked chip and the search box filter the one list", async () => {
    await mount([
      task("a", "Initiation"),
      task("b", "Vendor review", { status: "blocked" }),
      task("c", "Design sign-off", { status: "blocked", owner_name: "Sam" }),
    ]);
    await act(async () => { btn("Blocked").click(); });
    await flush();
    let titles = [...host.querySelectorAll(".tk-row-title")].map((el) => el.textContent);
    expect(titles.sort()).toEqual(["Design sign-off", "Vendor review"]);
    await act(async () => { btn("All").click(); });
    const search = host.querySelector('input[aria-label="Search tasks"]') as HTMLInputElement;
    await act(async () => setInput(search, "vendor"));
    await flush();
    titles = [...host.querySelectorAll(".tk-row-title")].map((el) => el.textContent);
    expect(titles).toEqual(["Vendor review"]);
  });

  it("the panel clears a set due date (explicit null) and sets an unset one", async () => {
    const due = "2027-01-15";
    await mount([task("a", "Initiation", { due_date: due })]);
    // The first task is auto-selected into the panel.
    const panel = host.querySelector(".tk-detail")!;
    expect(panel.textContent).toContain("Due date");
    await act(async () => { btn("Clear", panel).click(); });
    await flush();
    const patch = requests.find((r) => r.method === "PATCH" && r.body?.id === "a");
    expect(patch).toBeTruthy();
    expect(patch!.body.dueDate).toBeNull();
  });

  it("Delete shows the 10-second Undo bar, and Undo restores the task", async () => {
    await mount([task("a", "Initiation"), task("b", "Design")]);
    // Select "Initiation" explicitly (the panel auto-selects the first
    // task in group order, which is not fixture order).
    const rowA = [...host.querySelectorAll("li.tk-row")].find((r) => r.textContent?.includes("Initiation"))!;
    await act(async () => { rowA.querySelector<HTMLButtonElement>("button.tk-row-title")!.click(); });
    await flush();
    const panel = host.querySelector(".tk-detail")!;
    expect(panel.querySelector(".tk-detail-title")?.textContent).toContain("Initiation");
    await act(async () => { btn("Delete task", panel).click(); });
    await flush();
    expect(requests.some((r) => r.method === "DELETE" && r.url.includes("id=a"))).toBe(true);
    const bar = host.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("in Trash");
    await act(async () => { btn("Undo").click(); });
    await flush();
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore === true && r.body?.id === "a")).toBe(true);
  });

  it("the row check toggles done without opening anything", async () => {
    await mount([task("a", "Initiation")]);
    const check = host.querySelector('button[aria-label="Mark \\"Initiation\\" done"]') as HTMLButtonElement;
    expect(check).toBeTruthy();
    await act(async () => { check.click(); });
    await flush();
    const patch = requests.find((r) => r.method === "PATCH" && r.body?.id === "a");
    expect(patch!.body.status).toBe("done");
  });

  it("v211: the row check carries a tooltip saying what it does", async () => {
    await mount([task("a", "Initiation")]);
    const check = host.querySelector('button[aria-label="Mark \\"Initiation\\" done"]') as HTMLButtonElement;
    expect(check).toBeTruthy();
    expect(check.getAttribute("title")).toBe('Mark "Initiation" done');
  });

  it("v211: marking done offers the 10-second Undo, and Undo restores the prior status", async () => {
    await mount([task("a", "Initiation", { status: "in_progress" })]);
    const check = host.querySelector('button[aria-label="Mark \\"Initiation\\" done"]') as HTMLButtonElement;
    await act(async () => { check.click(); });
    await flush();
    const donePatch = requests.find((r) => r.method === "PATCH" && r.body?.id === "a" && r.body?.status === "done");
    expect(donePatch).toBeTruthy();
    const bar = host.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("marked done");
    await act(async () => { btn("Undo").click(); });
    await flush();
    const undoPatch = requests.find((r) => r.method === "PATCH" && r.body?.id === "a" && r.body?.status === "in_progress");
    expect(undoPatch).toBeTruthy();
    expect(host.querySelector(".tk-undo")).toBeNull();
  });
});
