// @vitest-environment jsdom
//
// The new app (src/next): Programs (mockup R28), with the server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

let currentUser: any;
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = {
  listPrograms: vi.fn(), getPortfolio: vi.fn(), getWorkload: vi.fn(), getPeople: vi.fn(),
  createProgram: vi.fn(), updateProgram: vi.fn(), deleteProgram: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Programs from "../next/pages/Programs";
import { ToastProvider } from "../next/Toast";
import { moneyShort, needsLead, programPeople, programReportText, programRows, programStats } from "../next/programs";
import { MAIN_NAV, MORE_NAV } from "../next/nav";
import { todayKeyInZone } from "../lib/format";
import { addDays } from "../next/schedule";

const today = todayKeyInZone();
const summary = (id: string, name: string, o: any = {}) => ({
  id, name, stage: "execute", closed_at: null, nextUp: null, escalations: [], totalTasks: 10, doneTasks: 5, overdueTasks: 0,
  openRisks: 0, highRisks: 0, openIssues: 0, highIssues: 0, cpi: null, spi: null, bac: null, ac: 0, objectivesCount: 0, avgObjectiveProgress: null,
  health: "on_track", healthReasons: [], ...o,
});
function portfolio(): any {
  return {
    kpis: {}, taskStatusBreakdown: [], issueSeverityBreakdown: [], undatedMilestones: 0,
    projects: [
      summary("p1", "Benefits Case Management", { bac: 5_150_000, ac: 103_000, doneTasks: 64, totalTasks: 100 }),
      summary("p2", "Intake Portal Redesign", { health: "at_risk", bac: 1_200_000, ac: 216_000, healthReasons: [{ code: "high_risks", count: 1 }] }),
      summary("p3", "Data Warehouse Move", { health: "off_track", bac: 2_600_000, ac: 806_000, healthReasons: [{ code: "overdue_tasks", count: 3 }] }),
      summary("p9", "Not in the program"),
    ],
    upcomingMilestones: [
      { id: "m2", title: "Launch", date: addDays(today, 40), status: "planned", projectId: "p2", projectName: "Intake Portal Redesign" },
      { id: "m1", title: "Gate 1", date: addDays(today, 20), status: "planned", projectId: "p1", projectName: "Benefits Case Management" },
      { id: "m0", title: "Later gate", date: addDays(today, 90), status: "planned", projectId: "p1", projectName: "Benefits Case Management" },
    ],
    openDecisions: [
      { id: "d1", projectId: "p2", projectName: "Intake Portal Redesign", title: "Security sign-off", context: null, deadline: addDays(today, 10), createdAt: today, recipients: [], publicToken: "t" },
      { id: "d2", projectId: "p2", projectName: "Intake Portal Redesign", title: "Far away", context: null, deadline: addDays(today, 60), createdAt: today, recipients: [], publicToken: "t" },
      { id: "d3", projectId: "p9", projectName: "Not in the program", title: "Elsewhere", context: null, deadline: today, createdAt: today, recipients: [], publicToken: "t" },
    ],
    openRisks: [
      { id: "r1", projectId: "p1", projectName: "Benefits Case Management", title: "Vendor delay", ownerName: "Jordan Lee" },
      { id: "r2", projectId: "p3", projectName: "Data Warehouse Move", title: "Data loss", ownerName: null },
      { id: "r3", projectId: "p3", projectName: "Data Warehouse Move", title: "Key person", ownerName: " " },
      { id: "r9", projectId: "p9", projectName: "Not in the program", title: "Not ours", ownerName: null },
    ],
  };
}
// Maria has 60 hours of program work in the first week against 40 hours a week.
function workload(): any {
  const ws = addDays(today, -new Date(`${today}T12:00:00Z`).getUTCDay());
  return {
    windowStart: ws, milestones: [], timeOff: [],
    capacity: [{ person: "Maria Santos", hoursPerWeek: 40 }, { person: "Jordan Lee", hoursPerWeek: 40 }],
    tasks: [
      { id: "t1", title: "Move tables", owner: "Maria Santos", dueDate: addDays(ws, 5), startDate: ws, projectId: "p3", projectName: "Data Warehouse Move", projectHealth: "off_track", effortHours: 60 },
      { id: "t2", title: "Write guide", owner: "Jordan Lee", dueDate: addDays(ws, 20), startDate: ws, projectId: "p1", projectName: "Benefits Case Management", projectHealth: "on_track", effortHours: 4 },
      { id: "t3", title: "Nobody", owner: "Unassigned", dueDate: null, projectId: "p1", projectName: "Benefits Case Management", projectHealth: "on_track" },
      { id: "t4", title: "Other work", owner: "Sam", dueDate: null, projectId: "p9", projectName: "Not in the program", projectHealth: "on_track" },
    ],
  };
}
const program = (o: any = {}) => ({
  id: "g1", workspaceId: "w1", workspaceName: "Digital Services", name: "Digital Services Program", description: null,
  leadUserId: null, leadName: null, canManage: true,
  projects: [{ id: "p1", name: "Benefits Case Management", stage: "execute", closedAt: null }, { id: "p2", name: "Intake Portal Redesign", stage: "plan", closedAt: null }, { id: "p3", name: "Data Warehouse Move", stage: "execute", closedAt: null }],
  ...o,
});

describe("Programs helpers", () => {
  it("writes money short", () => {
    expect(moneyShort(9_350_000)).toBe("$9.35M");
    expect(moneyShort(1_700_000)).toBe("$1.7M");
    expect(moneyShort(400_000)).toBe("$400K");
    expect(moneyShort(2_500)).toBe("$2.5K");
    expect(moneyShort(950)).toBe("$950");
    expect(moneyShort(null)).toBe("--");
  });

  it("builds rows, totals, people and what needs the lead", () => {
    const rows = programRows(program() as any, portfolio());
    expect(rows.map((r) => r.name)).toEqual(["Benefits Case Management", "Intake Portal Redesign", "Data Warehouse Move"]);
    expect(rows[0]).toMatchObject({ percent: 64, spentPercent: 2, milestone: { title: "Gate 1" } });
    expect(rows[2].health?.label).toBeTruthy();
    const people = programPeople(workload(), rows.map((r) => r.id), today);
    expect(people.names).toEqual(["Jordan Lee", "Maria Santos"]);
    expect(people.over).toEqual(["Maria Santos"]);
    const stats = programStats(rows, portfolio().openRisks, people);
    expect(stats).toMatchObject({ projects: 3, onTrack: 1, budget: 8_950_000, spent: 1_125_000, people: 2, over: 1, risks: 3, risksWithoutOwner: 2 });
    const items = needsLead(rows, portfolio(), people, today);
    expect(items.map((i) => i.key)).toEqual(["p-p3", "p-p2", "over", "d-d1", "risks"]);
    expect(items[0].text).toBe("Data Warehouse Move is behind: 3 tasks overdue.");
    expect(items[2]).toMatchObject({ text: "Maria Santos is over capacity in the next four weeks.", href: "/next/workload", link: "Open workload" });
    expect(items[3].text).toContain("Intake Portal Redesign is waiting on a decision: Security sign-off. It is due ");
    expect(items[4].text).toBe("2 risks have no owner, starting with Data loss (Data Warehouse Move).");
    const text = programReportText({ name: "Digital Services Program", leadName: "Dana Reyes" }, rows, stats, items, today);
    expect(text).toContain("Program lead: Dana Reyes");
    expect(text).toContain("3 projects, 1 on track.");
    expect(text).toContain("Total budget $8.95M, $1.13M spent.");
    expect(text).toContain("- Benefits Case Management: On track, 64% done");
    expect(text).not.toContain("\n\n\n");
  });

  it("is in the menu now", () => {
    expect([...MAIN_NAV, ...MORE_NAV].find((n) => n.path === "programs")?.ready).toBe(true);
  });
});

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  currentUser = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
  mocks.listPrograms.mockResolvedValue({ programs: [program()], teams: [{ id: "w1", name: "Digital Services", canManage: true }] });
  mocks.getPortfolio.mockResolvedValue(portfolio());
  mocks.getWorkload.mockResolvedValue(workload());
  mocks.getPeople.mockResolvedValue({ members: [{ userId: "u2", name: "Dana Reyes" }, { userId: "u1", name: "Jordan Lee" }] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p>; }
async function render(url = "/next/programs/g1") {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <Where />
          <Routes>
            <Route path="/next/programs" element={<Programs />} />
            <Route path="/next/programs/:programId" element={<Programs />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
  });
  await flush();
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? "";
const where = () => container.querySelector('[data-testid="where"]')!.textContent;
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }
async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const input = (label: string) => [...container.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label))!.querySelector("input, textarea, select") as HTMLInputElement;

