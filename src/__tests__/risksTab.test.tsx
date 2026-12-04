// @vitest-environment jsdom
//
// v188 (Noon Phase 5, register 1): the rebuilt Risks tab. Mounts the real
// ProjectHome on the risks tab with fetch-stubbed data and pins the
// phase's contract: the honest headline over the existing stat cards,
// search + filter chips over ONE list (the old duplicated "Needs a
// look" list is a chip now), the detail panel's correction path
// (rating pair, clearable mitigation / owner), clickable matrix chips,
// and Delete with its 10-second Undo.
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

const risk = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id, title, description: null, probability: "medium", impact: "medium",
  probability_score: null, impact_score: null, mitigation: null, owner_name: null,
  status: "open", created_at: "2026-11-20T00:00:00Z", updated_at: "2026-11-20T00:00:00Z",
  resolved_at: null, ...extra,
});

const RISKS = [
  risk("r1", "Vendor slips the launch", {
    description: "The vendor has missed two dates.",
    probability: "high", impact: "high", probability_score: 5, impact_score: 5,
    mitigation: "Weekly check-ins", owner_name: "Sam",
  }),
  risk("r2", "Permit office backlog", { probability: "high", impact: "medium" }),
  risk("r3", "Old resolved risk", {
    probability: "low", impact: "low", probability_score: 1, impact_score: 2,
    status: "resolved", owner_name: "Sam",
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
  let serverRisks = RISKS.map((r) => ({ ...r }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/risks\?projectId=/.test(url)) return json({ risks: serverRisks });
    if (/\/api\/tasks\?projectId=/.test(url)) return json({ tasks: [] });
    if (/\/api\/raid-task-links/.test(url)) return json({ riskLinks: [], issueLinks: [] });
    if (/\/api\/risks/.test(url) && method === "POST") {
      const created = risk(`new${serverRisks.length + 1}`, body?.title ?? "New risk", {
        probability_score: body?.probabilityScore ?? null,
        impact_score: body?.impactScore ?? null,
      });
      serverRisks = [created, ...serverRisks];
      return json({ risk: created });
    }
    if (/\/api\/risks/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverRisks = serverRisks.filter((r) => r.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/risks/.test(url) && method === "PATCH" && body?.restore) {
      const original = RISKS.find((r) => r.id === body.id);
      if (original && !serverRisks.some((r) => r.id === original.id)) serverRisks = [...serverRisks, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/risks/.test(url) && method === "PATCH") {
      serverRisks = serverRisks.map((r) => (r.id === body.id ? {
        ...r,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...("description" in body ? { description: body.description } : {}),
        ...("mitigation" in body ? { mitigation: body.mitigation } : {}),
        ...("ownerName" in body ? { owner_name: body.ownerName } : {}),
        ...("probabilityScore" in body ? { probability_score: body.probabilityScore } : {}),
        ...("impactScore" in body ? { impact_score: body.impactScore } : {}),
      } : r));
      return json({ risk: serverRisks.find((r) => r.id === body.id) });
    }
    if (/\/api\/issues/.test(url) && method === "POST") return json({ issue: { id: "i1" } });
    if (/\/api\/issues/.test(url)) return json({ ok: true });
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=risks"]}>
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
  expect(el).toBeTruthy();
  await act(async () => { (el as HTMLElement).click(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}
function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}
async function typeInto(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  await act(async () => { setValue(el, value); });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}
const patchBodies = () => requests.filter((r) => r.method === "PATCH" && /\/api\/risks/.test(r.url)).map((r) => r.body);
function fieldByLabel(label: string) {
  const el = [...host.querySelectorAll(".tk-field-lab")].find((n) => n.textContent === label);
  return el?.closest(".tk-field") as HTMLElement | null;
}

describe("Risks tab (v188)", () => {
  it("leads with the honest headline over the register's stat cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("3 risks, 1 high exposure");
    expect(host.querySelector(".tk-sub")?.textContent).toBe("2 open · 1 resolved · 1 not scored yet · 1 without an owner");
    const cards = [...host.querySelectorAll(".layer-stat")].map((c) => ({
      label: c.querySelector(".layer-stat-label")?.textContent,
      value: c.querySelector(".layer-stat-value")?.textContent,
    }));
    expect(cards).toContainEqual({ label: "Open", value: "2" });
    expect(cards).toContainEqual({ label: "High exposure", value: "1" });
    expect(cards).toContainEqual({ label: "Resolved", value: "1" });
    expect(cards).toContainEqual({ label: "Needs a look", value: "2" });
    // One list only: no duplicated "Needs a look" group above the register.
    expect(host.textContent).not.toContain("Full register");
    // v202 (collapse pattern): the default browse is sectioned. Both
    // open risks need a look (one is high exposure, one is unscored
    // with no owner), so they show under "Needs a look" with its red
    // high-exposure badge; the resolved risk folds behind its header.
    expect(rowTitles()).toEqual(["Vendor slips the launch", "Permit office backlog"]);
    const needHead = [...host.querySelectorAll(".tk-sec-head")].find((h) => h.textContent?.includes("Needs a look"));
    expect(needHead?.querySelector(".tk-sec-attn")?.textContent).toBe("1");
    const resolvedHead = [...host.querySelectorAll(".tk-sec-head")].find((h) => h.textContent?.includes("Resolved"));
    expect(resolvedHead?.querySelector(".tk-sec-count")?.textContent).toBe("1");
    await click(resolvedHead);
    expect(rowTitles()).toHaveLength(3);
    expect(window.localStorage.getItem("tasketra:layer:risks-resolved")).toBe("1");
  });

  it("filters the one list by chip and by search", async () => {
    await mount();
    const highChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "High exposure");
    await click(highChip);
    // The shared frame contract: the active chip carries the "on" class
    // and the selected row carries tk-row-selected (v188.1 regression
    // guard — invented class names render as raw browser boxes).
    expect(highChip?.className).toContain("on");
    expect(rows()[0]?.className).toContain("tk-row-selected");
    expect(rowTitles()).toEqual(["Vendor slips the launch"]);
    await click([...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Resolved"));
    expect(rowTitles()).toEqual(["Old resolved risk"]);
    await click([...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All"));
    await typeInto(host.querySelector(".tk-search") as HTMLInputElement, "permit");
    expect(rowTitles()).toEqual(["Permit office backlog"]);
  });

  it("saves a rating from the panel as a score pair", async () => {
    await mount();
    const rating = fieldByLabel("Rating");
    expect(rating?.textContent).toContain("High exposure · P5 · I5 · Score 25");
    await click(rating?.querySelector(".tk-action"));
    const selects = rating!.querySelectorAll("select");
    await typeInto(selects[0] as HTMLSelectElement, "2");
    await click([...rating!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = patchBodies().find((b) => b.id === "r1");
    expect(patch?.probabilityScore).toBe(2);
    expect(patch?.impactScore).toBe(5);
  });

  it("clears mitigation and owner from the panel (explicit nulls)", async () => {
    await mount();
    const mit = fieldByLabel("Mitigation plan");
    await click(mit?.querySelector(".tk-action"));
    await typeInto(mit!.querySelector("textarea") as HTMLTextAreaElement, "");
    await click([...mit!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    expect(patchBodies().find((b) => b.id === "r1")?.mitigation).toBeNull();

    const ownerField = fieldByLabel("Owner");
    await click(ownerField?.querySelector(".tk-action"));
    await typeInto(ownerField!.querySelector("input") as HTMLInputElement, "");
    await click([...ownerField!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patches = patchBodies().filter((b) => b.id === "r1");
    expect(patches[patches.length - 1]?.ownerName).toBeNull();
  });

  it("deletes with the 10-second Undo bar and restores on Undo", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(requests.some((r) => r.method === "DELETE" && /\/api\/risks/.test(r.url))).toBe(true);
    const bar = host.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("Vendor slips the launch");
    await click(bar?.querySelector(".tk-undo-btn"));
    expect(patchBodies().some((b) => b.restore === true && b.id === "r1")).toBe(true);
    expect(rowTitles()).toContain("Vendor slips the launch");
  });

  it("matrix chips are buttons that open the risk in the panel", async () => {
    await mount();
    await click([...host.querySelectorAll(".tk-seg button")].find((b) => b.textContent === "Matrix"));
    const chipBtn = [...host.querySelectorAll("button.risk-matrix-chip-btn")]
      .find((c) => c.getAttribute("title") === "Permit office backlog");
    expect(chipBtn).toBeTruthy();
    await click(chipBtn);
    expect(host.querySelector(".tk-detail-title")?.textContent).toContain("Permit office backlog");
    expect(fieldByLabel("Rating")?.textContent).toContain("P High · I Medium");
  });
});
