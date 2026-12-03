// @vitest-environment jsdom
//
// v195 (Phase 5): Stakeholders on the panel template. Mounts the real
// ProjectHome on the stakeholders tab and pins the phase's contract: the
// honest headline over the three kept summary cards, search + filter
// chips over ONE list, the power / interest grid as the second view, the
// detail panel's correction path (power / interest / contact save at
// once; role, email, phone and notes editable and clearable -- role and
// email needed the stakeholders function's set-or-clear fix), and Delete
// with its 10-second Undo (the server's restore branch already existed;
// api.restoreStakeholder already existed too). Class assertions use the
// SHARED tk-* contract the Tasks tab ships (the v188.1 lesson).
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

const PEOPLE: Record<string, any>[] = [
  {
    id: "sh-1", name: "Pat Sponsor", email: "pat@example.com", role: "Sponsor",
    phone: null, power_level: "high", interest_level: "high",
    preferred_contact: "email", notes: "Cares about the launch date.",
    decisions_sent: 2, decisions_resolved: 1,
  },
  {
    id: "sh-2", name: "Sam Vendor", email: null, role: null,
    phone: null, power_level: null, interest_level: null,
    preferred_contact: null, notes: null,
    decisions_sent: 0, decisions_resolved: 0,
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
  let serverRows: Record<string, any>[] = PEOPLE.map((p) => ({ ...p }));
  vi.stubGlobal("fetch", vi.fn((input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } }));
    if (/\/api\/project\?id=/.test(url)) return json({ project });
    if (/\/api\/stakeholders\?projectId=/.test(url)) return json({ stakeholders: serverRows });
    if (/\/api\/stakeholders/.test(url) && method === "DELETE") {
      const id = new URLSearchParams(url.split("?")[1]).get("id");
      serverRows = serverRows.filter((s) => s.id !== id);
      return json({ ok: true });
    }
    if (/\/api\/stakeholders/.test(url) && method === "PATCH" && body?.restore) {
      const original = PEOPLE.find((s) => s.id === body.id);
      if (original && !serverRows.some((s) => s.id === original.id)) serverRows = [...serverRows, { ...original }];
      return json({ ok: true });
    }
    if (/\/api\/stakeholders/.test(url) && method === "PATCH") {
      serverRows = serverRows.map((s) => (s.id === body.id ? {
        ...s,
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...("role" in body ? { role: body.role } : {}),
        ...("email" in body ? { email: body.email } : {}),
        ...("phone" in body ? { phone: body.phone || null } : {}),
        ...("powerLevel" in body ? { power_level: body.powerLevel || null } : {}),
        ...("interestLevel" in body ? { interest_level: body.interestLevel || null } : {}),
        ...("preferredContact" in body ? { preferred_contact: body.preferredContact || null } : {}),
        ...("notes" in body ? { notes: body.notes || null } : {}),
      } : s));
      return json({ stakeholder: serverRows.find((s) => s.id === body.id) });
    }
    if (/\/api\/stakeholders/.test(url) && method === "POST") {
      const created: Record<string, any> = {
        id: `new${serverRows.length + 1}`, name: body?.name ?? "New person", email: body?.email ?? null,
        role: body?.role ?? null, phone: body?.phone ?? null,
        power_level: body?.powerLevel ?? null, interest_level: body?.interestLevel ?? null,
        preferred_contact: null, notes: null, decisions_sent: 0, decisions_resolved: 0,
      };
      serverRows = [created, ...serverRows];
      return json({ stakeholder: created });
    }
    return new Promise(() => {});
  }));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/projects/p1?tab=stakeholders"]}>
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

describe("StakeholdersTab (v195 panel template)", () => {
  it("leads with the honest headline over the three kept summary cards", async () => {
    await mount();
    expect(host.querySelector(".tk-headline")?.textContent).toBe("2 stakeholders, 1 high power");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 high power");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 decision awaiting a response");
    expect(host.querySelector(".tk-sub")?.textContent).toContain("1 not rated yet");
    const stats = [...host.querySelectorAll(".layer-stat")].map((c) => c.textContent);
    expect(stats.some((t) => t?.includes("People") && t?.includes("2"))).toBe(true);
    expect(stats.some((t) => t?.includes("High power") && t?.includes("Keep these closest"))).toBe(true);
    expect(stats.some((t) => t?.includes("Awaiting response") && t?.includes("1"))).toBe(true);
  });

  it("filters the one list by chip and by search, with the shared classes", async () => {
    await mount();
    expect(rowTitles()).toEqual(["Pat Sponsor", "Sam Vendor"]);
    expect(rows()[0].className).toContain("tk-row-selected");
    const highChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "High power");
    await click(highChip);
    expect(highChip?.className).toContain("on");
    expect(rowTitles()).toEqual(["Pat Sponsor"]);
    const allChip = [...host.querySelectorAll(".tk-chip")].find((c) => c.textContent === "All");
    await click(allChip);
    const search = host.querySelector<HTMLInputElement>(".tk-search")!;
    await setValue(search, "vendor");
    expect(rowTitles()).toEqual(["Sam Vendor"]);
  });

  it("saves power from the panel select at once, and clears it back to Not set", async () => {
    await mount();
    const powerSelect = fieldByLabel("Power")!.querySelector<HTMLSelectElement>('select[aria-label="Power"]')!;
    await setValue(powerSelect, "low");
    expect(requests.some((r) => r.method === "PATCH" && r.body?.id === "sh-1" && r.body?.powerLevel === "low")).toBe(true);
    requests = [];
    const powerSelect2 = fieldByLabel("Power")!.querySelector<HTMLSelectElement>('select[aria-label="Power"]')!;
    await setValue(powerSelect2, "");
    expect(requests.some((r) => r.method === "PATCH" && r.body?.id === "sh-1" && r.body?.powerLevel === "")).toBe(true);
  });

  it("clears the role from its panel editor, sending an explicit null", async () => {
    await mount();
    const roleField = fieldByLabel("Role");
    expect(roleField?.textContent).toContain("Sponsor");
    await click(roleField?.querySelector(".tk-action"));
    const input = fieldByLabel("Role")!.querySelector<HTMLInputElement>("input")!;
    await setValue(input, "");
    await click([...fieldByLabel("Role")!.querySelectorAll("button")].find((b) => b.textContent === "Save"));
    const patch = requests.find((r) => r.method === "PATCH" && "role" in (r.body ?? {}));
    expect(patch?.body).toMatchObject({ id: "sh-1", role: null });
  });

  it("keeps the email note behind the help circle, not under the field (v195.1)", async () => {
    await mount();
    expect(host.textContent).not.toContain("Adding an email does not send anything");
    const helpBtn = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Help: Email");
    expect(helpBtn).toBeTruthy();
    await click(helpBtn);
    expect(host.textContent).toContain("Adding an email does not send anything");
    expect(host.textContent).toContain("Invites go out only when you choose Send invite.");
  });

  it("deletes with the Undo bar and restores on Undo", async () => {
    await mount();
    await click(host.querySelector(".tk-delete"));
    expect(host.querySelector(".tk-undo")?.textContent).toContain("“Pat Sponsor” is in Trash.");
    await click(host.querySelector(".tk-undo-btn"));
    expect(requests.some((r) => r.method === "PATCH" && r.body?.restore === true && r.body?.id === "sh-1")).toBe(true);
  });
});