describe("Programs page", () => {
  it("shows the program: totals, the table, and what needs the lead", async () => {
    await render();
    expect(container.querySelector("h1")?.textContent).toBe("Digital Services Program");
    expect(text()).toContain("3 projects, one view. Open any project to go deeper.");
    const tiles = [...container.querySelectorAll(".nx-stat")].map((s) => s.textContent);
    expect(tiles).toEqual(["Projects31 on track", "Total budget$8.95M$1.13M spent", "People involved21 over capacity", "Shared risks32 need owners"]);
    const headers = [...container.querySelectorAll("thead th")].map((t) => t.textContent);
    expect(headers).toEqual(["Project", "Health", "Progress", "Budget", "Spent", "Next milestone"]);
    expect(container.querySelectorAll("tbody tr").length).toBe(3);
    expect(container.querySelector('tbody a[href="/next/projects/p1"]')?.textContent).toBe("Benefits Case Management");
    expect(text()).not.toContain("Not in the program");
    expect(text()).toContain("Needs the program lead");
    expect(container.querySelector('a[href="/next/workload"]')?.textContent).toBe("Open workload");
    // Health is in words, never color alone.
    expect([...container.querySelectorAll("tbody .nx-pill")].every((p) => (p.textContent ?? "").length > 0)).toBe(true);
  });

  it("switches to cards", async () => {
    await render();
    const cards = [...container.querySelectorAll('[role="radio"]')].find((b) => b.textContent === "Cards") as HTMLButtonElement;
    await click(cards);
    expect(cards.getAttribute("aria-checked")).toBe("true");
    expect(container.querySelector("table")).toBeNull();
    expect(container.querySelectorAll(".nx-prog-card").length).toBe(3);
    expect(text()).toContain("$103K of $5.15M spent");
  });

  it("lets an Admin rename it, pick a lead and change its projects, with Undo", async () => {
    mocks.updateProgram.mockImplementation(async (_id: string, patch: any) => ({ program: program({ name: patch.name ?? "Digital Services Program", leadName: "Dana Reyes", leadUserId: "u2", projects: [{ id: "p1", name: "Benefits Case Management", stage: "execute", closedAt: null }, { id: "p9", name: "Not in the program", stage: "execute", closedAt: null }] }) }));
    await render();
    await click(button("Edit program"));
    await type(input("Program name"), "Digital Services");
    await act(async () => {
      const sel = input("Program lead") as unknown as HTMLSelectElement;
      sel.value = "u2";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const box = (name: string) => [...container.querySelectorAll(".nx-prog-pick label")].find((l) => l.textContent === name)!.querySelector("input") as HTMLInputElement;
    expect(box("Intake Portal Redesign").checked).toBe(true);
    await click(box("Intake Portal Redesign"));
    await click(box("Data Warehouse Move"));
    await click(box("Not in the program"));
    await click(button("Save program"));
    expect(mocks.updateProgram).toHaveBeenCalledWith("g1", { name: "Digital Services", description: null, leadUserId: "u2", addProjectIds: ["p9"], removeProjectIds: ["p2", "p3"] });
    expect(text()).toContain("Program saved");
    expect(text()).toContain("Program lead: Dana Reyes");
    await click(button("Undo"));
    expect(mocks.updateProgram).toHaveBeenLastCalledWith("g1", { name: "Digital Services Program", description: null, leadUserId: null, addProjectIds: ["p2", "p3"], removeProjectIds: ["p9"] });
  });

  it("deletes after asking, and Undo brings it back", async () => {
    mocks.deleteProgram.mockResolvedValue({ ok: true });
    mocks.updateProgram.mockResolvedValue({ program: program() });
    await render();
    await click(button("Edit program"));
    await click(button("Delete program"));
    expect(text()).toContain("Its projects stay as they are.");
    await click(button("Delete"));
    expect(mocks.deleteProgram).toHaveBeenCalledWith("g1");
    expect(where()).toBe("/next/programs");
    await click(button("Undo"));
    expect(mocks.updateProgram).toHaveBeenCalledWith("g1", { restore: true });
    expect(mocks.listPrograms).toHaveBeenCalledTimes(2);
  });

  it("members see it but cannot change it", async () => {
    mocks.listPrograms.mockResolvedValue({ programs: [program({ canManage: false })], teams: [{ id: "w1", name: "Digital Services", canManage: false }] });
    await render();
    expect(button("Edit program")).toBeUndefined();
    expect(text()).toContain("Only your team's Admins can change this program.");
  });

  it("an Admin starts the first program, then picks its projects", async () => {
    mocks.listPrograms.mockResolvedValue({ programs: [], teams: [{ id: "w1", name: "Digital Services", canManage: true }] });
    mocks.createProgram.mockResolvedValue({ program: program({ id: "g2", name: "New one", projects: [] }) });
    await render("/next/programs");
    await click(button("Create program"));
    expect(text()).toContain("Give the program a name first.");
    expect(mocks.createProgram).not.toHaveBeenCalled();
    await type(input("Program name"), "New one");
    await click(button("Create program"));
    expect(mocks.createProgram).toHaveBeenCalledWith("w1", "New one", null);
    expect(where()).toBe("/next/programs/g2?edit=projects");
    expect(text()).toContain("Projects in this program");
  });

  it("members with no programs get a plain explanation", async () => {
    mocks.listPrograms.mockResolvedValue({ programs: [], teams: [{ id: "w1", name: "Digital Services", canManage: false }] });
    await render("/next/programs");
    expect(text()).toContain("Programs are set up by your team's Admins.");
    expect(button("Create program")).toBeUndefined();
  });

  it("says kindly when something does not load or a program is gone", async () => {
    await render("/next/programs/nope");
    expect(text()).toContain("That program is not here");
    mocks.listPrograms.mockRejectedValue(new Error("HTTP 500"));
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(text()).not.toContain("500");
    expect(container.querySelector("h1")?.textContent).toBe("Programs");
  });

  it("still shows the program when Workload does not load", async () => {
    mocks.getWorkload.mockRejectedValue(new Error("HTTP 500"));
    await render();
    const people = [...container.querySelectorAll(".nx-stat")].find((s) => s.textContent?.startsWith("People"));
    expect(people?.textContent).toBe("People involved--Could not load");
    expect(container.querySelectorAll("tbody tr").length).toBe(3);
  });
});
