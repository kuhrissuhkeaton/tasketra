// @vitest-environment jsdom
//
// v191 (Noon Phase 5, register 4): the rebuilt Assumptions tab. Mounts
// the real ProjectHome on the assumptions tab with fetch-stubbed data
// and pins the phase's contract: the honest headline over the existing
// stat cards, search + filter chips over ONE list beside the
// drag-and-drop board, the detail panel's correction path (status
// saves at once; owner, check-by, and notes clear with an explicit
// null now that assumptions.mts is set-or-clear for them), and Delete
// with its 10-second Undo (restoreAssumption is new in the client;
// the server's restore branch already existed). Class assertions use
// the SHARED tk-* contract the Tasks tab ships (the v188.1 lesson).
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

const assumption = (id: string, statement: string, extra: Record<string, unknown> = {}): Record<string, any> => ({
  id, statement, notes: null, status: "unconfirmed", owner_name: null, check_by: null,
  created_at: "2026-11-20T00:00:00Z", updated_at: "2026-11-20T00:00:00Z", validated_at: null, ...extra,
});

const ASSUMPTIONS = [
  assumption("a1", "The vendor keeps the current price", {
    notes: "Renewal quote pending.", owner_name: "Sam", check_by: "2026-01-15",
  }),
  assumption("a2", "Staffing stays at six engineers", { status: "confirmed", check_by: "2027-06-01" }),
  assumption("a3", "The API limit will not change", {}),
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
  let serverRows = ASSUMPTIONS.map((a) => ({ ...a }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/assumptions\?projectId=/.test(url)) return json({ assumptions: serverRows });
    if (/\/api\/assumptions/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverRows = serverRows.filter((a) => a.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/assumptions/.test(url) && method === "PATCH" && body?.restore) {
      const original = ASSUMPTIONS.find((a) => a.id === body.id);
      if (original && !serverRows.some((a) => a.id === original.id)) serverRows = [...serverRows, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/assumptions/.test(url) && method === "PATCH") {
      serverRows = serverRows.map((a) => (a.id === body.id ? {
        ...a,
        ...(body.statement !== undefined ? { statement: body.statement } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...("notes" in body ? { notes: body.notes } : {}),
        ...("ownerName" in body ? { owner_name: body.ownerName } : {}),
        ...("checkBy" in body ? { check_by: body.checkBy } : {}),
      } : a));
      return json({ assumption: serverRows.find((a) => a.id === body.id) });
    }
    if (/\/api\/assumptions/.test(url) && method === "POST") {
      const created = assumption(`new${serverRows.length + 1}`, body?.statement ?? "New assumption", {
        status: body?.status ?? "unconfirmed", notes: body?.notes ?? null,
        owner_name: body?.ownerName ?? null, check_by: body?.checkBy ?? null,
      });
      serverRows = [created, ...serverRows];
      return json({ assumption: created });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=assumptions"]}>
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

describe("AssumptionsTab (v191 panel template)", () => {
  it("leads with the honest headline over the existing stat cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("3 assumptions, 2 to check");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("2 still to check");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 past their check date");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 confirmed");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("To check") && t?.includes("2"))).toBe(true);
    expect(stats.some((t) => t?.includes("Past check date") && t?.includes("1"))).toBe(true);
    expect(stats.some((t) => t?.includes("Confirmed") && t?.includes("1"))).toBe(true);
  });

  it("filters the one list by chip and by search; the board is one click away", async () => {
    await mount();
    expect(rowTitles()).toEqual(["The vendor keeps the current price", "Staffing stays at six engineers", "The API limit will not change"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    const confirmedChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Confirmed");
    await click(confirmedChip);
    expect(confirmedChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Staffing stays at six engineers"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "vendor");
    expect(rowTitles()).toEqual(["The vendor keeps the current price"]);
    await setValue(search, "");
    const boardBtn = [...host.querySelectorAll(".tk-seg button")].find((b) => b.textContent === "Board");
    await click(boardBtn);
    expect(host.querySelectorAll(".kanban-column").length).toBe(3);
    expect(host.textContent).toContain("The API limit will not change");
  });

  it("status saves at once from the panel; clearing the owner sends an explicit null", async () => {
    await mount();
    const statusField = fieldByLabel("Status");
    await click(statusField?.querySelector(".tk-action"));
    const statusSelect = fieldByLabel("Status")!.querySelector<HTMLSelectElement>('select[aria-label="Status"]')!;
    await setValue(statusSelect, "confirmed");
    const statusPatch = requests.find((r) => r.method === "PATCH" && r.body?.status === "confirmed");
    expect(statusPatch?.body).toMatchObject({ id: "a1", status: "confirmed" });

    requests = [];
    const ownerField = fieldByLabel("Owner");
    expect(ownerField?.textContent).toContain("Sam");
    await click(ownerField?.querySelector(".tk-action"));
    const ownerInput = fieldByLabel("Owner")!.querySelector<HTMLInputElement>('input[aria-label="Owner"]')!;
    await setValue(ownerInput, "");
    await click([...fieldByLabel("Owner")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const ownerPatch = requests.find((r) => r.method === "PATCH" && "ownerName" in (r.body ?? {}));
    expect(ownerPatch?.body).toMatchObject({ id: "a1", ownerName: null });
  });

  it("clearing the check-by date sends an explicit null", async () => {
    await mount();
    const field = fieldByLabel("Check by");
    expect(field?.textContent).toContain("Jan 15, 2026");
    await click(field?.querySelector(".tk-action"));
    const dateInput = fieldByLabel("Check by")!.querySelector<HTMLInputElement>('input[type="date"]')!;
    await setValue(dateInput, "");
    await click([...fieldByLabel("Check by")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && "checkBy" in (r.body ?? {}));
    expect(patch?.body).toMatchObject({ id: "a1", checkBy: null });
  });

  it("delete offers the 10-second Undo and Undo restores", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(requests.some((r) => r.method === "DELETE" && r.url.includes("id=a1"))).toBe(true);
    const bar = host.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("“The vendor keeps the current price” is in Trash.");
    expect(rowTitles()).not.toContain("The vendor keeps the current price");
    await click(bar?.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore && r.body?.id === "a1")).toBe(true);
  });
});
