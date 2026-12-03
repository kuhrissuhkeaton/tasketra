// @vitest-environment jsdom
//
// v193 (Noon Phase 5, register 6): the rebuilt ChangeRequestsTab.
// Mounts the real ProjectHome on the decisions tab, switches to the
// Change requests view, and pins the phase's contract: the honest
// headline over three summary cards (new for this tab), search +
// filter chips over ONE list, the detail panel's correction path
// (status saves at once; description, reason, requested-by,
// decided-by, and both impacts clear with an explicit null now that
// change-requests.mts is set-or-clear for them), CCB sign-off living
// in the panel, and Delete with its 10-second Undo
// (restoreChangeRequest is new in the client; the server's restore
// branch already existed). Class assertions use the SHARED tk-*
// contract the Tasks tab ships (the v188.1 lesson).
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
  id: "p1", name: "Portal", description: "A project", is_owner: true, ccb_enabled: true,
  size: "standard", approach: "hybrid", show_all_tabs: true, stage: "plan",
  created_at: "2026-09-01T00:00:00Z",
};

const MEMBERS = [
  { id: "m1", email: "rev@example.com", name: "Reviewer", role: "member", is_ccb_reviewer: true },
];

type Req = { method: string; url: string; body: any };
let requests: Req[] = [];

const cr = (id: string, title: string, extra: Record<string, unknown> = {}): Record<string, any> => ({
  id, title, description: null, reason: null, schedule_impact_days: null, budget_impact: null,
  status: "proposed", requested_by: null, decided_by: null, created_at: "2026-11-20T00:00:00Z",
  updated_at: "2026-11-20T00:00:00Z", decided_at: null, ccb_approvals: [], ...extra,
});

