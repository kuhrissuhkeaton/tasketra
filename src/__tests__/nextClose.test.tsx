// @vitest-environment jsdom
//
// Closing a project in the new design: facts beside each checklist item,
// ticks and notes save, lessons add in place, closing asks once and never
// blocks, reopening works, and people who can't manage the project read only.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const auth = vi.hoisted(() => ({ user: { id: "u1", email: "me@example.com", plan: "active", emailVerified: true } as any }));
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, loading: false, refresh: async () => {}, logout: async () => {} }),
}));

const mocks = {
  getProject: vi.fn(), listLessons: vi.fn(), listRisks: vi.fn(), listIssues: vi.fn(), getBudget: vi.fn(),
  getCharterApproval: vi.fn(), listDocuments: vi.fn(), updateProject: vi.fn(), setProjectClosed: vi.fn(), createLesson: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Close from "../next/pages/Close";
import { ToastProvider } from "../next/Toast";
import { CLOSURE_ITEMS, closureFact, closureNeedsLook, type ClosureFacts } from "../next/closure";
import { newProjectHref } from "../next/project";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

const baseProject = (o: any = {}) => ({
  id: "p1", name: "Intake Portal", can_manage: true, closed_at: null,
  closure_checklist: { finalLessons: true }, closure_notes: "",
  charter: { purpose: "Replace the paper intake form.", success: "90% of intakes online." }, ...o,
});
const budget = (total: number | null, spent: number) => ({
  budgetAtCompletion: total, contingencyReserve: null, costEntries: [], taskStats: { totalTasks: 0, doneTasks: 0, dueTasks: 0 },
  metrics: { pvPercent: null, evPercent: null, ac: spent, pv: null, ev: null, cv: null, sv: null, cpi: null, spi: null, eac: null, vac: null, tcpi: null },
});

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  auth.user = { id: "u1", email: "me@example.com", plan: "active", emailVerified: true };
  mocks.getProject.mockResolvedValue({ project: baseProject() });
  mocks.listLessons.mockResolvedValue({ lessons: [{ id: "l1" }, { id: "l2" }] });
  mocks.listRisks.mockResolvedValue({ risks: [{ status: "open" }, { status: "resolved" }] });
  mocks.listIssues.mockResolvedValue({ issues: [] });
  mocks.getBudget.mockResolvedValue(budget(45000, 42300));
  mocks.getCharterApproval.mockResolvedValue({ approval: { status: "approved", responderName: "Dana Lee" } });
  mocks.listDocuments.mockResolvedValue({ documents: [{}, {}, {}] });
  mocks.updateProject.mockResolvedValue({ project: {} });
  mocks.setProjectClosed.mockResolvedValue({ ok: true });
  mocks.createLesson.mockResolvedValue({ lesson: {} });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function render() {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/next/projects/p1/close"]}><ToastProvider><Routes><Route path="/next/projects/:id/close" element={<Close />} /></Routes></ToastProvider></MemoryRouter>);
  });
  await flush();
}
const text = () => container.textContent ?? "";
const button = (t: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === t) as HTMLButtonElement;
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("closure facts in words", () => {
  const f: ClosureFacts = { lessons: 0, openRisks: 2, openIssues: 1, budget: { total: 1000, spent: 1200 }, approval: null, files: 1 };
  it("say what the project shows for each item", () => {
    expect(closureFact("finalLessons", f)).toBe("No lessons recorded yet.");
    expect(closureFact("openItemsResolved", f)).toBe("2 risks and 1 issue still open.");
    expect(closureFact("budgetReconciled", f)).toBe("Spent $1,200 of $1,000, $200 over.");
    expect(closureFact("stakeholderSignoff", f)).toBe("The charter was never sent for approval.");
    expect(closureFact("documentsArchived", f)).toBe("1 file on this project.");
  });
  it("flag what needs a second look, and stay quiet when a fact couldn't load", () => {
    expect(CLOSURE_ITEMS.filter((i) => closureNeedsLook(i.key, f)).map((i) => i.key)).toEqual(["finalLessons", "openItemsResolved", "budgetReconciled", "stakeholderSignoff"]);
    expect(closureFact("openItemsResolved", { ...f, openRisks: null })).toBeNull();
    expect(closureFact("stakeholderSignoff", { ...f, approval: undefined })).toBeNull();
  });
  it("keep the five keys past closure records were saved under", () => {
    expect(CLOSURE_ITEMS.map((i) => i.key)).toEqual(["finalLessons", "openItemsResolved", "budgetReconciled", "stakeholderSignoff", "documentsArchived"]);
  });
  it("old closure links open this page", () => {
    expect(newProjectHref("p1", "closure")).toBe("/next/projects/p1/close");
  });
});

