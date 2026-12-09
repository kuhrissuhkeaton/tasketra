// @vitest-environment jsdom
//
// The decision record (new design): every settled decision, oldest first,
// ready to print. Replaces the classic Export page, whose address forwards here.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const mocks = { getProject: vi.fn(), listDecisions: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import DecisionRecord, { decidedInOrder, decidedLine } from "../next/pages/DecisionRecord";
import { newProjectHref } from "../next/project";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

const base = {
  context: null, options: [], deadline: null, public_token: "t", created_at: "2026-11-01T10:00:00Z",
  chosen_option: null, responder_name: null, responded_at: null, outcome_confirmed_at: null, records: [], recipients: [],
};
const D = (o: Record<string, unknown>) => ({ ...base, ...o }) as any;
const DECISIONS = [
  D({ id: "d2", title: "Pick a vendor", status: "resolved", chosen_option: "Acme", responder_name: "Dana Ruiz", responded_at: "2026-12-03T15:00:00Z", context: "Two bids came in." }),
  D({ id: "d1", title: "Launch date", status: "resolved", chosen_option: "March 2", meeting: { id: "m1", title: "Steering committee", date: "2026-11-20" }, outcome_confirmed_at: "2026-11-20T09:00:00Z", owner: { id: "s1", name: "Sam Lee", role: null } }),
  D({ id: "d3", title: "Budget top-up", status: "open" }),
];

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Intake Portal" } });
  mocks.listDecisions.mockResolvedValue({ decisions: DECISIONS });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function page() {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/next/projects/p1/decision-record"]}>
        <Routes><Route path="/next/projects/:id/decision-record" element={<DecisionRecord />} /></Routes>
      </MemoryRouter>,
    );
  });
  await flush();
}

describe("Decision record", () => {
  it("keeps only settled decisions, oldest first, and says who and when in words", () => {
    const list = decidedInOrder(DECISIONS);
    expect(list.map((d) => d.id)).toEqual(["d1", "d2"]);
    expect(decidedLine(list[0])).toBe("Decided at Steering committee, Nov 20");
    expect(decidedLine(list[1])).toBe("Decided by Dana Ruiz on Dec 3, 2026");
    expect(decidedLine(D({ title: "x" }))).toBe("Decided");
  });

  it("lists each decision with what was chosen, and offers print", async () => {
    await page();
    expect(container.querySelector("h1")!.textContent).toBe("Decision record");
    expect(container.textContent).toContain("2 decisions settled");
    const items = [...container.querySelectorAll(".nx-drec-list li")].map((li) => li.textContent);
    expect(items[0]).toContain("Launch date");
    expect(items[0]).toContain("Chosen: March 2");
    expect(items[0]).toContain("Owner: Sam Lee");
    expect(items[1]).toContain("Two bids came in.");
    expect(container.textContent).not.toContain("Budget top-up");
    const print = [...container.querySelectorAll("button")].find((b) => b.textContent === "Print or save as PDF")!;
    const spy = vi.spyOn(window, "print").mockImplementation(() => {});
    await act(async () => { print.click(); });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("says so kindly when nothing has been decided yet", async () => {
    mocks.listDecisions.mockResolvedValue({ decisions: [DECISIONS[2]] });
    await page();
    expect(container.textContent).toContain("No decisions settled yet");
    expect(([...container.querySelectorAll("button")].find((b) => b.textContent === "Print or save as PDF") as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers to try again when it can't load", async () => {
    mocks.listDecisions.mockRejectedValue(new Error("nope"));
    await page();
    expect(container.textContent).toContain("decision record");
    expect(container.textContent).not.toContain("nope");
  });

  it("the classic Export address opens the decision record", () => {
    expect(newProjectHref("p1", "export")).toBe("/next/projects/p1/decision-record");
  });
});
