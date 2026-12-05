// @vitest-environment jsdom
//
// v189 (Noon Phase 5, register 2): the rebuilt Decisions tab. Mounts the
// real ProjectHome on the decisions tab with fetch-stubbed data and pins
// the phase's contract: the honest headline over the existing stat
// cards, search + filter chips over ONE list (waiting first, decided
// after -- v172's order), the detail panel leading with the wait
// (v160 F-16), per-field editing that saves one field at a time through
// the server's key-presence edit action (a cleared deadline sends an
// explicit null), responses confirmable from the panel, and Delete with
// its 10-second Undo. Class assertions use the SHARED tk-* contract the
// Tasks tab ships (the v188.1 lesson).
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

const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString();
const decision = (id: string, title: string, extra: Record<string, unknown> = {}): Record<string, any> => ({
  id, title, context: null, options: ["Approve", "Reject"], deadline: null,
  public_token: `tok-${id}`, status: "open", created_at: fiveDaysAgo,
  chosen_option: null, responder_name: null, responded_at: null, outcome_confirmed_at: null,
  records: [], recipients: [], owner_stakeholder_id: null, owner: null, ...extra,
});

const DECISIONS = [
  decision("d1", "Approve the charter", {
    context: "The sponsor needs this before Friday.",
    notes: "Sponsor wants this framed as a pilot.",
    deadline: "2026-12-20",
    recipients: [{ id: "s1", name: "Sponsor Sam" }],
    records: [{ id: "rec1", chosen_option: "Approve", responder_name: "Sponsor Sam", responded_at: fiveDaysAgo, confirmed_at: null }],
  }),
  decision("d2", "Pick the venue", {}),
  decision("d3", "Choose the printer", {
    status: "resolved", chosen_option: "Reject", responder_name: "Sponsor Sam",
    notes: "Recorded over the phone — sponsor asked for the paper trail.",
    responded_at: fiveDaysAgo, outcome_confirmed_at: fiveDaysAgo,
    records: [{ id: "rec9", chosen_option: "Reject", responder_name: "Sponsor Sam", responded_at: fiveDaysAgo, confirmed_at: fiveDaysAgo }],
  }),
];

