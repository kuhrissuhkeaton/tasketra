// @vitest-environment jsdom
//
// The new app (src/next): Older records, the read-only home (with CSV
// downloads) for parts of Tasketra the new design retired.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", email: "jordan@example.com", plan: "active" }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = {
  getProject: vi.fn(), listChangeRequests: vi.fn(), listLessons: vi.fn(), listQuality: vi.fn(),
  listProcurement: vi.fn(), listCompliance: vi.fn(), listCommPlan: vi.fn(), getRaci: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import OlderRecords, { OlderRecordsLink } from "../next/pages/OlderRecords";
import { csvCell, csvName, olderSections, toCsv, type OlderData } from "../next/older";
import type { RaciData } from "../lib/api";
import { projectHref } from "../next/project";

const T = "2026-10-12T15:00:00Z";
const quality = (o: any = {}) => ({ id: "q1", title: "Intake form review", description: null, category: "review", status: "in_progress", owner_name: "Jamie", created_at: T, updated_at: T, resolved_at: null, ...o });
const vendor = (o: any = {}) => ({ id: "v1", vendor_name: "Acme Scanning", description: "Scanners", category: "contract", status: "active", owner_name: null, vendor_category: null, vendor_subcategory: null, role: null, cost: 12500, start_date: "2026-11-01", end_date: null, created_at: T, updated_at: T, closed_at: null, ...o });
const change = (o: any = {}) => ({ id: "c1", title: "Add Spanish forms", description: null, reason: "Clients asked", schedule_impact_days: 10, budget_impact: null, status: "proposed", requested_by: "Jamie", decided_by: null, created_at: T, updated_at: T, decided_at: null, ccb_approvals: [{ email: "ann@example.com", approved_at: T }, { email: "bo@example.com", approved_at: T }], ...o });
const raci: RaciData = {
  rows: [{ id: "r1", type: "phase", title: "Design", start_date: null, end_date: null }, { id: "r2", type: "phase", title: "Unassigned phase", start_date: null, end_date: null }],
  people: [{ key: "t:1", name: "Jamie", role: "Lead" }, { key: "t:2", name: "Sam", role: null }, { key: "t:3", name: "Nobody", role: null }],
  assignments: [{ itemId: "r1", personKey: "t:1", role: "AR" }, { itemId: "r1", personKey: "t:2", role: "I" }],
};
const none: OlderData = { changes: [], lessons: [], quality: [], procurement: [], compliance: [], comms: [], raci: null };

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  sessionStorage.clear();
  mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case System", can_manage: true } });
  mocks.listChangeRequests.mockResolvedValue({ changeRequests: [] });
  mocks.listLessons.mockResolvedValue({ lessons: [] });
  mocks.listQuality.mockResolvedValue({ qualityItems: [] });
  mocks.listProcurement.mockResolvedValue({ procurementItems: [] });
  mocks.listCompliance.mockResolvedValue({ complianceItems: [] });
  mocks.listCommPlan.mockResolvedValue({ commPlanItems: [] });
  mocks.getRaci.mockResolvedValue({ rows: [], people: [], assignments: [] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function settle() { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); }
async function render(el: React.ReactNode, at = "/projects/p1/older") {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[at]}><Routes><Route path="/projects/:id/older" element={el} /><Route path="/projects/:id" element={el} /></Routes></MemoryRouter>);
  });
  await settle();
}
const text = () => container.textContent ?? "";

describe("older records helpers", () => {
  it("shows only areas with records, in a fixed order, in plain words", () => {
    const s = olderSections({ ...none, quality: [quality()], procurement: [vendor()], raci });
    expect(s.map((x) => x.title)).toEqual(["Roles (RACI)", "Quality checks", "Vendors and purchases"]);
    const q = s[1];
    expect(q.columns.map((c) => c.get(q.rows[0]))).toEqual(["Intake form review", "Review", "Being checked", "Jamie", "", "Oct 12, 2026"]);
    const v = s[2];
    expect(v.columns.find((c) => c.label === "Cost")!.get(v.rows[0])).toBe("$12,500");
    expect(v.columns.find((c) => c.label === "Kind")!.get(v.rows[0])).toBe("Contract");
    expect(olderSections(none)).toEqual([]);
  });

  it("lays out RACI as a grid of people who have roles, with roles spelled out", () => {
    const [r] = olderSections({ ...none, raci });
    expect(r.columns.map((c) => c.label)).toEqual(["Work", "Jamie (Lead)", "Sam"]);
    expect(r.rows).toHaveLength(1);
    expect(r.columns.map((c) => c.get(r.rows[0]))).toEqual(["Design", "Accountable and Responsible", "Informed"]);
  });

  it("counts change request sign-offs without showing anyone's email", () => {
    const [c] = olderSections({ ...none, changes: [change()] });
    const row = c.columns.map((col) => col.get(c.rows[0]));
    expect(row).toContain("Waiting for a decision");
    expect(c.columns.find((col) => col.label === "Sign-offs")!.get(c.rows[0])).toBe("2");
    expect(toCsv(c)).not.toContain("@example.com");
  });

  it("keeps CSV cells safe for spreadsheets", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("+1 555")).toBe("'+1 555");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell("@here")).toBe("'@here");
    expect(csvCell('Say "hi", then go')).toBe('"Say ""hi"", then go"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell("")).toBe("");
  });

  it("writes CSV with a header row and CRLF line ends, and names the file after the project", () => {
    const csv = toCsv({ columns: [{ label: "Name", get: (r: any) => r.n }, { label: "Note", get: (r: any) => r.x }], rows: [{ n: "A", x: "1, 2" }] });
    expect(csv).toBe('Name,Note\r\nA,"1, 2"\r\n');
    expect(csvName("Case System: Phase 2!", "vendors")).toBe("case-system-phase-2-vendors.csv");
    expect(csvName("###", "roles-raci")).toBe("project-roles-raci.csv");
  });

  it("sends the retired classic tabs to their new homes", () => {
    for (const area of ["compliance", "procurement"]) expect(projectHref("p1", area)).toBe("/projects/p1/older");
    expect(projectHref("p1", "quality")).toBe("/projects/p1/risks/quality");
    expect(projectHref("p1", "comms")).toBe("/projects/p1/team/communications");
    expect(projectHref("p1", "raci")).toBe("/projects/p1/team/raci");
    expect(projectHref("p1", "okrs")).toBe("/projects/p1/charter");
    expect(projectHref("p1", "documents")).toBe("/projects/p1");
  });
});

