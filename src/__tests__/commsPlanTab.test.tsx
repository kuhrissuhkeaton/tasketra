// @vitest-environment jsdom
//
// v198 (Phase 5): Communication plan on the panel template. Mounts the
// real ProjectHome on the comms tab and pins the phase's contract: the
// honest headline over the two kept summary cards, search + frequency
// chips over ONE list, the detail panel's correction path (frequency
// and channel save at once; topic, owner and notes editable and
// clearable -- owner and notes needed the communications function's
// set-or-clear fix), and Remove with its 10-second Undo (the server's
// restore branch already existed; v198 adds the client call). Class
// assertions use the SHARED tk-* contract the Tasks tab ships (the
// v188.1 lesson). The plan has no status and no board, by design --
// the rebuild invents neither.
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

const PLAN: Record<string, any>[] = [
  {
    id: "c-1", audience: "Executive sponsors", topic: "Status report",
    frequency: "weekly", channel: "email", owner_name: "Karissa", notes: "Send Fridays.",
    created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z",
  },
  {
    id: "c-2", audience: "Project team", topic: "Standup notes",
    frequency: "daily", channel: "chat", owner_name: null, notes: null,
    created_at: "2026-11-02T00:00:00Z", updated_at: "2026-11-02T00:00:00Z",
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
  let serverRows: Record<string, any>[] = PLAN.map((p) => ({ ...p }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/communications\?projectId=/.test(url)) return json({ commPlanItems: serverRows });
    if (/\/api\/communications/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverRows = serverRows.filter((s) => s.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/communications/.test(url) && method === "PATCH" && body?.restore) {
      const original = PLAN.find((s) => s.id === body.id);
      if (original && !serverRows.some((s) => s.id === original.id)) serverRows = [...serverRows, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/communications/.test(url) && method === "PATCH") {
      serverRows = serverRows.map((s) => (s.id === body.id ? {
        ...s,
        ...(body.audience !== undefined ? { audience: body.audience } : {}),
        ...(body.topic !== undefined ? { topic: body.topic } : {}),
        ...(body.frequency !== undefined ? { frequency: body.frequency } : {}),
        ...(body.channel !== undefined ? { channel: body.channel } : {}),
        ...("ownerName" in body ? { owner_name: body.ownerName } : {}),
        ...("notes" in body ? { notes: body.notes } : {}),
      } : s));
      return json({ commPlanItem: serverRows.find((s) => s.id === body.id) });
    }
    if (/\/api\/communications/.test(url) && method === "POST") {
      const created: Record<string, any> = {
        id: `new${serverRows.length + 1}`, audience: body?.audience ?? "New audience",
        topic: body?.topic ?? "Update", frequency: body?.frequency ?? "weekly",
        channel: body?.channel ?? "email", owner_name: body?.ownerName ?? null,
        notes: body?.notes ?? null,
        created_at: "2026-11-03T00:00:00Z", updated_at: "2026-11-03T00:00:00Z",
      };
      serverRows = [created, ...serverRows];
      return json({ commPlanItem: created });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=comms"]}>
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

describe("CommsPlanTab (v198 panel template)", () => {
  it("leads with the honest headline over the two kept summary cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("2 audiences, 2 weekly or more");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 by email");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 by chat");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 without an owner");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("Audiences") && t?.includes("2"))).toBe(true);
    expect(stats.some((t) => t?.includes("Weekly or more") && t?.includes("2"))).toBe(true);
  });

  it("filters the one list by frequency chip and by search, with the shared classes", async () => {
    await mount();
    expect(rowTitles()).toEqual(["Executive sponsors", "Project team"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    const dailyChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Daily");
    await click(dailyChip);
    expect(dailyChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Project team"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "sponsor");
    expect(rowTitles()).toEqual(["Executive sponsors"]);
  });

  it("saves frequency from the panel select at once", async () => {
    await mount();
    const freqSelect = fieldByLabel("Frequency")!.querySelector<HTMLSelectElement>("select")!;
    await setValue(freqSelect, "monthly");
    expect(requests.some((r) => r.method === "PATCH" && r.body?.id === "c-1" && r.body?.frequency === "monthly")).toBe(true);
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
    expect(patch?.body).toMatchObject({ id: "c-1", ownerName: null });
  });

  it("clears the notes from its panel editor, sending an explicit null", async () => {
    await mount();
    const notesField = fieldByLabel("Notes");
    expect(notesField?.textContent).toContain("Send Fridays.");
    await click(notesField?.querySelector(".tk-action"));
    const area = fieldByLabel("Notes")!.querySelector<HTMLTextAreaElement>("textarea")!;
    await setValue(area, "");
    await click([...fieldByLabel("Notes")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && "notes" in (r.body ?? {}));
    expect(patch?.body).toMatchObject({ id: "c-1", notes: null });
  });

  it("removes with the Undo bar and restores on Undo", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(host.querySelector(".tk-undo")?.textContent).toContain("“Executive sponsors: Status report” is in Trash.");
    await click(host.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore === true && r.body?.id === "c-1")).toBe(true);
  });
});
