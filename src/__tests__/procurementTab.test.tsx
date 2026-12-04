// @vitest-environment jsdom
//
// v197 (Phase 5): Vendors (ProcurementTab) on the panel template. Mounts
// the real ProjectHome on the procurement tab and pins the phase's
// contract: the honest headline over the three kept summary cards,
// search + status chips over ONE list (List/Board views of it), the
// detail panel's correction path (status and type save at once; owner,
// role, vendor category, sub-category, cost, dates and description
// editable and clearable -- they needed the procurement function's
// set-or-clear fix), and Delete with its 10-second Undo (the server's
// restore branch already existed; v197 adds the client call). Class
// assertions use the SHARED tk-* contract the Tasks tab ships (the
// v188.1 lesson).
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

const VENDORS: Record<string, any>[] = [
  {
    id: "v-1", vendor_name: "Acme Consulting", description: "Platform tooling.",
    category: "vendor", status: "active", owner_name: "Karissa",
    vendor_category: "Software", vendor_subcategory: "SaaS", role: "Subcontractor",
    cost: 12000, start_date: "2026-10-01", end_date: null,
    created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", closed_at: null,
  },
  {
    id: "v-2", vendor_name: "Summit Catering", description: null,
    category: "contract", status: "requested", owner_name: null,
    vendor_category: null, vendor_subcategory: null, role: null,
    cost: null, start_date: null, end_date: null,
    created_at: "2026-11-02T00:00:00Z", updated_at: "2026-11-02T00:00:00Z", closed_at: null,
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
  let serverRows: Record<string, any>[] = VENDORS.map((p) => ({ ...p }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/procurement\?projectId=/.test(url)) return json({ procurementItems: serverRows });
    if (/\/api\/procurement/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverRows = serverRows.filter((s) => s.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/procurement/.test(url) && method === "PATCH" && body?.restore) {
      const original = VENDORS.find((s) => s.id === body.id);
      if (original && !serverRows.some((s) => s.id === original.id)) serverRows = [...serverRows, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/procurement/.test(url) && method === "PATCH") {
      serverRows = serverRows.map((s) => (s.id === body.id ? {
        ...s,
        ...(body.vendorName !== undefined ? { vendor_name: body.vendorName } : {}),
        ...("description" in body ? { description: body.description } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...("ownerName" in body ? { owner_name: body.ownerName } : {}),
        ...("vendorCategory" in body ? { vendor_category: body.vendorCategory } : {}),
        ...("vendorSubcategory" in body ? { vendor_subcategory: body.vendorSubcategory } : {}),
        ...("role" in body ? { role: body.role } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...("cost" in body ? { cost: body.cost } : {}),
        ...("startDate" in body ? { start_date: body.startDate } : {}),
        ...("endDate" in body ? { end_date: body.endDate } : {}),
      } : s));
      return json({ procurementItem: serverRows.find((s) => s.id === body.id) });
    }
    if (/\/api\/procurement/.test(url) && method === "POST") {
      const created: Record<string, any> = {
        id: `new${serverRows.length + 1}`, vendor_name: body?.vendorName ?? "New vendor",
        description: body?.description ?? null, category: body?.category ?? "vendor",
        status: body?.status ?? "requested", owner_name: body?.ownerName ?? null,
        vendor_category: body?.vendorCategory ?? null, vendor_subcategory: body?.vendorSubcategory ?? null,
        role: body?.role ?? null, cost: body?.cost ?? null,
        start_date: body?.startDate ?? null, end_date: body?.endDate ?? null,
        created_at: "2026-11-03T00:00:00Z", updated_at: "2026-11-03T00:00:00Z", closed_at: null,
      };
      serverRows = [created, ...serverRows];
      return json({ procurementItem: created });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=procurement"]}>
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

describe("ProcurementTab (v197 panel template)", () => {
  it("leads with the honest headline over the three kept summary cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("2 vendors, 2 open");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 requested");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 active");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("$12,000 in vendor costs");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("Open") && t?.includes("2"))).toBe(true);
    expect(stats.some((t) => t?.includes("Active") && t?.includes("1"))).toBe(true);
    expect(stats.some((t) => t?.includes("Finished") && t?.includes("0"))).toBe(true);
  });

  it("filters the one list by chip and by search, with the shared classes", async () => {
    await mount();
    expect(rowTitles()).toEqual(["Acme Consulting", "Summit Catering"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    const activeChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Active");
    await click(activeChip);
    expect(activeChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Acme Consulting"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "catering");
    expect(rowTitles()).toEqual(["Summit Catering"]);
  });

  it("saves status from the panel select at once", async () => {
    await mount();
    await click(fieldByLabel("Status")?.querySelector(".tk-action"));
    const statusSelect = fieldByLabel("Status")!.querySelector<HTMLSelectElement>('select[aria-label="Status"]')!;
    await setValue(statusSelect, "completed");
    expect(requests.some((r) => r.method === "PATCH" && r.body?.id === "v-1" && r.body?.status === "completed")).toBe(true);
  });

  it("clears the owner from its panel editor, sending an explicit null", async () => {
    await mount();
    const ownerField = fieldByLabel("Owner");
    expect(ownerField?.textContent).toContain("Karissa");
    await click(ownerField?.querySelector(".tk-action"));
    const input = fieldByLabel("Owner")!.querySelector<HTMLInputElement>("input")!;
    await setValue(input, "");
    await click([...fieldByLabel("Owner")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && "ownerName" in (r.body ?? {}));
    expect(patch?.body).toMatchObject({ id: "v-1", ownerName: null });
  });

  it("clears the cost from its panel editor, sending an explicit null", async () => {
    await mount();
    const costField = fieldByLabel("Cost");
    expect(costField?.textContent).toContain("$12,000");
    await click(costField?.querySelector(".tk-action"));
    const input = fieldByLabel("Cost")!.querySelector<HTMLInputElement>("input")!;
    await setValue(input, "");
    await click([...fieldByLabel("Cost")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && "cost" in (r.body ?? {}));
    expect(patch?.body).toMatchObject({ id: "v-1", cost: null });
  });

  it("deletes with the Undo bar and restores on Undo", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(host.querySelector(".tk-undo")?.textContent).toContain("“Acme Consulting” is in Trash.");
    await click(host.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore === true && r.body?.id === "v-1")).toBe(true);
  });
});