describe("Older records page", () => {
  it("shows a read-only table for each area with records, with nothing to edit", async () => {
    mocks.listQuality.mockResolvedValue({ qualityItems: [quality(), quality({ id: "q2", title: "Accessibility check", status: "passed" })] });
    mocks.listProcurement.mockResolvedValue({ procurementItems: [vendor()] });
    await render(<OlderRecords />);
    expect(container.querySelector("h1")?.textContent).toBe("Older records");
    expect(text()).toContain("Read or download historical project records here.");
    const heads = [...container.querySelectorAll("h2")].map((h) => h.textContent);
    expect(heads).toEqual(["Quality checks", "Vendors and purchases"]);
    expect(text()).toContain("2 rows.");
    expect(text()).toContain("Passed");
    expect(container.querySelectorAll("input, select, textarea")).toHaveLength(0);
    const buttons = [...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    expect(buttons).toEqual(["Download Quality checks (CSV)", "Download Vendors and purchases (CSV)"]);
    // Each table has a caption and a scrollable, labelled region for keyboards.
    expect(container.querySelector("caption")?.textContent).toBe("Quality checks");
    expect(container.querySelector(".nx-table-wrap")?.getAttribute("tabindex")).toBe("0");
  });

  it("links historical change requests to the active register", async () => {
    mocks.listChangeRequests.mockResolvedValue({ changeRequests: [change()] });
    await render(<OlderRecords />);
    const link = container.querySelector('a[href="/projects/p1/risks/changes"]');
    expect(link?.textContent).toBe("Open the change request register");
  });

  it("downloads an area as a CSV file named after the project", async () => {
    mocks.listProcurement.mockResolvedValue({ procurementItems: [vendor()] });
    const made: Blob[] = [];
    (URL as any).createObjectURL = vi.fn((b: Blob) => { made.push(b); return "blob:x"; });
    (URL as any).revokeObjectURL = vi.fn();
    let name = "";
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { name = this.download; });
    await render(<OlderRecords />);
    await act(async () => { (container.querySelector("button") as HTMLButtonElement).click(); });
    expect(name).toBe("case-system-vendors.csv");
    const csv = await made[0].text();
    expect(csv).toContain("Vendor,Kind,Status,Cost");
    expect(csv).toContain("Acme Scanning,Contract,Active,\"$12,500\"");
    clickSpy.mockRestore();
  });

  it("says so kindly when there is nothing older", async () => {
    await render(<OlderRecords />);
    expect(text()).toContain("This project has no older records.");
  });

  it("names an area that could not load and offers to try again", async () => {
    mocks.listQuality.mockRejectedValue(new Error("boom"));
    mocks.listProcurement.mockResolvedValue({ procurementItems: [vendor()] });
    await render(<OlderRecords />);
    expect(text()).toContain("We could not load quality checks just now.");
    expect(text()).not.toContain("boom");
    expect(text()).toContain("Vendors and purchases");
    mocks.listQuality.mockResolvedValue({ qualityItems: [quality()] });
    const retry = [...container.querySelectorAll("button")].find((b) => b.textContent === "Try again")!;
    await act(async () => { retry.click(); });
    await settle();
    expect(text()).not.toContain("could not load");
    expect(text()).toContain("Quality checks");
  });
});

describe("Older records link on the Overview", () => {
  it("appears only when the project has older records", async () => {
    mocks.getRaci.mockResolvedValue(raci);
    await render(<OlderRecordsLink projectId="p1" />, "/projects/p1");
    const a = container.querySelector("a");
    expect(a?.textContent).toBe("Older records");
    expect(a?.getAttribute("href")).toBe("/projects/p1/older");
  });

  it("stays hidden when there is nothing, and remembers that for the session", async () => {
    await render(<OlderRecordsLink projectId="p1" />, "/projects/p1");
    expect(container.querySelector("a")).toBeNull();
    expect(mocks.listQuality).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    root = createRoot(container);
    await render(<OlderRecordsLink projectId="p1" />, "/projects/p1");
    expect(mocks.listQuality).toHaveBeenCalledTimes(1);
  });

  it("does not remember a check that failed", async () => {
    mocks.listQuality.mockRejectedValue(new Error("down"));
    await render(<OlderRecordsLink projectId="p1" />, "/projects/p1");
    expect(container.querySelector("a")).toBeNull();
    expect(sessionStorage.getItem("nx-older:p1")).toBeNull();
  });
});