describe("Close the project", () => {
  it("shows each item with its fact, labeled checkboxes, and the charter check", async () => {
    await render();
    expect(container.querySelector("h1")!.textContent).toBe("Close the project");
    expect(text()).toContain("1 of 5 done");
    expect(text()).toContain("2 lessons recorded.");
    expect(text()).toContain("1 risk still open.");
    expect(text()).toContain("Spent $42,300 of $45,000.");
    expect(text()).toContain("Charter approved by Dana Lee.");
    expect(text()).toContain("3 files on this project.");
    expect(text()).toContain("Replace the paper intake form.");
    const boxes = [...container.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    expect(boxes).toHaveLength(5);
    boxes.forEach((b) => expect(container.querySelector(`label[for="${b.id}"]`)).not.toBeNull());
    const open = container.querySelector("#nx-close-fact-openItemsResolved")!;
    expect(open.className).toContain("nx-warn");
  });

  it("saves a tick, and puts it back if saving fails", async () => {
    await render();
    const box = container.querySelector<HTMLInputElement>("#nx-close-budgetReconciled")!;
    await act(async () => { box.click(); });
    await flush();
    expect(mocks.updateProject).toHaveBeenCalledWith("p1", { closureChecklist: { finalLessons: true, budgetReconciled: true } });
    mocks.updateProject.mockRejectedValueOnce(new Error("x"));
    const docs = container.querySelector<HTMLInputElement>("#nx-close-documentsArchived")!;
    await act(async () => { docs.click(); });
    await flush();
    expect(docs.checked).toBe(false);
    expect(container.querySelector("[role=alert]")!.textContent).toContain("Nothing changed");
  });

  it("saves notes when you click away, and adds a lesson in place", async () => {
    await render();
    const notes = container.querySelector<HTMLTextAreaElement>("#nx-close-notes-box")!;
    await act(async () => { type(notes, "Handed over to operations."); });
    await act(async () => { notes.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    await flush();
    expect(mocks.updateProject).toHaveBeenCalledWith("p1", { closureNotes: "Handed over to operations." });
    const lesson = container.querySelector<HTMLInputElement>("#nx-close-lesson")!;
    await act(async () => { type(lesson, "Book steering dates at kickoff"); });
    await act(async () => { container.querySelector<HTMLFormElement>(".nx-close-lesson")!.requestSubmit(); });
    await flush();
    expect(mocks.createLesson).toHaveBeenCalledWith("p1", "Book steering dates at kickoff");
    expect(text()).toContain("3 lessons recorded.");
  });

  it("asks once before closing, never blocks, and can be cancelled", async () => {
    await render();
    expect(text()).toContain("1 of 5 items are done. You can still close.");
    await act(async () => { button("Close project").click(); });
    expect(container.querySelector(".nx-confirm")!.textContent).toContain("Nothing is deleted or locked");
    await act(async () => { button("Cancel").click(); });
    expect(mocks.setProjectClosed).not.toHaveBeenCalled();
    await act(async () => { button("Close project").click(); });
    mocks.getProject.mockResolvedValue({ project: baseProject({ closed_at: "2026-12-09T15:00:00Z" }) });
    await act(async () => { button("Close project").click(); });
    await flush();
    expect(mocks.setProjectClosed).toHaveBeenCalledWith("p1", true);
    expect(container.querySelector("h1")!.textContent).toBe("Closure record");
    expect(text()).toContain("Closed on Dec 9, 2026");
  });

  it("a closed project reads as a record and can be reopened or printed", async () => {
    mocks.getProject.mockResolvedValue({ project: baseProject({ closed_at: "2026-12-01T15:00:00Z", closure_notes: "Delivered on time." }) });
    await render();
    expect(container.querySelectorAll("input[type=checkbox]")).toHaveLength(0);
    expect(text()).toContain("Done");
    expect(text()).toContain("Not done");
    expect(text()).toContain("Delivered on time.");
    expect(button("Print or save as PDF")).toBeTruthy();
    await act(async () => { button("Reopen project").click(); });
    await flush();
    expect(mocks.setProjectClosed).toHaveBeenCalledWith("p1", false);
  });

  it("people who can't manage the project can read but not change it", async () => {
    mocks.getProject.mockResolvedValue({ project: baseProject({ can_manage: false }) });
    await render();
    expect(container.querySelectorAll("input, textarea")).toHaveLength(0);
    expect(button("Close project")).toBeUndefined();
    expect(text()).toContain("The project's managers can close it.");
  });

  it("still opens when a fact can't load, and just leaves that fact out", async () => {
    mocks.getBudget.mockRejectedValue(new Error("down"));
    await render();
    expect(container.querySelector("h1")!.textContent).toBe("Close the project");
    expect(container.querySelector("#nx-close-fact-budgetReconciled")).toBeNull();
  });
});