const STAKEHOLDERS = [
  { id: "s1", name: "Sponsor Sam", role: "Approvals", email: null, influence: "high", interest: "high", notes: null },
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
  let serverDecisions = DECISIONS.map((d) => ({ ...d }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/decisions\?projectId=/.test(url)) return json({ decisions: serverDecisions });
    if (/\/api\/stakeholders\?projectId=/.test(url)) return json({ stakeholders: STAKEHOLDERS });
    if (/\/api\/decisions/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverDecisions = serverDecisions.filter((d) => d.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/decisions/.test(url) && method === "PATCH" && body?.restore) {
      const original = DECISIONS.find((d) => d.id === body.id);
      if (original && !serverDecisions.some((d) => d.id === original.id)) serverDecisions = [...serverDecisions, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/decisions/.test(url) && method === "PATCH" && body?.action === "confirm") {
      serverDecisions = serverDecisions.map((d) => (d.id === body.id
        ? { ...d, status: "resolved", chosen_option: "Approve", responder_name: "Sponsor Sam", outcome_confirmed_at: new Date().toISOString() }
        : d));
      return json({ ok: true });
    }
    if (/\/api\/decisions/.test(url) && method === "PATCH" && body?.action === "edit") {
      serverDecisions = serverDecisions.map((d) => (d.id === body.id ? {
        ...d,
        ...("title" in body ? { title: body.title } : {}),
        ...("context" in body ? { context: body.context } : {}),
        ...("options" in body ? { options: body.options } : {}),
        ...("deadline" in body ? { deadline: body.deadline } : {}),
        ...("ownerStakeholderId" in body ? { owner_stakeholder_id: body.ownerStakeholderId } : {}),
      } : d));
      return json({ ok: true });
    }
    if (/\/api\/decisions/.test(url) && method === "PATCH" && body?.action === "notes") {
      serverDecisions = serverDecisions.map((d) => (d.id === body.id ? {
        ...d,
        ...("notes" in body ? { notes: body.notes } : {}),
      } : d));
      return json({ ok: true });
    }
    if (/\/api\/decisions/.test(url) && method === "PATCH") return json({ ok: true });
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
async function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("DecisionsTab (v189 panel template)", () => {
  it("leads with the honest headline over the existing stat cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("3 decisions, 2 waiting");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("2 awaiting a response");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 decided");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("the oldest has waited 5 days");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("Waiting") && t?.includes("2"))).toBe(true);
    expect(stats.some((t) => t?.includes("Decided") && t?.includes("1"))).toBe(true);
  });

  it("one list, waiting first, filtered by chip and search", async () => {
    await mount();
    expect(rowTitles()).toEqual(["Approve the charter", "Pick the venue", "Choose the printer"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    const decidedChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Decided");
    await click(decidedChip);
    expect(decidedChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Choose the printer"]);
    expect(host.querySelector(".tk-detail")?.textContent).toContain("Decided:");
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "venue");
    expect(rowTitles()).toEqual(["Pick the venue"]);
  });

  it("v205: rows use the standard register layout -- meta under the title inside tk-row-main, pill outside it", async () => {
    await mount();
    expect(rows().length).toBe(3);
    for (const row of rows()) {
      const main = row.querySelector(".tk-row-main");
      expect(main).not.toBeNull();
      expect(main!.querySelector(".tk-row-title")).not.toBeNull();
      expect(main!.querySelector(".tk-row-meta")).not.toBeNull();
      // The status pill is the row's right-hand element, never inside main.
      expect(main!.querySelector(".pill")).toBeNull();
      expect(row.querySelector(":scope > .pill")).not.toBeNull();
    }
    expect(rows()[0].querySelector(".tk-row-meta")?.textContent).toContain("Waiting on");
  });

  it("the panel leads with the wait, and a response confirms from the panel", async () => {
    await mount();
    const panel = host.querySelector(".tk-detail")!;
    const wait = panel.querySelector(".decision-wait")?.textContent ?? "";
    expect(wait).toContain("Waiting on");
    expect(wait).toContain("Sponsor Sam");
    expect(wait).toContain("waiting 5 days");
    expect(wait).toContain("Needed by");
    expect(panel.querySelector(".decision-actions .btn-primary")?.textContent).toBe("Copy link");
    const confirmBtn = [...panel.querySelectorAll("button")].find((b) => b.textContent === "Confirm as the decision");
    await click(confirmBtn);
    const patch = requests.find((r) => r.method === "PATCH" && r.body?.action === "confirm");
    expect(patch?.body).toMatchObject({ id: "d1", recordId: "rec1" });
  });

  it("per-field save: clearing the deadline sends an explicit null and nothing else", async () => {
    await mount();
    const deadlineField = fieldByLabel("Deadline");
    expect(deadlineField?.textContent).toContain("Dec 20, 2026");
    await click(deadlineField?.querySelector(".tk-action"));
    const editor = fieldByLabel("Deadline")!;
    const dateInput = editor.querySelector<HTMLInputElement>('input[type="date"], input:not([type])')!;
    await setValue(dateInput, "");
    await click([...editor.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && r.body?.action === "edit");
    expect(patch?.body).toEqual({ id: "d1", action: "edit", deadline: null });
  });

  it("private notes: an open decision shows its notes, and saving sends the notes action", async () => {
    await mount();
    const notesField = fieldByLabel("Notes");
    expect(notesField?.textContent).toContain("Sponsor wants this framed as a pilot.");
    expect(notesField?.textContent).toContain("Private — your team only. The approver never sees this.");
    await click(notesField?.querySelector(".tk-action"));
    const editor = fieldByLabel("Notes")!;
    const textarea = editor.querySelector<HTMLTextAreaElement>('textarea[aria-label="Notes (private)"]')!;
    await setValue(textarea, "Sponsor wants this framed as a pilot, not a full rollout.");
    await click([...editor.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && r.body?.action === "notes");
    expect(patch?.body).toEqual({ id: "d1", action: "notes", notes: "Sponsor wants this framed as a pilot, not a full rollout." });
    expect(requests.some((r) => r.method === "PATCH" && r.body?.action === "edit")).toBe(false);
  });

  it("private notes: clearing the notes sends an explicit null", async () => {
    await mount();
    const notesField = fieldByLabel("Notes");
    await click(notesField?.querySelector(".tk-action"));
    const editor = fieldByLabel("Notes")!;
    const textarea = editor.querySelector<HTMLTextAreaElement>('textarea[aria-label="Notes (private)"]')!;
    await setValue(textarea, "");
    await click([...editor.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && r.body?.action === "notes");
    expect(patch?.body).toEqual({ id: "d1", action: "notes", notes: null });
  });

  it("private notes: a decided decision can still take notes", async () => {
    await mount();
    await click(rows()[2].querySelector(".tk-row-title"));
    const notesField = fieldByLabel("Notes");
    expect(notesField?.textContent).toContain("Recorded over the phone");
    await click(notesField?.querySelector(".tk-action"));
    const editor = fieldByLabel("Notes")!;
    const textarea = editor.querySelector<HTMLTextAreaElement>('textarea[aria-label="Notes (private)"]')!;
    await setValue(textarea, "Recorded over the phone — sponsor asked for the paper trail. Follow up in January.");
    await click([...editor.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && r.body?.action === "notes");
    expect(patch?.body).toEqual({ id: "d3", action: "notes", notes: "Recorded over the phone — sponsor asked for the paper trail. Follow up in January." });
  });

  it("delete offers the 10-second Undo and Undo restores", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(requests.some((r) => r.method === "DELETE" && r.url.includes("id=d1"))).toBe(true);
    const bar = host.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("“Approve the charter” is in Trash.");
    expect(rowTitles()).not.toContain("Approve the charter");
    await click(bar?.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore && r.body?.id === "d1")).toBe(true);
  });
});
