// @vitest-environment jsdom
//
// The new app (src/next): Risks and decisions (mockup R3), with the server
// calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let currentUser: any = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = {
  getProject: vi.fn(), listRisks: vi.fn(), listIssues: vi.fn(), listAssumptions: vi.fn(), listDecisions: vi.fn(), getProjectPeople: vi.fn(),
  updateRisk: vi.fn(), createRisk: vi.fn(), updateIssue: vi.fn(), createIssue: vi.fn(), updateAssumption: vi.fn(), createAssumption: vi.fn(), getPortfolio: vi.fn(),
  listDependencies: vi.fn(), createDependency: vi.fn(), updateDependency: vi.fn(), deleteDependency: vi.fn(), restoreDependency: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Risks from "../next/pages/Risks";
import { ProjectPicker } from "../next/ProjectPicker";
import { ToastProvider } from "../next/Toast";
import { activeAssumptions, activeDependencies, activeIssues, activeRisks, dependencyLate, openDecisions, resolvedDependencies, riskMap, riskSentence, waitingOn } from "../next/risks";
import { projectHref } from "../next/project";

const risk = (o: any) => ({ description: null, probability_score: null, impact_score: null, mitigation: null, owner_name: null, status: "open", created_at: "2026-11-01T00:00:00Z", updated_at: "", resolved_at: null, probability: "medium", impact: "medium", ...o });
const RISKS = [
  risk({ id: "r1", title: "Experts are too busy", probability: "high", impact: "medium", created_at: "2026-11-01T00:00:00Z" }),
  risk({ id: "r2", title: "Contract award is delayed", probability: "high", impact: "high", owner_name: "Contracting Officer", mitigation: "Plan early", created_at: "2026-11-02T00:00:00Z" }),
  risk({ id: "r3", title: "Old risk", status: "resolved" }),
  risk({ id: "r4", title: "Hosting costs rise", probability: "low", impact: "medium", status: "monitoring" }),
];
const dep = (o: any) => ({ description: null, direction: "external", status: "blocked", owner_name: null, needed_by: null, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", resolved_at: null, ...o });
const DEPS = [
  dep({ id: "w1", title: "Badge access from Facilities", direction: "internal", needed_by: "2027-01-20", owner_name: "Sam Ortiz" }),
  dep({ id: "w2", title: "Vendor delivers the scanners", needed_by: "2026-12-01", status: "in_progress" }),
  dep({ id: "w3", title: "Legal signs the data agreement", status: "resolved", resolved_at: "2026-11-20T00:00:00Z" }),
];
const decision = (o: any) => ({ status: "open", deadline: null, created_at: "2026-12-01T00:00:00Z", recipients: [], records: [], options: [], context: null, public_token: "x", chosen_option: null, responder_name: null, responded_at: null, outcome_confirmed_at: null, owner: null, ...o });

describe("risk helpers", () => {
  it("orders open risks worst first and leaves closed ones out", () => {
    expect(activeRisks(RISKS as any).map((r) => r.id)).toEqual(["r2", "r1", "r4"]);
  });

  it("orders issues, assumptions and decisions sensibly", () => {
    const issues: any[] = [{ id: "a", severity: "low", status: "open", created_at: "1" }, { id: "b", severity: "critical", status: "open", created_at: "2" }, { id: "c", severity: "high", status: "resolved", created_at: "3" }];
    expect(activeIssues(issues).map((i) => i.id)).toEqual(["b", "a"]);
    const asm: any[] = [{ id: "x", status: "unconfirmed", check_by: null, created_at: "1" }, { id: "y", status: "unconfirmed", check_by: "2026-12-20", created_at: "2" }, { id: "z", status: "confirmed", check_by: null, created_at: "3" }];
    expect(activeAssumptions(asm).map((a) => a.id)).toEqual(["y", "x"]);
    const ds: any[] = [decision({ id: "1", deadline: null }), decision({ id: "2", deadline: "2026-12-18" }), decision({ id: "3", status: "resolved" })];
    expect(openDecisions(ds).map((d) => d.id)).toEqual(["2", "1"]);
  });

  it("says who a decision waits on", () => {
    expect(waitingOn(decision({ owner: { id: "s", name: "Executive Sponsor", role: null } }) as any)).toBe("Executive Sponsor");
    expect(waitingOn(decision({ recipients: [{ id: "1", name: "Sam" }, { id: "2", name: "Ana" }, { id: "3", name: "Bo" }] }) as any)).toBe("Sam and 2 more");
    expect(waitingOn(decision({}) as any)).toBe("No one asked yet");
  });

  it("counts active risks on the map, high impact first", () => {
    const map = riskMap(RISKS as any);
    expect(map.map((r) => r.impact)).toEqual(["high", "medium", "low"]);
    expect(map[0].cells.find((c) => c.likelihood === "high")!.count).toBe(1);
    expect(map[1].cells.map((c) => c.count)).toEqual([1, 0, 1]);
  });

  it("turns the two halves into one sentence", () => {
    expect(riskSentence("the contract award is protested", "Gate 1 slips by up to six weeks")).toBe("If the contract award is protested, then Gate 1 slips by up to six weeks.");
    expect(riskSentence("If data is late.", "then we slip.")).toBe("If data is late, then we slip.");
    expect(riskSentence("data is late", "  ")).toBeNull();
  });

  it("orders dependencies by when they are needed and spots late ones", () => {
    expect(activeDependencies(DEPS as any).map((d) => d.id)).toEqual(["w2", "w1"]);
    expect(resolvedDependencies(DEPS as any).map((d) => d.id)).toEqual(["w3"]);
    expect(dependencyLate(DEPS[1] as any, "2026-12-09")).toBe(true);
    expect(dependencyLate(DEPS[0] as any, "2026-12-09")).toBe(false);
    expect(dependencyLate({ ...DEPS[1], status: "resolved" } as any, "2026-12-09")).toBe(false);
  });

  it("links risk areas into the new app", () => {
    expect(projectHref("p1", "dependencies")).toBe("/next/projects/p1/risks?show=dependencies");
    expect(projectHref("p1", "risks")).toBe("/next/projects/p1/risks");
    expect(projectHref("p1", "decisions")).toBe("/next/projects/p1/risks?show=decisions");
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
  currentUser = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
  mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system", can_manage: true } });
  mocks.listDependencies.mockResolvedValue({ dependencies: DEPS });
  mocks.updateDependency.mockResolvedValue({});
  mocks.deleteDependency.mockResolvedValue({ ok: true });
  mocks.restoreDependency.mockResolvedValue({ ok: true });
  mocks.listRisks.mockResolvedValue({ risks: RISKS });
  mocks.listIssues.mockResolvedValue({ issues: [{ id: "i1", title: "Badges are late", description: null, severity: "medium", status: "open", owner_name: null, resolution: null, created_at: "2026-12-01", updated_at: "", resolved_at: null }] });
  mocks.listAssumptions.mockResolvedValue({ assumptions: [{ id: "a1", statement: "Rooms are free in February", notes: null, status: "unconfirmed", owner_name: null, check_by: null, created_at: "2026-11-01", updated_at: "", validated_at: null }] });
  mocks.listDecisions.mockResolvedValue({ decisions: [decision({ id: "d1", title: "Choose meeting day", deadline: "2026-12-18", owner: { id: "s", name: "Executive Sponsor", role: null } })] });
  mocks.getProjectPeople.mockResolvedValue({ people: [{ key: "u:u2", userId: "u2", name: "Sam Ortiz" }] });
  mocks.updateRisk.mockResolvedValue({});
  mocks.updateIssue.mockResolvedValue({});
  mocks.updateAssumption.mockResolvedValue({});
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(url = "/next/projects/p1/risks", element: React.ReactNode = <Risks />, path = "/next/projects/:id/risks") {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[url]}><ToastProvider><Routes><Route path={path} element={element} /></Routes></ToastProvider></MemoryRouter>);
  });
  await flush();
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }
async function choose(el: HTMLSelectElement, value: string) {
  await act(async () => { el.value = value; el.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
}
async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function blur(el: HTMLElement) { await act(async () => { el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); }); await flush(); }

describe("Risks and decisions page", () => {
  it("shows open risks worst first, with counts on every tab", async () => {
    await render();
    const titles = [...container.querySelectorAll(".nx-log-row .nx-row-title")].map((e) => e.textContent);
    expect(titles).toEqual(["R1 Contract award is delayed", "R2 Experts are too busy", "R3 Hosting costs rise"]);
    expect(button("Risks (3)")).toBeDefined();
    expect(button("Issues (1)")).toBeDefined();
    expect(button("Assumptions (1)")).toBeDefined();
    expect(button("Decisions (1)")).toBeDefined();
    expect(text()).toContain("No next step yet");
    expect(text()).toContain("Choose meeting day");
    expect(text()).toContain("Executive Sponsor, due Dec 18");
  });

  it("edits a risk's likelihood and owner, with Undo", async () => {
    await render();
    await click(button("Edit: Experts are too busy"));
    const [likelihood] = container.querySelectorAll<HTMLSelectElement>(".nx-log-edit select");
    await choose(likelihood, "low");
    expect(mocks.updateRisk).toHaveBeenCalledWith("r1", { probability: "low" });
    expect(text()).toContain("Likelihood set to Low");
    await click(button("Undo"));
    expect(mocks.updateRisk).toHaveBeenLastCalledWith("r1", { probability: "high" });

    const owner = container.querySelector<HTMLInputElement>(".nx-log-edit input[list]")!;
    await type(owner, "Sam Ortiz");
    await blur(owner);
    expect(mocks.updateRisk).toHaveBeenLastCalledWith("r1", { owner_name: "Sam Ortiz" });
  });

  it("saves the next step when the field is left", async () => {
    await render();
    await click(button("Edit: Experts are too busy"));
    const next = container.querySelector<HTMLTextAreaElement>(".nx-log-edit textarea")!;
    await type(next, "Book sessions around peak periods");
    await blur(next);
    expect(mocks.updateRisk).toHaveBeenCalledWith("r1", { mitigation: "Book sessions around peak periods" });
  });

  it("puts a change back and says so when it does not save", async () => {
    mocks.updateRisk.mockRejectedValue(new Error("down"));
    await render();
    await click(button("Edit: Experts are too busy"));
    const [likelihood] = container.querySelectorAll<HTMLSelectElement>(".nx-log-edit select");
    await choose(likelihood, "low");
    expect(text()).toContain("That change did not save");
    expect(text()).toContain("Likelihood: High");
  });

  it("adds a risk from the if-then sentence", async () => {
    mocks.createRisk.mockResolvedValue({ risk: risk({ id: "n", title: "If data is late, then we slip.", probability: "high" }) });
    await render();
    await type(container.querySelector<HTMLInputElement>('input[aria-label="If"]')!, "data is late");
    await type(container.querySelector<HTMLInputElement>('input[aria-label="then"]')!, "we slip");
    const [likely] = container.querySelectorAll<HTMLSelectElement>(".nx-addrisk select");
    await choose(likely, "high");
    await click(button("Add the risk"));
    expect(mocks.createRisk).toHaveBeenCalledWith("p1", "If data is late, then we slip.", undefined, "high", "medium");
    expect(text()).toContain("Risk added");
    expect(button("Close")).toBeDefined(); // the new risk opens for its owner and next step
  });

  it("asks for both halves before adding", async () => {
    await render();
    await type(container.querySelector<HTMLInputElement>('input[aria-label="If"]')!, "data is late");
    await click(button("Add the risk"));
    expect(mocks.createRisk).not.toHaveBeenCalled();
    expect(text()).toContain("Finish both halves of the sentence.");
  });

  it("opens straight to issues from a link, and changes an issue's status", async () => {
    await render("/next/projects/p1/risks?show=issues");
    expect(text()).toContain("Badges are late");
    await click(button("Edit: Badges are late"));
    const status = container.querySelectorAll<HTMLSelectElement>(".nx-log-edit select")[1];
    await choose(status, "in_progress");
    expect(mocks.updateIssue).toHaveBeenCalledWith("i1", { status: "in_progress" });
    expect(text()).toContain("Marked being fixed");
  });

  it("adds an assumption", async () => {
    mocks.createAssumption.mockResolvedValue({ assumption: { id: "a2", statement: "Staff stay", notes: null, status: "unconfirmed", owner_name: null, check_by: null, created_at: "2026-12-08", updated_at: "", validated_at: null } });
    await render("/next/projects/p1/risks?show=assumptions");
    await type(container.querySelector<HTMLInputElement>("#nx-qa-new-assumption")!, "Staff stay");
    await click(button("Add"));
    expect(mocks.createAssumption).toHaveBeenCalledWith("p1", "Staff stay");
    expect(text()).toContain("Assumption added");
  });

  it("lists waiting decisions and offers to ask for one here, not in the current app", async () => {
    await render("/next/projects/p1/risks?show=decisions");
    expect(text()).toContain("Waiting on Executive Sponsor, due Dec 18");
    expect(button("Ask for a decision")).toBeDefined();
    expect(container.querySelector('a[href^="/app/"]')).toBeNull();
  });

  it("reads the risk map out as a table", async () => {
    await render();
    const table = container.querySelector("table.nx-riskmap")!;
    expect(table.querySelector("caption")?.textContent).toBe("Open risks by likelihood and impact");
    expect(table.querySelectorAll("tbody th")[0].textContent).toBe("High impact");
  });

  it("is view only while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    await render();
    expect(button("Add a risk")).toBeUndefined();
    expect(container.querySelector(".nx-addrisk")).toBeNull();
    await click(button("View: Experts are too busy"));
    expect(container.querySelector<HTMLSelectElement>(".nx-log-edit select")!.disabled).toBe(true);
  });

  it("shows a kind message when it will not load", async () => {
    mocks.listRisks.mockRejectedValue(new Error("down"));
    await render();
    expect(button("Try again")).toBeDefined();
  });

  it("asks which project when opened from the menu", async () => {
    mocks.getPortfolio.mockResolvedValue({ projects: [{ id: "p1", name: "Case system", closed_at: null }, { id: "p2", name: "Old", closed_at: "2026-01-01" }] });
    await render("/next/risks", <ProjectPicker title="Risks and decisions" area="risks" />, "/next/risks");
    expect(container.querySelector('a[href="/next/projects/p1/risks"]')?.textContent).toBe("Case system");
    expect(text()).not.toContain("Old");
  });
});

describe("decided items on the Decisions tab (Meetings, R30)", () => {
  it("lists what was decided, linking each to the meeting where it was made", async () => {
    mocks.listDecisions.mockResolvedValue({ decisions: [
      decision({ id: "d1", title: "Choose meeting day", deadline: "2026-12-18" }),
      decision({ id: "d2", status: "resolved", title: "Steering committee will meet on Thursdays", chosen_option: "Steering committee will meet on Thursdays",
        outcome_confirmed_at: "2026-12-08T15:00:00Z", meeting: { id: "m1", title: "Steering committee", date: "2026-12-08" } }),
      decision({ id: "d3", status: "resolved", title: "Approve acquisition strategy", chosen_option: "Approve", responder_name: "Dana Reyes",
        outcome_confirmed_at: "2026-12-01T15:00:00Z", meeting: null }),
    ] });
    await render();
    await click(button("Decisions (1)"));
    const decided = container.querySelector(".nx-decided")!;
    expect(decided.querySelector("h3")?.textContent).toBe("Decided (2)");
    // v254: each row also carries Stop sharing and Delete; read its words only.
    const rows = [...decided.querySelectorAll(".nx-row")].map((r) => [...r.querySelectorAll(".nx-row-main > p")].map((p) => p.textContent).join(""));
    expect(rows[0]).toBe("Steering committee will meet on ThursdaysDecided at Steering committee, Dec 8");
    expect(rows[1]).toBe("Approve acquisition strategy: ApproveDecided by Dana Reyes");
    expect(decided.querySelector("a")?.getAttribute("href")).toBe("/next/projects/p1/meetings/m1");
  });
});

describe("Dependencies on Risks and decisions", () => {
  it("lists what the project waits on, soonest first, with resolved ones apart", async () => {
    await render("/next/projects/p1/risks?show=dependencies");
    expect(button("Dependencies (2)")).toBeDefined();
    const open = [...container.querySelectorAll(".nx-log-row .nx-row-title")].map((e) => e.textContent);
    expect(open.slice(0, 2)).toEqual(["W1 Vendor delivers the scanners", "W2 Badge access from Facilities"]);
    expect(text()).toContain("On its way · Outside the organization · Owner: No one yet · Needed by Dec 1");
    expect(text()).toContain("Late: the needed-by day has passed");
    expect(container.querySelector(".nx-decided h3")?.textContent).toBe("Resolved (1)");
    expect(text()).toContain("Legal signs the data agreement");
  });

  it("adds a dependency", async () => {
    mocks.createDependency.mockResolvedValue({ dependency: dep({ id: "w4", title: "Server from IT", direction: "internal" }) });
    await render("/next/projects/p1/risks?show=dependencies");
    await type(container.querySelector<HTMLInputElement>("#nx-qa-new-dependency")!, "Server from IT");
    await click(button("Add"));
    expect(mocks.createDependency).toHaveBeenCalledWith("p1", "Server from IT");
    expect(text()).toContain("Dependency added");
    expect(text()).toContain("Server from IT");
  });

  it("sets the needed-by date and owner, and marks it resolved with Undo", async () => {
    await render("/next/projects/p1/risks?show=dependencies");
    await click(button("Edit: Badge access from Facilities"));
    const date = container.querySelector<HTMLInputElement>('.nx-log-edit input[type="date"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(date, "2027-02-01");
      date.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    expect(mocks.updateDependency).toHaveBeenCalledWith("w1", { needed_by: "2027-02-01" });
    await click(button("Mark resolved"));
    expect(mocks.updateDependency).toHaveBeenLastCalledWith("w1", { status: "resolved" });
    expect(text()).toContain('"Badge access from Facilities" is resolved');
    expect(button("Dependencies (1)")).toBeDefined();
    await click(button("Undo"));
    expect(mocks.updateDependency).toHaveBeenLastCalledWith("w1", { status: "blocked" });
    expect(button("Dependencies (2)")).toBeDefined();
  });

  it("removes one, and Undo brings it back", async () => {
    await render("/next/projects/p1/risks?show=dependencies");
    await click(button("Edit: Vendor delivers the scanners"));
    await click(button("Remove Vendor delivers the scanners"));
    expect(mocks.deleteDependency).toHaveBeenCalledWith("w2");
    expect(button("Dependencies (1)")).toBeDefined();
    await click(button("Undo"));
    expect(mocks.restoreDependency).toHaveBeenCalledWith("w2");
    expect(button("Dependencies (2)")).toBeDefined();
  });

  it("is view only for people who cannot change the plan", async () => {
    mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system", can_manage: false } });
    await render("/next/projects/p1/risks?show=dependencies");
    expect(container.querySelector("#nx-qa-new-dependency")).toBeNull();
    await click(button("View: Badge access from Facilities"));
    expect(container.querySelector<HTMLSelectElement>(".nx-log-edit select")!.disabled).toBe(true);
    expect(button("Mark resolved")).toBeUndefined();
    expect(text()).toContain("Only the project's managers can change dependencies.");
  });
});
