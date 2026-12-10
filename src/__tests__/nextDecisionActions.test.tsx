// @vitest-environment jsdom
//
// The new app (src/next), v249: asking for a decision and confirming its
// answer on Risks and decisions, instead of in the current app.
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
  listDependencies: vi.fn(), listStakeholders: vi.fn(), createDecision: vi.fn(), confirmDecision: vi.fn(), reopenDecision: vi.fn(),
  updateDecision: vi.fn(), rotateDecisionShareLink: vi.fn(), deleteDecision: vi.fn(), restoreDecision: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Risks from "../next/pages/Risks";
import { ToastProvider } from "../next/Toast";
import { splitChoices } from "../next/pages/DecisionActions";

const decision = (o: any) => ({ status: "open", deadline: null, created_at: "2026-12-01T00:00:00Z", recipients: [], records: [], options: ["Approve", "Reject"], context: null, public_token: "tok123", chosen_option: null, responder_name: null, responded_at: null, outcome_confirmed_at: null, owner: null, ...o });
const WAITING = decision({
  id: "d1", title: "Approve the shortlist", context: "Three vendors made it through.",
  recipients: [{ id: "s1", name: "Dana Ruiz" }],
  records: [{ id: "rec1", chosen_option: "Approve", responder_name: "Dana Ruiz", responded_at: "2026-12-03T10:00:00Z", confirmed_at: null }],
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
  mocks.listRisks.mockResolvedValue({ risks: [] });
  mocks.listIssues.mockResolvedValue({ issues: [] });
  mocks.listAssumptions.mockResolvedValue({ assumptions: [] });
  mocks.listDependencies.mockResolvedValue({ dependencies: [] });
  mocks.getProjectPeople.mockResolvedValue({ people: [] });
  mocks.listDecisions.mockResolvedValue({ decisions: [WAITING] });
  mocks.listStakeholders.mockResolvedValue({ stakeholders: [{ id: "s1", name: "Dana Ruiz", role: "Sponsor" }, { id: "s2", name: "Lee Park", role: null }] });
  mocks.createDecision.mockResolvedValue({ decision: decision({ id: "d2", title: "Pick a launch date", public_token: "newtok" }), shareUrl: "/d/newtok" });
  mocks.confirmDecision.mockResolvedValue({ ok: true });
  mocks.reopenDecision.mockResolvedValue({ ok: true });
  mocks.updateDecision.mockResolvedValue({ ok: true });
  mocks.rotateDecisionShareLink.mockResolvedValue({ ok: true, public_token: "fresh", shareUrl: "/d/fresh" });
  mocks.deleteDecision.mockResolvedValue({ ok: true });
  mocks.restoreDecision.mockResolvedValue({ ok: true });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render() {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/next/projects/p1/risks?show=decisions"]}><ToastProvider><Routes><Route path="/next/projects/:id/risks" element={<Risks />} /></Routes></ToastProvider></MemoryRouter>);
  });
  await flush();
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }
async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function choose(el: HTMLSelectElement, value: string) {
  await act(async () => { el.value = value; el.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
}

describe("splitChoices", () => {
  it("trims, drops blanks and repeats", () => {
    expect(splitChoices(" Approve, Reject ,, Approve ")).toEqual(["Approve", "Reject"]);
    expect(splitChoices("Yes")).toEqual(["Yes"]);
  });
});

describe("Asking for a decision", () => {
  it("asks with a title, choices, date and the people deciding, then shows the link to send", async () => {
    await render();
    await click(button("Ask for a decision"));
    expect(mocks.listStakeholders).toHaveBeenCalledWith("p1");
    // Every control has a label.
    for (const id of ["nx-ask-title", "nx-ask-context", "nx-ask-options", "nx-ask-deadline"]) {
      expect(container.querySelector(`#${id}`)!.closest("label")).not.toBeNull();
    }
    await type(container.querySelector<HTMLInputElement>("#nx-ask-title")!, "Pick a launch date");
    await type(container.querySelector<HTMLInputElement>("#nx-ask-options")!, "March, April, May");
    await type(container.querySelector<HTMLInputElement>("#nx-ask-deadline")!, "2026-12-20");
    const dana = [...container.querySelectorAll<HTMLLabelElement>(".nx-dec-who label")].find((l) => l.textContent?.includes("Dana Ruiz"))!;
    await click(dana.querySelector("input")!);
    mocks.listDecisions.mockResolvedValue({ decisions: [WAITING, decision({ id: "d2", title: "Pick a launch date", public_token: "newtok" })] });
    await click(button("Ask for the decision"));
    expect(mocks.createDecision).toHaveBeenCalledWith("p1", "Pick a launch date", "", ["March", "April", "May"], "2026-12-20", ["s1"]);
    expect(text()).toContain("Asked: Pick a launch date.");
    expect(container.querySelector<HTMLInputElement>("#nx-ask-link")!.value).toBe(`${window.location.origin}/d/newtok`);
    expect(text()).toContain("Decision asked");
    expect(text()).toContain("Pick a launch date");
  });

  it("asks kindly for what is missing and sends nothing", async () => {
    await render();
    await click(button("Ask for a decision"));
    await click(button("Ask for the decision"));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe("Write what needs deciding.");
    await type(container.querySelector<HTMLInputElement>("#nx-ask-title")!, "Pick a date");
    await type(container.querySelector<HTMLInputElement>("#nx-ask-options")!, "Only one");
    await click(button("Ask for the decision"));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe("Add at least two choices, separated by commas.");
    expect(mocks.createDecision).not.toHaveBeenCalled();
  });

  it("shows the server's plain reason when someone may not ask", async () => {
    mocks.createDecision.mockRejectedValue(new Error("Stakeholders can look and approve, but not change the plan."));
    await render();
    await click(button("Ask for a decision"));
    await type(container.querySelector<HTMLInputElement>("#nx-ask-title")!, "Pick a date");
    await click(button("Ask for the decision"));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe("Stakeholders can look and approve, but not change the plan.");
  });

  it("points to the Team page when no one outside the team is listed", async () => {
    mocks.listStakeholders.mockResolvedValue({ stakeholders: [] });
    await render();
    await click(button("Ask for a decision"));
    expect(container.querySelector('a[href="/next/projects/p1/team"]')).not.toBeNull();
  });
});

describe("Confirming a decision", () => {
  it("shows the answers so far and confirms one, with Undo", async () => {
    await render();
    await click(button("Open: Approve the shortlist"));
    expect(text()).toContain("Three vendors made it through.");
    expect(text()).toContain("Dana Ruiz chose Approve, Dec 3");
    mocks.listDecisions.mockResolvedValue({ decisions: [{ ...WAITING, status: "resolved", chosen_option: "Approve", responder_name: "Dana Ruiz" }] });
    await click(button("Confirm Dana Ruiz's answer: Approve"));
    expect(mocks.confirmDecision).toHaveBeenCalledWith("d1", { recordId: "rec1" });
    expect(text()).toContain("Decision confirmed");
    expect(text()).toContain("No decisions waiting");
    await click(button("Undo"));
    expect(mocks.reopenDecision).toHaveBeenCalledWith("d1");
  });

  it("records an answer directly from the decision's choices", async () => {
    await render();
    await click(button("Open: Approve the shortlist"));
    await click(button("Record decision"));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe("Choose what was decided.");
    await choose(container.querySelector<HTMLSelectElement>(".nx-dec-own select")!, "Reject");
    await click(button("Record decision"));
    expect(mocks.confirmDecision).toHaveBeenCalledWith("d1", { chosenOption: "Reject" });
  });

  it("offers the link to send again", async () => {
    await render();
    await click(button("Open: Approve the shortlist"));
    expect(container.querySelector<HTMLInputElement>("#nx-dec-link-d1")!.value).toBe(`${window.location.origin}/d/tok123`);
    await click(button("Copy link"));
    expect(text()).toMatch(/Link copied\.|Select the link and copy it\./);
  });

  it("is view only while paused: no asking, no confirming", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    await render();
    expect(button("Ask for a decision")).toBeUndefined();
    await click(button("Open: Approve the shortlist"));
    expect(text()).toContain("Dana Ruiz chose Approve");
    expect(button("Confirm Dana Ruiz's answer: Approve")).toBeUndefined();
    expect(button("Record decision")).toBeUndefined();
  });
});

describe("Managing a decision (v254)", () => {
  it("edits the wording, choices and date in place, and the link stays the same", async () => {
    await render();
    await click(button("Open: Approve the shortlist"));
    await click(button("Edit: Approve the shortlist"));
    const title = container.querySelector<HTMLInputElement>("#nx-dec-title-d1")!;
    expect(title.value).toBe("Approve the shortlist");
    await type(title, "  ");
    await click(button("Save changes"));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe("Write what needs deciding.");
    expect(mocks.updateDecision).not.toHaveBeenCalled();
    await type(title, "Approve the final shortlist");
    await type(container.querySelector<HTMLInputElement>("#nx-dec-options-d1")!, "Approve, Reject, Ask for more");
    await click(button("Save changes"));
    expect(mocks.updateDecision).toHaveBeenCalledWith("d1", { title: "Approve the final shortlist", context: "Three vendors made it through.", options: ["Approve", "Reject", "Ask for more"], deadline: null });
    expect(text()).toContain("Decision updated");
    expect(text()).toContain("The link stays the same.");
  });

  it("stops sharing only after saying what happens, and Keep sharing changes nothing", async () => {
    await render();
    await click(button("Open: Approve the shortlist"));
    await click(button("Stop sharing the link: Approve the shortlist"));
    expect(text()).toContain("The link stops working at once, for anyone who has it.");
    await click(button("Keep sharing"));
    expect(mocks.rotateDecisionShareLink).not.toHaveBeenCalled();
    await click(button("Stop sharing the link: Approve the shortlist"));
    await click(button("Switch the link off"));
    expect(mocks.rotateDecisionShareLink).toHaveBeenCalledWith("d1");
    expect(text()).toContain("Old link switched off");
  });

  it("says plainly when the link could not be switched off", async () => {
    mocks.rotateDecisionShareLink.mockRejectedValue(new Error("boom"));
    await render();
    await click(button("Open: Approve the shortlist"));
    await click(button("Stop sharing the link: Approve the shortlist"));
    await click(button("Switch the link off"));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(text()).not.toContain("Old link switched off");
  });

  it("deletes a decision with Undo", async () => {
    await render();
    await click(button("Open: Approve the shortlist"));
    mocks.listDecisions.mockResolvedValue({ decisions: [] });
    await click(button("Delete: Approve the shortlist"));
    expect(mocks.deleteDecision).toHaveBeenCalledWith("d1");
    expect(text()).toContain("Decision deleted");
    await click(button("Undo"));
    expect(mocks.restoreDecision).toHaveBeenCalledWith("d1");
  });

  it("a settled decision can stop sharing and be deleted, but not edited", async () => {
    mocks.listDecisions.mockResolvedValue({ decisions: [{ ...WAITING, status: "resolved", chosen_option: "Approve", responder_name: "Dana Ruiz", outcome_confirmed_at: "2026-12-04T00:00:00Z" }] });
    await render();
    expect(button("Edit: Approve the shortlist")).toBeUndefined();
    expect(button("Stop sharing the link: Approve the shortlist")).toBeDefined();
    expect(button("Delete: Approve the shortlist")).toBeDefined();
  });

  it("is not offered while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    await render();
    await click(button("Open: Approve the shortlist"));
    expect(button("Edit: Approve the shortlist")).toBeUndefined();
    expect(button("Stop sharing the link: Approve the shortlist")).toBeUndefined();
    expect(button("Delete: Approve the shortlist")).toBeUndefined();
  });
});
