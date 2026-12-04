// @vitest-environment jsdom
//
// v190 (Noon Phase 5, register 3): the rebuilt Issues tab. Mounts the
// real ProjectHome on the issues tab with fetch-stubbed data and pins
// the phase's contract: the honest headline over the existing stat
// cards, search + filter chips over ONE list beside the drag-and-drop
// board, the detail panel's correction path (status and severity save
// at once; description, owner, and resolution clear with an explicit
// null now that issues.mts is set-or-clear for them), Blocks tasks, and
// Delete with its 10-second Undo. Class assertions use the SHARED tk-*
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
  id: "p1", name: "Portal", description: "A project", is_owner: true,
  size: "standard", approach: "hybrid", show_all_tabs: true, stage: "plan",
  created_at: "2026-09-01T00:00:00Z",
};

type Req = { method: string; url: string; body: any };
let requests: Req[] = [];

const issue = (id: string, title: string, extra: Record<string, unknown> = {}): Record<string, any> => ({
  id, title, description: null, severity: "medium", status: "open", owner_name: null,
  resolution: null, created_at: "2026-11-20T00:00:00Z", updated_at: "2026-11-20T00:00:00Z",
  resolved_at: null, ...extra,
});

const ISSUES = [
  issue("i1", "Vendor portal is down", {
    description: "Nobody can submit invoices.", severity: "high", owner_name: "Sam",
  }),
  issue("i2", "Signage approval drifting", { severity: "low", status: "in_progress" }),
  issue("i3", "Badge printer jam", {
    status: "resolved", resolution: "Replaced the feed roller.",
    resolved_at: "2026-11-25T00:00:00Z",
  }),
];

const TASKS = [
  { id: "t1", title: "Launch the portal", status: "in_progress" },
  { id: "t2", title: "Print the badges", status: "not_started" },
];
const ISSUE_LINKS = [
  { id: "l1", issue_id: "i1", task_id: "t1", issue_title: "Vendor portal is down", task_title: "Launch the portal" },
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
  let serverIssues = ISSUES.map((i) => ({ ...i }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/issues\?projectId=/.test(url)) return json({ issues: serverIssues });
    if (/\/api\/tasks\?projectId=/.test(url)) return json({ tasks: TASKS });
    if (/\/api\/raid-task-links/.test(url)) return json({ riskLinks: [], issueLinks: ISSUE_LINKS });
    if (/\/api\/issues/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverIssues = serverIssues.filter((i) => i.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/issues/.test(url) && method === "PATCH" && body?.restore) {
      const original = ISSUES.find((i) => i.id === body.id);
      if (original && !serverIssues.some((i) => i.id === original.id)) serverIssues = [...serverIssues, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/issues/.test(url) && method === "PATCH") {
      serverIssues = serverIssues.map((i) => (i.id === body.id ? {
        ...i,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.severity !== undefined ? { severity: body.severity } : {}),
        ...("description" in body ? { description: body.description } : {}),
        ...("ownerName" in body ? { owner_name: body.ownerName } : {}),
        ...("resolution" in body ? { resolution: body.resolution } : {}),
      } : i));
      return json({ issue: serverIssues.find((i) => i.id === body.id) });
    }
    if (/\/api\/issues/.test(url) && method === "POST") {
      const created = issue(`new${serverIssues.length + 1}`, body?.title ?? "New issue", {
        severity: body?.severity ?? "medium", status: body?.status ?? "open",
        description: body?.description ?? null, owner_name: body?.ownerName ?? null,
      });
      serverIssues = [created, ...serverIssues];
      return json({ issue: created });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=issues"]}>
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

describe("IssuesTab (v190 panel template)", () => {
  it("leads with the honest headline over the existing stat cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("3 issues, 2 open");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("2 still open");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 high or critical");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 resolved");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("Open") && t?.includes("2"))).toBe(true);
    expect(stats.some((t) => t?.includes("High or critical") && t?.includes("1"))).toBe(true);
    expect(stats.some((t) => t?.includes("Resolved") && t?.includes("1"))).toBe(true);
  });

  it("filters the one list by chip and by search; the board is one click away", async () => {
    await mount();
    // v202 (collapse pattern): the default browse is sectioned. The
    // high-severity issue and the ownerless one sit in "Needs a look"
    // (open); the resolved issue folds behind its section header.
    expect(rowTitles()).toEqual(["Vendor portal is down", "Signage approval drifting"]);
    const needHead = [...host.querySelectorAll(".tk-sec-head")].find((h) => h.textContent?.includes("Needs a look"));
    expect(needHead?.querySelector(".tk-sec-attn")?.textContent).toBe("1");
    const resolvedHead = [...host.querySelectorAll(".tk-sec-head")].find((h) => h.textContent?.includes("Resolved"));
    await click(resolvedHead);
    expect(rowTitles()).toEqual(["Vendor portal is down", "Signage approval drifting", "Badge printer jam"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    expect(rows()[0].textContent).toContain("Blocks 1 task");
    const resolvedChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "Resolved");
    await click(resolvedChip);
    expect(resolvedChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Badge printer jam"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "signage");
    expect(rowTitles()).toEqual(["Signage approval drifting"]);
    await setValue(search, "");
    const boardBtn = [...host.querySelectorAll(".tk-seg button")].find((b) => b.textContent === "Board");
    await click(boardBtn);
    expect(host.querySelectorAll(".kanban-column").length).toBe(3);
    expect(host.textContent).toContain("Vendor portal is down");
  });

  it("status saves at once from the panel; clearing the owner sends an explicit null", async () => {
    await mount();
    const statusField = fieldByLabel("Status");
    await click(statusField?.querySelector(".tk-action"));
    const statusSelect = fieldByLabel("Status")!.querySelector<HTMLSelectElement>('select[aria-label="Status"]')!;
    await setValue(statusSelect, "in_progress");
    const statusPatch = requests.find((r) => r.method === "PATCH" && r.body?.status === "in_progress");
    expect(statusPatch?.body).toMatchObject({ id: "i1", status: "in_progress" });

    requests = [];
    const ownerField = fieldByLabel("Owner");
    expect(ownerField?.textContent).toContain("Sam");
    await click(ownerField?.querySelector(".tk-action"));
    const ownerInput = fieldByLabel("Owner")!.querySelector<HTMLInputElement>('input[aria-label="Owner"]')!;
    await setValue(ownerInput, "");
    await click([...fieldByLabel("Owner")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const ownerPatch = requests.find((r) => r.method === "PATCH" && "ownerName" in (r.body ?? {}));
    expect(ownerPatch?.body).toMatchObject({ id: "i1", ownerName: null });
  });

  it("clearing the description sends an explicit null", async () => {
    await mount();
    const descField = fieldByLabel("Description");
    expect(descField?.textContent).toContain("Nobody can submit invoices.");
    await click(descField?.querySelector(".tk-action"));
    const area = fieldByLabel("Description")!.querySelector<HTMLTextAreaElement>('textarea[aria-label="Description"]')!;
    await setValue(area, "");
    await click([...fieldByLabel("Description")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && "description" in (r.body ?? {}));
    expect(patch?.body).toMatchObject({ id: "i1", description: null });
  });

  it("delete offers the 10-second Undo and Undo restores", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(requests.some((r) => r.method === "DELETE" && r.url.includes("id=i1"))).toBe(true);
    const bar = host.querySelector(".tk-undo");
    expect(bar?.textContent).toContain("“Vendor portal is down” is in Trash.");
    expect(rowTitles()).not.toContain("Vendor portal is down");
    await click(bar?.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore && r.body?.id === "i1")).toBe(true);
  });
});
