// @vitest-environment jsdom
//
// v199 (Phase 5): Meetings on the panel template -- the last register.
// Mounts the real ProjectHome on the meetings tab and pins the phase's
// contract: the honest headline over the two kept summary cards,
// search + action-state chips over ONE list, the detail panel's
// correction path (type saves at once; date, attendees and notes
// editable and clearable -- they needed the meetings function's
// set-or-clear fix), the action items living in the panel (checkbox
// toggle + Send to Tasks carried over verbatim), and Delete with its
// 10-second Undo (the restore client already existed). Class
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

const MEETINGS: Record<string, any>[] = [
  {
    id: "mt-1", title: "Weekly status", meeting_type: "status", meeting_date: "2026-11-20",
    attendees: "Karissa, Steve", notes: "Decided the launch date.",
    action_items: [
      { id: "a1", text: "Send the recap", done: false },
      { id: "a2", text: "Book the room", done: true, taskId: "t-9" },
    ],
    created_by: null, created_at: "2026-11-20T00:00:00Z", updated_at: "2026-11-20T00:00:00Z",
  },
  {
    id: "mt-2", title: "Kickoff", meeting_type: "kickoff", meeting_date: null,
    attendees: null, notes: null, action_items: [],
    created_by: null, created_at: "2026-11-10T00:00:00Z", updated_at: "2026-11-10T00:00:00Z",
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
  let serverRows: Record<string, any>[] = MEETINGS.map((m) => ({ ...m, action_items: m.action_items.map((a: any) => ({ ...a })) }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/meetings\?projectId=/.test(url)) return json({ meetings: serverRows });
    if (/\/api\/meetings/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverRows = serverRows.filter((s) => s.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/meetings/.test(url) && method === "PATCH" && body?.restore) {
      const original = MEETINGS.find((s) => s.id === body.id);
      if (original && !serverRows.some((s) => s.id === original.id)) serverRows = [...serverRows, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/meetings/.test(url) && method === "PATCH") {
      serverRows = serverRows.map((s) => (s.id === body.id ? {
        ...s,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.meetingType !== undefined ? { meeting_type: body.meetingType } : {}),
        ...("meetingDate" in body ? { meeting_date: body.meetingDate } : {}),
        ...("attendees" in body ? { attendees: body.attendees } : {}),
        ...("notes" in body ? { notes: body.notes } : {}),
        ...(body.actionItems !== undefined ? { action_items: body.actionItems } : {}),
      } : s));
      return json({ meeting: serverRows.find((s) => s.id === body.id) });
    }
    if (/\/api\/meetings/.test(url) && method === "POST") {
      const created: Record<string, any> = {
        id: `new${serverRows.length + 1}`, title: body?.title ?? "New meeting",
        meeting_type: body?.meetingType ?? "status", meeting_date: body?.meetingDate ?? null,
        attendees: body?.attendees ?? null, notes: body?.notes ?? null, action_items: [],
        created_by: null, created_at: "2026-11-21T00:00:00Z", updated_at: "2026-11-21T00:00:00Z",
      };
      serverRows = [created, ...serverRows];
      return json({ meeting: created });
    }
    if (/\/api\/tasks/.test(url) && method === "POST") {
      return json({ task: { id: "task-new", title: body?.title ?? "Task" } });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=meetings"]}>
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

describe("MeetingsTab (v199 panel template)", () => {
  it("leads with the honest headline over the two kept summary cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("2 meetings, 1 open action item");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("2 action items in all");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 done");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 sent to Tasks");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("Meetings") && t?.includes("2"))).toBe(true);
    expect(stats.some((t) => t?.includes("Open action items") && t?.includes("1"))).toBe(true);
  });

  it("filters the one list by action-state chip and by search, with the shared classes", async () => {
    await mount();
    expect(rowTitles()).toEqual(["Weekly status", "Kickoff"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    const openChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Open action items");
    await click(openChip);
    expect(openChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Weekly status"]);
    const caughtChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Caught up");
    await click(caughtChip);
    expect(rowTitles()).toEqual(["Kickoff"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "kick");
    expect(rowTitles()).toEqual(["Kickoff"]);
  });

  it("saves the type from the panel select at once", async () => {
    await mount();
    const typeSelect = fieldByLabel("Type")!.querySelector<HTMLSelectElement>("select")!;
    await setValue(typeSelect, "retro");
    expect(requests.some((r) => r.method === "PATCH" && r.body?.id === "mt-1" && r.body?.meetingType === "retro")).toBe(true);
  });

  it("clears the attendees from its panel editor, sending an explicit null", async () => {
    await mount();
    const field = fieldByLabel("Attendees");
    expect(field?.textContent).toContain("Karissa, Steve");
    await click(field?.querySelector(".tk-action"));
    const input = fieldByLabel("Attendees")!.querySelector<HTMLInputElement>("input")!;
    await setValue(input, "");
    await click([...fieldByLabel("Attendees")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && "attendees" in (r.body ?? {}));
    expect(patch?.body).toMatchObject({ id: "mt-1", attendees: null });
  });

  it("toggles an action item from the panel checkbox", async () => {
    await mount();
    const box = host.querySelector<HTMLInputElement>('input[aria-label="Mark done: Send the recap"]')!;
    expect(box.checked).toBe(false);
    await click(box);
    const patch = requests.find((r) => r.method === "PATCH" && Array.isArray(r.body?.actionItems));
    expect(patch?.body?.actionItems?.find((a: any) => a.id === "a1")?.done).toBe(true);
  });

  it("sends an action item to Tasks and marks it sent", async () => {
    await mount();
    const sendBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Send to Tasks");
    await click(sendBtn);
    expect(requests.some((r) => r.method === "POST" && /\/api\/tasks/.test(r.url))).toBe(true);
    const patch = requests.filter((r) => r.method === "PATCH" && Array.isArray(r.body?.actionItems)).pop();
    expect(patch?.body?.actionItems?.find((a: any) => a.id === "a1")?.taskId).toBe("task-new");
  });

  it("keeps the log-meeting form at the standard form width, not stretched full width", async () => {
    await mount();
    // v199.1 gate fix: the Meetings form was the only add form in the
    // app with an inline max-width: none, so it stretched the whole
    // panel and its row fields (the type select, the attendees input)
    // flex-grew comically wide. Without the inline style it takes the
    // shared .stacked-form width every other project form uses.
    const logBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Log meeting");
    const form = logBtn?.closest("form");
    expect(form).toBeTruthy();
    expect(form!.className).toContain("stacked-form");
    expect((form as HTMLFormElement).style.maxWidth).toBe("");
    // v199.2: the form also carries the meeting-form class, whose CSS
    // keeps the row's fields at natural sizes (the type dropdown
    // capped, the date field's calendar button beside its box).
    expect(form!.className).toContain("meeting-form");
  });

  it("deletes with the Undo bar and restores on Undo", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(host.querySelector(".tk-undo")?.textContent).toContain("“Weekly status” is in Trash.");
    await click(host.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore === true && r.body?.id === "mt-1")).toBe(true);
  });
});
