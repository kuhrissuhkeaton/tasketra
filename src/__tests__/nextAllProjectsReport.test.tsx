// @vitest-environment jsdom
//
// Reports > All my projects: the week across every project, for the team,
// leadership or a sponsor. Replaces the classic Weekly sync page.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = {
  getPortfolio: vi.fn(), getWeeklySync: vi.fn(), getStage: vi.fn(), listRisks: vi.fn(), listDecisions: vi.fn(), listTasks: vi.fn(), listReportSchedules: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Reports from "../next/pages/Reports";
import { ToastProvider } from "../next/Toast";
import { ToNext } from "../App";
import { rollupBlocks } from "../next/weeklyRollup";
import { WHERE_MOVED } from "../next/help";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

const SYNC = {
  projects: [
    { id: "p1", name: "Intake Portal", health: "on_track", statedHealth: "on_track", statedAt: new Date().toISOString(), lastActivityAt: new Date().toISOString(), overdueTasks: 0, openDecisions: 0, healthReasons: [] },
    { id: "p2", name: "Benefits Case Management", health: "at_risk", statedHealth: null, statedAt: null, lastActivityAt: new Date().toISOString(), overdueTasks: 3, openDecisions: 1, highRisks: 1, openRisks: 2, topRisks: ["Vendor may slip"], healthReasons: [] },
  ],
  asks: [{ id: "d1", projectId: "p2", projectName: "Benefits Case Management", title: "Approve the vendor contract", context: null, deadline: null, createdAt: new Date().toISOString(), recipients: ["Dana"] }],
  milestones: [],
  overdueTasks: [],
};

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  window.localStorage.clear();
  mocks.getPortfolio.mockResolvedValue({ projects: [{ id: "p1", name: "Intake Portal", closed_at: null }, { id: "p2", name: "Benefits Case Management", closed_at: null }] });
  mocks.getWeeklySync.mockResolvedValue(SYNC);
  mocks.listReportSchedules.mockResolvedValue({ schedules: [] });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = async () => { for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function render(url = "/next/reports?project=all") {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[url]}><ToastProvider><Routes><Route path="/next/reports" element={<Reports />} /></Routes></ToastProvider></MemoryRouter>);
  });
  await flush();
}
const preview = () => container.querySelector("[aria-label='Report: all my projects']")?.textContent ?? "";
const chip = (t: string) => [...container.querySelectorAll("[role=radio]")].find((b) => b.textContent === t) as HTMLButtonElement;
const checkbox = (label: string) => [...container.querySelectorAll("label")].find((l) => l.textContent === label)!.querySelector("input") as HTMLInputElement;

describe("rollupBlocks", () => {
  it("turns the recap text into a title and groups, keeping the text's order", () => {
    const { title, groups } = rollupBlocks("Weekly sync — December 9, 2026\n2 projects: 1 on track.\n\n- A: On track.\n\nB — At risk.\nWaiting on a decision:\n- Approve it\nStatus: 3 tasks past due\n");
    expect(title).toBe("Weekly sync — December 9, 2026");
    expect(groups).toEqual([
      [{ kind: "text", text: "2 projects: 1 on track." }],
      [{ kind: "list", items: ["A: On track."] }],
      [
        { kind: "text", text: "B — At risk." },
        { kind: "heading", text: "Waiting on a decision" },
        { kind: "list", items: ["Approve it"] },
        { kind: "text", text: "Status: 3 tasks past due" },
      ],
    ]);
  });
});

describe("All my projects in Reports", () => {
  it("leads the project picker and shows the week for the team", async () => {
    await render();
    const select = container.querySelector("#nx-rb-project") as HTMLSelectElement;
    expect(select.options[0].textContent).toBe("All my projects (weekly summary)");
    expect(select.value).toBe("all");
    expect(mocks.getWeeklySync).toHaveBeenCalledTimes(1);
    expect(mocks.getStage).not.toHaveBeenCalled();
    expect(preview()).toContain("Intake Portal: On track.");
    expect(preview()).toContain("Approve the vendor contract (Benefits Case Management)");
  });

  it("starts the week's notes from the projects, and edits show in the preview", async () => {
    await render();
    const wins = container.querySelector("#nx-rollup-wins") as HTMLTextAreaElement;
    expect(container.querySelector("label[for=nx-rollup-wins]")!.textContent).toBe("Wins");
    expect(wins.value).toContain("Intake Portal is on track");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(wins, "Pilot signed off");
      wins.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(preview()).toContain("Pilot signed off");
  });

  it("writes a shorter version for leadership and a focused one for a sponsor", async () => {
    await render();
    await act(async () => { chip("Leadership").click(); });
    expect(preview()).toContain("Decisions needed");
    expect(container.querySelector("#nx-rollup-wins")).toBeNull();
    await act(async () => { chip("A sponsor").click(); });
    expect(preview()).toContain("Waiting on a decision");
    expect(preview()).toContain("Vendor may slip");
  });

  it("leaves out a section that is switched off, and remembers the choice", async () => {
    await render();
    await act(async () => { checkbox("Waiting on").click(); });
    expect(preview()).not.toContain("Approve the vendor contract");
    expect(window.localStorage.getItem("tasketra:sync:sections:team")).toContain("waiting_on");
  });

  it("copies the text, and says scheduled email is one project at a time", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    await render();
    await act(async () => { [...container.querySelectorAll("button")].find((b) => b.textContent === "Copy as text")!.click(); });
    expect(writeText.mock.calls[0][0]).toMatch(/^Weekly sync — /);
    expect(container.textContent).toContain("Emailing on a schedule works one project at a time.");
  });

  it("offers to try again when the week can't load", async () => {
    mocks.getWeeklySync.mockRejectedValue(new Error("down"));
    await render();
    expect(container.querySelector("[role=alert]")).not.toBeNull();
  });

  it("switching to one project goes back to the one-project report", async () => {
    mocks.getPortfolio.mockResolvedValue({ projects: [{ id: "p1", name: "Intake Portal", closed_at: null }] });
    await render("/next/reports?project=p1");
    expect((container.querySelector("#nx-rb-project") as HTMLSelectElement).value).toBe("p1");
    expect(mocks.getWeeklySync).not.toHaveBeenCalled();
  });
});

describe("the classic Weekly sync address", () => {
  it("opens All my projects in Reports", async () => {
    const app = (await import("node:fs" as string)).readFileSync("src/App.tsx", "utf8") as string;
    expect(app).toContain('<Route path="/app/sync" element={<ToNext to="/reports?project=all" />} />');
    expect(app).not.toMatch(/pages\/WeeklySync"/);
    const Where = () => { const l = useLocation(); return <span data-where>{l.pathname + l.search}</span>; };
    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/app/sync"]}><Routes>
        <Route path="/app/sync" element={<ToNext to="/reports?project=all" />} />
        <Route path="/next/*" element={<Where />} />
      </Routes></MemoryRouter>);
    });
    expect(container.querySelector("[data-where]")!.textContent).toBe("/next/reports?project=all");
    expect(WHERE_MOVED.find((m) => m.was === "Weekly sync")?.to).toBe("/next/reports?project=all");
  });
});
