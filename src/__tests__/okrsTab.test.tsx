// @vitest-environment jsdom
//
// v196 (Phase 5): Goals (OKRs) on the panel template. Mounts the real
// ProjectHome on the okrs tab and pins the phase's contract: the honest
// headline over three new summary cards, search + status chips over ONE
// list, the detail panel's correction path (status saves at once; owner
// and description editable and clearable -- they needed the objectives
// function's set-or-clear fix), key results managed inside the panel
// (add, edit values, delete with Undo), and objective Delete with its
// 10-second Undo (the server's restore branch brings the key results
// back too). Class assertions use the SHARED tk-* contract the Tasks
// tab ships (the v188.1 lesson).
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

const OBJECTIVES: Record<string, any>[] = [
  {
    id: "ob-1", title: "Launch the portal", description: "Ship it.", owner_name: "Karissa",
    target_date: "2027-03-01", status: "on_track", progress: 25,
    created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z",
    key_results: [
      { id: "kr-1", objective_id: "ob-1", title: "Beta signups", metric_type: "percent", start_value: 0, current_value: 50, target_value: 100, unit: null, progress: 50, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" },
      { id: "kr-2", objective_id: "ob-1", title: "SSO live", metric_type: "boolean", start_value: 0, current_value: 0, target_value: 1, unit: null, progress: 0, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" },
    ],
  },
  {
    id: "ob-2", title: "Cut support tickets", description: null, owner_name: null,
    target_date: null, status: "at_risk", progress: null,
    created_at: "2026-11-02T00:00:00Z", updated_at: "2026-11-02T00:00:00Z",
    key_results: [],
  },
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
  let serverObjectives: Record<string, any>[] = JSON.parse(JSON.stringify(OBJECTIVES));
  const deletedObjectives = new Map<string, Record<string, any>>();
  const deletedKrs = new Map<string, { objectiveId: string; kr: Record<string, any> }>();
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/objectives\?projectId=/.test(url)) return json({ objectives: serverObjectives });
    if (/\/api\/objectives/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      const found = serverObjectives.find((o) => o.id === id);
      if (found) deletedObjectives.set(found.id, found);
      serverObjectives = serverObjectives.filter((o) => o.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/objectives/.test(url) && method === "PATCH" && body?.restore) {
      const original = deletedObjectives.get(body.id);
      if (original) serverObjectives = [...serverObjectives, original];
      return json({ ok: true });
    }
    if (/\/api\/objectives/.test(url) && method === "PATCH") {
      serverObjectives = serverObjectives.map((o) => (o.id === body.id ? {
        ...o,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...("description" in body ? { description: body.description } : {}),
        ...("ownerName" in body ? { owner_name: body.ownerName } : {}),
        ...("targetDate" in body ? { target_date: body.targetDate } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      } : o));
      return json({ objective: serverObjectives.find((o) => o.id === body.id) });
    }
    if (/\/api\/objectives/.test(url) && method === "POST") {
      const created: Record<string, any> = {
        id: `ob-new${serverObjectives.length + 1}`, title: body?.title ?? "New objective",
        description: body?.description ?? null, owner_name: body?.ownerName ?? null,
        target_date: body?.targetDate ?? null, status: body?.status ?? "on_track",
        progress: null, key_results: [],
        created_at: "2026-11-03T00:00:00Z", updated_at: "2026-11-03T00:00:00Z",
      };
      serverObjectives = [...serverObjectives, created];
      return json({ objective: created });
    }
    if (/\/api\/key-results/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      for (const o of serverObjectives) {
        const kr = o.key_results.find((k: any) => k.id === id);
        if (kr) {
          deletedKrs.set(id!, { objectiveId: o.id, kr });
          o.key_results = o.key_results.filter((k: any) => k.id !== id);
        }
      }
      return json({ ok: true });
    }
    if (/\/api\/key-results/.test(url) && method === "PATCH" && body?.restore) {
      const entry = deletedKrs.get(body.id);
      if (entry) {
        const parent = serverObjectives.find((o) => o.id === entry.objectiveId);
        if (parent) parent.key_results = [...parent.key_results, entry.kr];
      }
      return json({ ok: true });
    }
    if (/\/api\/key-results/.test(url) && method === "PATCH") {
      for (const o of serverObjectives) {
        o.key_results = o.key_results.map((k: any) => (k.id === body.id ? {
          ...k,
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.startValue !== undefined ? { start_value: body.startValue } : {}),
          ...(body.currentValue !== undefined ? { current_value: body.currentValue } : {}),
          ...(body.targetValue !== undefined ? { target_value: body.targetValue } : {}),
          ...("unit" in body ? { unit: body.unit } : {}),
        } : k));
      }
      return json({ keyResult: {} });
    }
    if (/\/api\/key-results/.test(url) && method === "POST") {
      const created: Record<string, any> = {
        id: `kr-new-${Date.now()}`, objective_id: body?.objectiveId, title: body?.title ?? "New key result",
        metric_type: body?.metricType ?? "percent", start_value: body?.startValue ?? 0,
        current_value: body?.currentValue ?? 0, target_value: body?.targetValue ?? 100,
        unit: body?.unit ?? null, progress: 0,
        created_at: "2026-11-03T00:00:00Z", updated_at: "2026-11-03T00:00:00Z",
      };
      const parent = serverObjectives.find((o) => o.id === body?.objectiveId);
      if (parent) parent.key_results = [...parent.key_results, created];
      return json({ keyResult: created });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=okrs"]}>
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
const rowTitles = () => rows().map((r) => r.querySelector(".tk-row-title")?.textContent?.trim());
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

describe("OkrsTab (v196 panel template)", () => {
  it("leads with the honest headline over the summary cards and one list", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("2 objectives, 1 need attention");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 on track");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 at risk");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("2 key results");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("Objectives") && t?.includes("2"))).toBe(true);
    expect(stats.some((t) => t?.includes("On track") && t?.includes("1"))).toBe(true);
    expect(stats.some((t) => t?.includes("Achieved"))).toBe(true);
    expect(rowTitles()).toEqual(["Launch the portal", "Cut support tickets"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    expect(host.querySelector(".tk-detail")?.textContent).toContain("25% average across 2 key results");
  });

  it("filters the one list by status chip and by search, with the shared classes", async () => {
    await mount();
    const riskChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "At risk");
    await click(riskChip);
    expect(riskChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Cut support tickets"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "portal");
    expect(rowTitles()).toEqual(["Launch the portal"]);
  });

  it("clears the owner from its panel editor, sending an explicit null", async () => {
    await mount();
    const ownerField = fieldByLabel("Owner");
    expect(ownerField?.textContent).toContain("Karissa");
    await click(ownerField?.querySelector(".tk-action"));
    const input = fieldByLabel("Owner")!.querySelector<HTMLInputElement>("input")!;
    await setValue(input, "");
    await click([...fieldByLabel("Owner")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && /\/api\/objectives/.test(r.url) && "ownerName" in (r.body ?? {}));
    expect(patch?.body).toMatchObject({ id: "ob-1", ownerName: null });
    expect(fieldByLabel("Owner")?.textContent).toContain("No owner");
  });

  it("changes status from the panel select at once", async () => {
    await mount();
    await click(fieldByLabel("Status")?.querySelector(".tk-action"));
    const statusSelect = fieldByLabel("Status")!.querySelector<HTMLSelectElement>('select[aria-label="Status"]')!;
    await setValue(statusSelect, "off_track");
    expect(requests.some((r) => r.method === "PATCH" && /\/api\/objectives/.test(r.url) && r.body?.id === "ob-1" && r.body?.status === "off_track")).toBe(true);
  });

  it("manages key results in the panel: edit a value, add one, delete one with Undo", async () => {
    await mount();
    const krField = fieldByLabel("Key results")!;
    expect(krField.textContent).toContain("Beta signups");
    expect(krField.textContent).toContain("50% of 100%");
    // Edit kr-1's current value.
    const krRow = [...krField.querySelectorAll("div")].find((d) => d.textContent?.startsWith("Beta signups"));
    await click([...krField.querySelectorAll("button")].filter((b) => b.getAttribute("aria-label") === "Edit key result")[0]);
    const currentInput = krField.querySelector<HTMLInputElement>('input[aria-label="Current"]')!;
    await setValue(currentInput, "75");
    await click([...krField.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    expect(requests.some((r) => r.method === "PATCH" && /\/api\/key-results/.test(r.url) && r.body?.id === "kr-1" && r.body?.currentValue === 75)).toBe(true);
    expect(krRow).toBeTruthy();
    // Add a key result.
    const titleInput = fieldByLabel("Key results")!.querySelector<HTMLInputElement>('input[aria-label="New key result"]')!;
    await setValue(titleInput, "Docs published");
    await click([...fieldByLabel("Key results")!.querySelectorAll("button")].find((b) => b.textContent === "Add"));
    expect(requests.some((r) => r.method === "POST" && /\/api\/key-results/.test(r.url) && r.body?.objectiveId === "ob-1" && r.body?.title === "Docs published")).toBe(true);
    // Delete kr-2 and undo it.
    requests = [];
    const deleteButtons = [...fieldByLabel("Key results")!.querySelectorAll("button")].filter((b) => b.textContent === "Delete");
    await click(deleteButtons[1]);
    expect(requests.some((r) => r.method === "DELETE" && /\/api\/key-results/.test(r.url) && r.url.includes("kr-2"))).toBe(true);
    expect(host.querySelector(".tk-undo")?.textContent).toContain("“SSO live” is in Trash.");
    await click(host.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && /\/api\/key-results/.test(r.url) && r.body?.restore === true && r.body?.id === "kr-2")).toBe(true);
    expect(fieldByLabel("Key results")?.textContent).toContain("SSO live");
  });

  it("deletes an objective with Undo, and the restore brings it back", async () => {
    await mount();
    await click(rows()[1].querySelector(".tk-row-title"));
    expect(host.querySelector(".tk-detail")?.textContent).toContain("Cut support tickets");
    await click([...host.querySelectorAll(".tk-delete")].find((b) => b.textContent === "Delete objective"));
    expect(requests.some((r) => r.method === "DELETE" && /\/api\/objectives/.test(r.url) && r.url.includes("ob-2"))).toBe(true);
    expect(host.querySelector(".tk-undo")?.textContent).toContain("“Cut support tickets” is in Trash.");
    expect(rowTitles()).toEqual(["Launch the portal"]);
    await click(host.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && /\/api\/objectives/.test(r.url) && r.body?.restore === true && r.body?.id === "ob-2")).toBe(true);
    expect(rowTitles()).toEqual(["Launch the portal", "Cut support tickets"]);
  });
});
