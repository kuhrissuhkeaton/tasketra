// @vitest-environment jsdom
//
// v192 (Noon Phase 5, register 5): the rebuilt Dependencies tab.
// Mounts the real ProjectHome on the dependencies tab with
// fetch-stubbed data and pins the phase's contract: the honest
// headline over the existing stat cards, search + filter chips over
// ONE list beside the drag-and-drop board, the detail panel's
// correction path (status and direction save at once; description,
// owner, and needed-by clear with an explicit null now that
// dependencies.mts is set-or-clear for them), and Delete with its
// 10-second Undo (restoreDependency is new in the client; the
// server's restore branch already existed). Class assertions use the
// SHARED tk-* contract the Tasks tab ships (the v188.1 lesson).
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

const dependency = (id: string, title: string, extra: Record<string, unknown> = {}): Record<string, any> => ({
  id, title, description: null, direction: "internal", status: "blocked", owner_name: null,
  needed_by: null, created_at: "2026-11-20T00:00:00Z", updated_at: "2026-11-20T00:00:00Z",
  resolved_at: null, ...extra,
});

const DEPENDENCIES = [
  dependency("d1", "Vendor API keys", {
    description: "Needed before the integration sprint.", direction: "external",
    owner_name: "Sam", needed_by: "2026-01-15",
  }),
  dependency("d2", "Design sign-off", { status: "in_progress" }),
  dependency("d3", "Legal review of the DPA", {
    status: "resolved", direction: "external", resolved_at: "2026-11-25T00:00:00Z",
  }),
];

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
  try { window.localStorage.clear(); } catch { /* ignore */ }
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host.remove();
  vi.restoreAllMocks();
});

async function mount() {
  let serverRows = DEPENDENCIES.map((d) => ({ ...d }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/dependencies\?projectId=/.test(url)) return json({ dependencies: serverRows });
    if (/\/api\/dependencies/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverRows = serverRows.filter((d) => d.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/dependencies/.test(url) && method === "PATCH" && body?.restore) {
      const original = DEPENDENCIES.find((d) => d.id === body.id);
      if (original && !serverRows.some((d) => d.id === original.id)) serverRows = [...serverRows, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/dependencies/.test(url) && method === "PATCH") {
      serverRows = serverRows.map((d) => (d.id === body.id ? {
        ...d,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.direction !== undefined ? { direction: body.direction } : {}),
        ...("description" in body ? { description: body.description } : {}),
        ...("ownerName" in body ? { owner_name: body.ownerName } : {}),
        ...("neededBy" in body ? { needed_by: body.neededBy } : {}),
      } : d));
      return json({ dependency: serverRows.find((d) => d.id === body.id) });
    }
    if (/\/api\/dependencies/.test(url) && method === "POST") {
      const created = dependency(`new${serverRows.length + 1}`, body?.title ?? "New dependency", {
        status: body?.status ?? "blocked", direction: body?.direction ?? "internal",
        description: body?.description ?? null, owner_name: body?.ownerName ?? null,
        needed_by: body?.neededBy ?? null,
      });
      serverRows = [created, ...serverRows];
      return json({ dependency: created });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=dependencies"]}>
        <ConfirmProvider>
          <Routes>
            <Route path="/app/projects/:id" element={<ProjectHome />} />
          </Routes>
        </ConfirmProvider>
      </MemoryRouter>,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
}

const rows = () => [...host.querySelectorAll(".tk-row")];
const rowTitles = () => rows().map((r) => r.querySelector(".tk-row-title")?.textContent);
async function click(el: Element | null | undefined) {
  if (!el) throw new Error("click target missing");
  await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}
function fieldByLabel(label: string) {
  const el = [...host.querySelectorAll(".tk-field-lab")].find((n) => n.textContent === label);
  return el?.closest(".tk-field") ?? null;
}
async function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    if (el instanceof HTMLSelectElement) el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}

describe("DependenciesTab (v192 panel template)", () => {
  it("leads with the honest headline over the existing stat cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("3 dependencies, 2 waiting");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("2 still waiting");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 late");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 cleared");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("Waiting") && t?.includes("2"))).toBe(true);
    expect(stats.some((t) => t?.includes("Late") && t?.includes("1"))).toBe(true);
    expect(stats.some((t) => t?.includes("Resolved") && t?.includes("1"))).toBe(true);
  });

  it("filters the one list by chip and by search; the board is one click away", async () => {
    await mount();
    expect(rowTitles()).toEqual(["Vendor API keys", "Design sign-off", "Legal review of the DPA"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    const clearedChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Cleared");
    await click(clearedChip);
    expect(clearedChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Legal review of the DPA"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "design");
    expect(rowTitles()).toEqual(["Design sign-off"]);
    await setValue(search, "");
    const boardBtn = [...host.querySelectorAll(".tk-seg button")].find((b) => b.textContent === "Board");
    await click(boardBtn);
    expect(host.querySelectorAll(".kanban-column").length).toBe(3);
    expect(host.textContent).toContain("Vendor API keys");
  });

  it("status saves at once from the panel; clearing the owner sends an explicit null", async () => {
    await mount();
    const statusField = fieldByLabel("Status");
    await click(statusField?.querySelector(".tk-action"));
    const statusSelect = fieldByLabel("Status")!.querySelector<HTMLSelectElement>('select[aria-label="Status"]')!;
    await setValue(statusSelect, "in_progress");
    const statusPatch = requests.find((r) => r.method === "PATCH" && r.body?.status === "in_progress");
    expect(statusPatch?.body).toMatchObject({ id: "d1", status: "in_progress" });

    requests = [];
    const ownerField = fieldByLabel("Owner");
    expect(ownerField?.textContent).toContain("Sam");
    await click(ownerField?.querySelector(".tk-action"));
    const ownerInput = fieldByLabel("Owner")!.querySelector<HTMLInputElement>('input[aria-label="Owner"]')!;
    await setValue(ownerInput, "");
    await click([...fieldByLabel("Owner")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const ownerPatch = requests.find((r) => r.method === "PATCH" && "ownerName" in (r.body ?? {}));
    expect(ownerPatch?.body).toMatchObject({ id: "d1", ownerName: null });
  });

  it("clearing the needed-by date sends an explicit null", async () => {
    await mount();
    const field = fieldByLabel("Needed by");
    expect(field?.textContent).toContain("Jan 15, 2026");
    await click(field?.querySelector(".tk-action"));
    const dateInput = fieldByLabel("Needed by")!.querySelector<HTMLInputElement>('input[type="date"]')!;
    await setValue(dateInput, "");
    await click([...fieldByLabel("Needed by")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && "neededBy" in (r.body ?? {}));
    expect(patch?.body).toMatchObject({ id: "d1", neededBy: null });
  });

  it("delete offers the 10-second Undo and Undo restores", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(requests.some((r) => r.method === "DELETE" && r.url.includes("id=d1"))).toBe(true);
    const bar = host.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("“Vendor API keys” is in Trash.");
    expect(rowTitles()).not.toContain("Vendor API keys");
    await click(bar?.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore && r.body?.id === "d1")).toBe(true);
  });
});
