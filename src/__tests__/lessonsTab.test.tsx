// @vitest-environment jsdom
//
// v194 (Noon Phase 5, register 7): the rebuilt LessonsLearnedTab.
// Mounts the real ProjectHome on the report tab, switches to the
// Lessons learned view, and pins the phase's contract: the honest
// headline over three summary cards (new for this tab), search +
// filter chips over ONE list, the detail panel's correction path
// (category saves at once; the action-item follow-up toggles; details
// and owner clear with an explicit null now that lessons.mts is
// set-or-clear for them), and Delete with its 10-second Undo
// (restoreLesson is new in the client; the server's restore branch
// already existed). Class assertions use the SHARED tk-* contract
// the Tasks tab ships (the v188.1 lesson).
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

const lesson = (id: string, summary: string, extra: Record<string, unknown> = {}): Record<string, any> => ({
  id, summary, category: "went_well", details: null, owner_name: null, status: "open",
  created_at: "2026-11-20T00:00:00Z", updated_at: "2026-11-20T00:00:00Z", ...extra,
});

const LESSONS: Record<string, any>[] = [
  lesson("l1", "Daily standups kept the vendor honest", { details: "Fifteen minutes, same time.", owner_name: "Sam" }),
  lesson("l2", "Kickoff slipped a week", { category: "went_poorly" }),
  lesson("l3", "Book the venue before announcing dates", { category: "action_item" }),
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
  let serverRows: Record<string, any>[] = LESSONS.map((l) => ({ ...l }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/lessons\?projectId=/.test(url)) return json({ lessons: serverRows });
    if (/\/api\/lessons/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverRows = serverRows.filter((l) => l.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/lessons/.test(url) && method === "PATCH" && body?.restore) {
      const original = LESSONS.find((l) => l.id === body.id);
      if (original && !serverRows.some((l) => l.id === original.id)) serverRows = [...serverRows, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/lessons/.test(url) && method === "PATCH") {
      serverRows = serverRows.map((l) => (l.id === body.id ? {
        ...l,
        ...(body.summary !== undefined ? { summary: body.summary } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...("details" in body ? { details: body.details } : {}),
        ...("ownerName" in body ? { owner_name: body.ownerName } : {}),
      } : l));
      return json({ lesson: serverRows.find((l) => l.id === body.id) });
    }
    if (/\/api\/lessons/.test(url) && method === "POST") {
      const created: Record<string, any> = lesson(`new${serverRows.length + 1}`, body?.summary ?? "New lesson", {
        category: body?.category ?? "went_well", details: body?.details ?? null, owner_name: body?.ownerName ?? null,
      });
      serverRows = [created, ...serverRows];
      return json({ lesson: created });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=report"]}>
        <ConfirmProvider>
          <Routes>
            <Route path="/app/projects/:id" element={<ProjectHome />} />
          </Routes>
        </ConfirmProvider>
      </MemoryRouter>,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  const toggle = [...host.querySelectorAll("button")].find((b) => b.textContent === "Lessons learned");
  await click(toggle);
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

describe("LessonsLearnedTab (v194 panel template)", () => {
  it("leads with the honest headline over three summary cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("3 lessons, 1 to follow up");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 went well");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 went poorly");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 action item");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("Went well") && t?.includes("1"))).toBe(true);
    expect(stats.some((t) => t?.includes("Went poorly") && t?.includes("1"))).toBe(true);
    expect(stats.some((t) => t?.includes("Action items") && t?.includes("1"))).toBe(true);
  });

  it("filters the one list by chip and by search", async () => {
    await mount();
    expect(rowTitles()).toEqual(["Daily standups kept the vendor honest", "Kickoff slipped a week", "Book the venue before announcing dates"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    const poorlyChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Went poorly");
    await click(poorlyChip);
    expect(poorlyChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Kickoff slipped a week"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "venue");
    expect(rowTitles()).toEqual(["Book the venue before announcing dates"]);
  });

  it("category saves at once; clearing the owner sends an explicit null", async () => {
    await mount();
    const catField = fieldByLabel("Category");
    await click(catField?.querySelector(".tk-action"));
    const catSelect = fieldByLabel("Category")!.querySelector<HTMLSelectElement>('select[aria-label="Category"]')!;
    await setValue(catSelect, "went_poorly");
    expect(requests.some((r) => r.method === "PATCH" && r.body?.id === "l1" && r.body?.category === "went_poorly")).toBe(true);

    requests = [];
    const ownerField = fieldByLabel("Owner");
    expect(ownerField?.textContent).toContain("Sam");
    await click(ownerField?.querySelector(".tk-action"));
    const ownerInput = fieldByLabel("Owner")!.querySelector<HTMLInputElement>('input[aria-label="Owner"]')!;
    await setValue(ownerInput, "");
    await click([...fieldByLabel("Owner")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const ownerPatch = requests.find((r) => r.method === "PATCH" && "ownerName" in (r.body ?? {}));
    expect(ownerPatch?.body).toMatchObject({ id: "l1", ownerName: null });
  });

  it("the action-item follow-up toggles done from the panel", async () => {
    await mount();
    const actionRow = rows().find((r) => r.textContent?.includes("Book the venue"));
    await click(actionRow?.querySelector(".tk-row-title"));
    const followField = fieldByLabel("Follow-up");
    expect(followField?.textContent).toContain("Still open");
    await click([...followField!.querySelectorAll("button")].find((b) => b.textContent === "Mark done"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.id === "l3" && r.body?.status === "done")).toBe(true);
    expect(fieldByLabel("Follow-up")?.textContent).toContain("Done");
  });

  it("delete offers the 10-second Undo and Undo restores", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(requests.some((r) => r.method === "DELETE" && r.url.includes("id=l1"))).toBe(true);
    const bar = host.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("“Daily standups kept the vendor honest” is in Trash.");
    expect(rowTitles()).not.toContain("Daily standups kept the vendor honest");
    await click(bar?.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore && r.body?.id === "l1")).toBe(true);
  });
});