const CRS = [
  cr("c1", "Add SSO login", {
    description: "Enterprise customers asked for it.", reason: "Sales blocker",
    schedule_impact_days: 5, budget_impact: 2000, requested_by: "Dana",
  }),
  cr("c2", "Extend the pilot by a month", { status: "approved", decided_by: "Pat", decided_at: "2026-11-25T00:00:00Z" }),
  cr("c3", "Swap the reporting library", { status: "implemented" }),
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
  let serverRows: Record<string, any>[] = CRS.map((c) => ({ ...c, ccb_approvals: [...c.ccb_approvals] }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/members/.test(url)) return json({ members: MEMBERS });
    if (/\/api\/decisions/.test(url)) return json({ decisions: [] });
    if (/\/api\/stakeholders/.test(url)) return json({ stakeholders: [] });
    if (/\/api\/change-requests\?projectId=/.test(url)) return json({ changeRequests: serverRows });
    if (/\/api\/change-requests/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverRows = serverRows.filter((c) => c.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/change-requests/.test(url) && method === "PATCH" && body?.restore) {
      const original = CRS.find((c) => c.id === body.id);
      if (original && !serverRows.some((c) => c.id === original.id)) serverRows = [...serverRows, { ...original, ccb_approvals: [] }];
      return json({ ok: true });
    }
    if (/\/api\/change-requests/.test(url) && method === "PATCH" && body?.ccbSignOff) {
      serverRows = serverRows.map((c) => (c.id === body.id ? { ...c, ccb_approvals: [...c.ccb_approvals, { email: "owner@example.com", approved_at: "2026-11-26T00:00:00Z" }] } : c));
      return json({ changeRequest: serverRows.find((c) => c.id === body.id) });
    }
    if (/\/api\/change-requests/.test(url) && method === "PATCH") {
      serverRows = serverRows.map((c) => (c.id === body.id ? {
        ...c,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...("description" in body ? { description: body.description } : {}),
        ...("reason" in body ? { reason: body.reason } : {}),
        ...("scheduleImpactDays" in body ? { schedule_impact_days: body.scheduleImpactDays } : {}),
        ...("budgetImpact" in body ? { budget_impact: body.budgetImpact } : {}),
        ...("requestedBy" in body ? { requested_by: body.requestedBy } : {}),
        ...("decidedBy" in body ? { decided_by: body.decidedBy } : {}),
      } : c));
      return json({ changeRequest: serverRows.find((c) => c.id === body.id) });
    }
    if (/\/api\/change-requests/.test(url) && method === "POST") {
      const created = cr(`new${serverRows.length + 1}`, body?.title ?? "New request", {
        status: "proposed", description: body?.description ?? null, reason: body?.reason ?? null,
        schedule_impact_days: body?.scheduleImpactDays ?? null, budget_impact: body?.budgetImpact ?? null,
        requested_by: body?.requestedBy ?? null,
      });
      serverRows = [created, ...serverRows];
      return json({ changeRequest: created });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=decisions"]}>
        <ConfirmProvider>
          <Routes>
            <Route path="/app/projects/:id" element={<ProjectHome />} />
          </Routes>
        </ConfirmProvider>
      </MemoryRouter>,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  const toggle = [...host.querySelectorAll("button")].find((b) => b.textContent === "Change requests");
  await click(toggle);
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

describe("ChangeRequestsTab (v193 panel template)", () => {
  it("leads with the honest headline over three summary cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("3 change requests, 1 proposed");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 awaiting a decision");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 approved");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 implemented");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("Proposed") && t?.includes("1"))).toBe(true);
    expect(stats.some((t) => t?.includes("Approved") && t?.includes("1"))).toBe(true);
    expect(stats.some((t) => t?.includes("Implemented") && t?.includes("1"))).toBe(true);
  });

  it("filters the one list by chip and by search", async () => {
    await mount();
    expect(rowTitles()).toEqual(["Add SSO login", "Extend the pilot by a month", "Swap the reporting library"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    const approvedChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Approved");
    await click(approvedChip);
    expect(approvedChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Extend the pilot by a month"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "reporting");
    expect(rowTitles()).toEqual(["Swap the reporting library"]);
  });

  it("status saves at once; clearing requested-by and the schedule impact send explicit nulls", async () => {
    await mount();
    const statusField = fieldByLabel("Status");
    await click(statusField?.querySelector(".tk-action"));
    const statusSelect = fieldByLabel("Status")!.querySelector<HTMLSelectElement>('select[aria-label="Status"]')!;
    await setValue(statusSelect, "implemented");
    expect(requests.some((r) => r.method === "PATCH" && r.body?.id === "c1" && r.body?.status === "implemented")).toBe(true);

    requests = [];
    const reqField = fieldByLabel("Requested by");
    expect(reqField?.textContent).toContain("Dana");
    await click(reqField?.querySelector(".tk-action"));
    const reqInput = fieldByLabel("Requested by")!.querySelector<HTMLInputElement>('input[aria-label="Requested by"]')!;
    await setValue(reqInput, "");
    await click([...fieldByLabel("Requested by")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const reqPatch = requests.find((r) => r.method === "PATCH" && "requestedBy" in (r.body ?? {}));
    expect(reqPatch?.body).toMatchObject({ id: "c1", requestedBy: null });

    requests = [];
    const schedField = fieldByLabel("Schedule impact");
    expect(schedField?.textContent).toContain("+5d");
    await click(schedField?.querySelector(".tk-action"));
    const schedInput = fieldByLabel("Schedule impact")!.querySelector<HTMLInputElement>('input[aria-label="Schedule impact (days)"]')!;
    await setValue(schedInput, "");
    await click([...fieldByLabel("Schedule impact")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const schedPatch = requests.find((r) => r.method === "PATCH" && "scheduleImpactDays" in (r.body ?? {}));
    expect(schedPatch?.body).toMatchObject({ id: "c1", scheduleImpactDays: null });
  });

  it("CCB sign-off lives in the panel and signs through the API", async () => {
    await mount();
    const ccbField = fieldByLabel("Change control board");
    expect(ccbField?.textContent).toContain("0 of 1 signed");
    await click([...ccbField!.querySelectorAll("button")].find((b) => b.textContent === "Sign off"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.ccbSignOff && r.body?.id === "c1")).toBe(true);
    expect(fieldByLabel("Change control board")?.textContent).toContain("1 of 1 signed");
  });

  it("delete offers the 10-second Undo and Undo restores", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(requests.some((r) => r.method === "DELETE" && r.url.includes("id=c1"))).toBe(true);
    const bar = host.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("“Add SSO login” is in Trash.");
    expect(rowTitles()).not.toContain("Add SSO login");
    await click(bar?.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore && r.body?.id === "c1")).toBe(true);
  });
});
