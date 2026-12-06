// @vitest-environment jsdom
//
// "Weekly sync": the cross-project status lines, asks queue and recap.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", email: "t@x.co", plan: "free" }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const m = vi.hoisted(() => ({
  getWeeklySync: vi.fn(),
  listSyncTemplates: vi.fn(),
  createSyncTemplate: vi.fn(),
  updateSyncTemplate: vi.fn(),
  deleteSyncTemplate: vi.fn(),
}));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, ...m } };
});

import WeeklySync from "../pages/WeeklySync";
import { ConfirmProvider } from "../components/ConfirmDialog";

const DATA = {
  projects: [
    {
      id: "p1", name: "Website Relaunch", health: "at_risk", statedHealth: "on_track",
      statedAt: "2026-11-01T09:00:00Z", lastActivityAt: null, overdueTasks: 2, openDecisions: 1,
      // R3: the engine's reason codes ride the payload; the page's
      // Wins/Blockers pre-fill is built from them.
      healthReasons: [{ code: "overdue_tasks", count: 2 }],
    },
    {
      id: "p2", name: "Office Move", health: "off_track", statedHealth: null,
      statedAt: null, lastActivityAt: null, overdueTasks: 0, openDecisions: 0,
      healthReasons: [{ code: "high_issues", count: 1 }],
    },
  ],
  asks: [
    {
      id: "a1", projectId: "p1", projectName: "Website Relaunch", title: "Pick a vendor",
      context: "We need a call on the vendor before the budget locks.", deadline: "2026-11-12",
      createdAt: "2026-10-29T12:00:00Z", recipients: ["Amy Approver", "Zoe Sponsor"],
    },
    {
      id: "a2", projectId: "p2", projectName: "Office Move", title: "Hire a designer",
      context: null, deadline: null, createdAt: "2026-10-30T12:00:00Z", recipients: [],
    },
  ],
};

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  m.getWeeklySync.mockReset();
  m.listSyncTemplates.mockReset();
  m.listSyncTemplates.mockResolvedValue({ templates: [] });
  m.createSyncTemplate.mockReset();
  m.createSyncTemplate.mockImplementation(async (audience: string, name: string, sections: unknown) => ({
    template: { id: "t-new", audience, name, sections, created_at: "2026-12-06T00:00:00Z", updated_at: "2026-12-06T00:00:00Z" },
  }));
  m.updateSyncTemplate.mockReset();
  m.updateSyncTemplate.mockImplementation(async (id: string, patch: Record<string, unknown>) => ({
    template: { id, audience: "executive", name: patch.name ?? "Board pack", sections: patch.sections ?? { order: [], off: [] }, created_at: "2026-12-06T00:00:00Z", updated_at: "2026-12-06T00:00:00Z" },
  }));
  m.deleteSyncTemplate.mockReset();
  m.deleteSyncTemplate.mockResolvedValue({ ok: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

async function renderPage() {
  await act(async () => { root.render(<ConfirmProvider><MemoryRouter initialEntries={["/app/sync"]}><WeeklySync /></MemoryRouter></ConfirmProvider>); });
}

describe("Weekly sync", () => {
  it("renders a status line per project, composed from the payload", async () => {
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    // v156: asserted as two fragments -- the composed line can also carry
    // a "No update in N days" claim between them once the fixture's
    // statedAt (2026-11-01) is a week or more in the past, which made the
    // single-string version fail on the calendar rather than on behavior
    // (it was already red at the v155 base for exactly that reason; the
    // quiet claim itself is pinned deterministically in syncRecap.test.ts).
    // R3: the line leads with the verdict and quotes the stated status.
    expect(container.textContent).toContain("At risk. You said On track · Nov 1, 2026.");
    expect(container.textContent).toContain("2 tasks past due. 1 decision waiting.");
    expect(container.textContent).toContain("Off track.");
    expect(container.querySelector('a[href="/app/projects/p1"]')?.textContent).toContain("Website Relaunch");
    expect(container.querySelector(".tw-sub")?.textContent).toContain("2 projects · 2 asks waiting");
  });

  it("renders the asks queue with project, needed-by, waiting-on and decisions-tab links", async () => {
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const askLink = container.querySelector('a[href="/app/projects/p1?tab=decisions"]');
    expect(askLink?.textContent).toContain("Pick a vendor");
    expect(askLink?.textContent).toContain("Website Relaunch");
    expect(askLink?.textContent).toContain("Needed by Nov 12, 2026");
    expect(askLink?.textContent).toContain("waiting");
    expect(askLink?.textContent).toContain("Waiting on: Amy Approver, Zoe Sponsor");
    expect(askLink?.textContent).toContain("We need a call on the vendor");
    const undated = container.querySelector('a[href="/app/projects/p2?tab=decisions"]');
    expect(undated?.textContent).toContain("No date set");
    expect(undated?.textContent).not.toContain("Waiting on:");
  });

  it("shows the formatted recap card built from the same payload (v167)", async () => {
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const card = container.querySelector(".sync-recap-card");
    expect(card?.textContent).toContain("Weekly sync recap");
    // The Checked-in prose groups by ENGINE VERDICT — Website Relaunch
    // stated on track but computes at risk, so it reads as at risk (the
    // same grouping the copied recap counts by; R3, reversing v156).
    expect(card?.textContent).toContain("Website Relaunch is at risk.");
    expect(card?.textContent).toContain("Office Move is off track.");
    expect(card?.textContent).toContain("Pick a vendor");
    expect(card?.textContent).toContain("(Website Relaunch)");
    expect(card?.textContent).toContain("needed by Nov 12, 2026");
    expect(card?.textContent).toContain("Hire a designer");
    expect(card?.textContent).toContain("no date set");
  });

  it("shows the stat strip counted from the payload and the drafts (v167)", async () => {
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const stats = new Map(
      Array.from(container.querySelectorAll(".sync-stat")).map((el) => [
        el.querySelector(".sync-stat-label")?.textContent,
        el.querySelector(".sync-stat-value")?.textContent,
      ]),
    );
    expect(stats.get("Asks waiting")).toBe("2");
    // Pre-fill (R3): NO wins — neither project is engine-on-track
    // (Website Relaunch's stated on-track no longer counts), and two
    // blockers, one per project's engine reasons.
    expect(stats.get("Wins logged")).toBe("0");
    expect(stats.get("Blockers open")).toBe("2");
    expect(stats.has("Projects checked in")).toBe(true);
    expect(stats.has("Oldest ask, in days")).toBe(true);
  });

  it("copies the recap and confirms briefly", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Copy recap");
    expect(button).toBeTruthy();
    await act(async () => { button!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0][0])).toContain("Asks waiting:");
    expect(button!.textContent).toBe("Copied");
  });

  it("pre-fills the Wins / Blockers / Next week bullet editors from the payload, and the edits reach the copied recap (v160, F-23; v167 bullets)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const editorFor = (title: string) =>
      Array.from(container.querySelectorAll(".sync-editor")).find(
        (el) => el.querySelector(".sync-editor-title")?.textContent === title,
      );
    const wins = editorFor("Wins");
    const blockers = editorFor("Blockers");
    // R3 pre-fill: Wins starts EMPTY for this payload (no project is
    // engine-on-track — the stated on-track does not make a win), and
    // Blockers carries each project's engine reasons.
    expect(wins?.textContent).toContain("Nothing here yet");
    expect(blockers?.textContent).toContain("Office Move: 1 high issue");
    expect(blockers?.textContent).toContain("Website Relaunch: 2 tasks overdue");
    // Edit a blockers line the way a user does: click it, retype, Enter.
    const line = Array.from(blockers!.querySelectorAll<HTMLButtonElement>(".sync-bullet-text")).find(
      (b) => b.textContent === "Office Move: 1 high issue",
    );
    await act(async () => { line!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const input = blockers!.querySelector<HTMLInputElement>(".sync-bullet-input");
    expect(input?.value).toBe("Office Move: 1 high issue");
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "Vendor signed");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(blockers!.textContent).toContain("Vendor signed");
    expect(container.querySelector(".sync-recap-card")?.textContent).toContain("Vendor signed");
    // Remove a blockers line with its × button.
    const doomed = Array.from(blockers!.querySelectorAll(".sync-bullet")).find(
      (li) => li.textContent?.includes("Website Relaunch: 2 tasks overdue"),
    );
    const removeBtn = doomed!.querySelector<HTMLButtonElement>(".sync-bullet-remove");
    await act(async () => { removeBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(blockers!.textContent).not.toContain("Website Relaunch: 2 tasks overdue");
    // The copied recap carries the edit and the removal, and no Wins
    // section at all (it is empty).
    const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Copy recap");
    await act(async () => { button!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const copied = String(writeText.mock.calls[0][0]);
    expect(copied).toContain("Blockers:");
    expect(copied).toContain("- Vendor signed");
    expect(copied).not.toContain("Wins:");
    expect(copied).not.toContain("Website Relaunch is on track");
    expect(copied).not.toContain("- Website Relaunch: 2 tasks overdue");
  });

  it("explains the empty states when there are no projects and no asks", async () => {
    m.getWeeklySync.mockResolvedValue({ projects: [], asks: [] });
    await renderPage();
    expect(container.textContent).toContain("No active projects.");
    expect(container.textContent).toContain("No asks waiting.");
  });

  it("shows an error when the sync can't be loaded", async () => {
    m.getWeeklySync.mockRejectedValue(new Error("boom"));
    await renderPage();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Couldn't load your weekly sync.");
  });

  it("puts a Weekly Sync link in the sidebar", async () => {
    m.getWeeklySync.mockResolvedValue({ projects: [], asks: [] });
    await renderPage();
    expect(container.querySelector('a[href="/app/sync"]')?.textContent).toContain("Weekly Sync");
  });

  it("switches the recap to the Executive report, and a clicked tile drills in at executive depth (v215)", async () => {
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const audBtn = (label: string) =>
      Array.from(container.querySelectorAll(".sync-aud-btn")).find((b) => b.textContent === label);
    await act(async () => { audBtn("Executive")!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const card = container.querySelector(".sync-recap-card");
    expect(card?.textContent).toContain("Decisions needed");
    expect(card?.textContent).toContain("Pick a vendor");
    expect(card?.textContent).toContain("Exceptions");
    // Both fixture projects are non-green, so both are exceptions; the
    // recap's team blocks are gone in this view.
    expect(card?.textContent).not.toContain("Checked in");
    // Clicking "At risk" opens the drill-in: that project, its verdict
    // and reasons — and not the other project (audience depth).
    const tile = Array.from(card!.querySelectorAll(".sync-stat-btn")).find((b) => b.textContent?.includes("At risk"));
    await act(async () => { tile!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const detail = card!.querySelector(".sync-detail");
    expect(detail?.textContent).toContain("Website Relaunch");
    expect(detail?.textContent).toContain("At risk.");
    expect(detail?.textContent).not.toContain("Office Move");
    // A second click closes it.
    await act(async () => { tile!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(card!.querySelector(".sync-detail")).toBeNull();
  });

  it("switches to the Sponsor report: one card per project, waiting decisions first (v215)", async () => {
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const audBtn = (label: string) =>
      Array.from(container.querySelectorAll(".sync-aud-btn")).find((b) => b.textContent === label);
    await act(async () => { audBtn("Sponsor")!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const cards = container.querySelectorAll(".sync-sponsor-card");
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain("Website Relaunch");
    expect(cards[0].textContent).toContain("Waiting on a decision");
    expect(cards[0].textContent).toContain("Pick a vendor");
    // Each card carries only its own project's asks: Office Move's card
    // waits on "Hire a designer", not on Website Relaunch's vendor pick.
    expect(cards[1].textContent).toContain("Hire a designer");
    expect(cards[1].textContent).not.toContain("Pick a vendor");
  });

  it("copies the Executive text while the Executive report is showing (v215)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const audBtn = Array.from(container.querySelectorAll(".sync-aud-btn")).find((b) => b.textContent === "Executive");
    await act(async () => { audBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Copy recap");
    await act(async () => { button!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const copied = String(writeText.mock.calls[0][0]);
    expect(copied).toContain("— Executive");
    expect(copied).toContain("Decisions needed:");
    expect(copied).toContain("1. Pick a vendor (Website Relaunch)");
    expect(copied).not.toContain("Asks waiting:");
  });

  it("steps an eight-figure sponsor value down a size, and an empty sponsor card gets its line (v215.1)", async () => {
    m.getWeeklySync.mockResolvedValue({
      projects: [
        { id: "big", name: "Big Build", health: "at_risk", statedHealth: null, statedAt: null, lastActivityAt: null, overdueTasks: 0, openDecisions: 0, bac: 12470000, spent: 386000, forecast: 2218861, tasksDone: 17, tasksTotal: 100, percentComplete: 0.17 },
        { id: "quiet", name: "Quiet Project", health: "on_track", statedHealth: null, statedAt: null, lastActivityAt: null, overdueTasks: 0, openDecisions: 0 },
      ],
      asks: [],
    });
    await renderPage();
    const audBtn = Array.from(container.querySelectorAll(".sync-aud-btn")).find((b) => b.textContent === "Sponsor");
    await act(async () => { audBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const valueFor = (text: string) =>
      Array.from(container.querySelectorAll(".sync-stat-value")).find((el) => el.textContent === text);
    // The 11-character budget steps down; the 10-character forecast does not.
    expect(valueFor("$12,470,000")?.classList.contains("long")).toBe(true);
    expect(valueFor("$2,218,861")?.classList.contains("long")).toBe(false);
    const cards = container.querySelectorAll(".sync-sponsor-card");
    expect(cards[1].textContent).toContain("Nothing outstanding.");
    expect(cards[0].textContent).not.toContain("Nothing outstanding.");
  });

  it("pins the long-value tile rule in the stylesheet (v215.1)", async () => {
    // @ts-ignore node types are not in the app tsconfig
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("src/index.css", "utf8");
    expect(css).toMatch(/\.sync-stat-value\.long \{[^}]*font-size: 21px/);
    expect(css).toMatch(/^\.sync-stat \{[^}]*min-width: 0/m);
  });

  it("edits the Executive sections: one off, and the copied text follows (v216)", async () => {
    localStorage.clear();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const click = async (el: Element) => {
      await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    };
    const byText = (label: string) =>
      Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label);
    await click(byText("Executive")!);
    await click(byText("Edit sections")!);
    const toggle = Array.from(container.querySelectorAll("button")).find(
      (b) => b.getAttribute("aria-label") === "Exceptions on",
    );
    expect(toggle).toBeTruthy();
    await click(toggle!);
    await click(byText("Done")!);
    const card = container.querySelector(".sync-recap-card");
    expect(card?.textContent).not.toContain("Exceptions");
    expect(card?.textContent).toContain("Decisions needed");
    // The arrangement is saved for this audience.
    const saved = JSON.parse(localStorage.getItem("tasketra:sync:sections:executive") ?? "{}");
    expect(saved.off).toContain("exceptions");
    // And the copied Executive text drops the section too.
    await click(byText("Copy recap")!);
    const copied = String(writeText.mock.calls[0][0]);
    expect(copied).not.toContain("Exceptions:");
    expect(copied).toContain("Decisions needed:");
    localStorage.clear();
  });

  it("reorders sections with the editor arrows (v216)", async () => {
    localStorage.clear();
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const click = async (el: Element) => {
      await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    };
    const byText = (label: string) =>
      Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label);
    await click(byText("Executive")!);
    await click(byText("Edit sections")!);
    const moveDown = Array.from(container.querySelectorAll("button")).find(
      (b) => b.getAttribute("aria-label") === "Move Decisions needed down",
    );
    await click(moveDown!);
    await click(byText("Done")!);
    const card = container.querySelector(".sync-recap-card");
    const text = card?.textContent ?? "";
    expect(text.indexOf("Exceptions")).toBeLessThan(text.indexOf("Decisions needed"));
    localStorage.clear();
  });

  it("saves the current arrangement as a template (v217)", async () => {
    localStorage.clear();
    m.getWeeklySync.mockResolvedValue(DATA);
    await renderPage();
    const click = async (el: Element) => {
      await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    };
    const byText = (label: string) =>
      Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label);
    await click(byText("Executive")!);
    await click(byText("Edit sections")!);
    expect(container.textContent).toContain("No templates yet");
    const input = container.querySelector('input[aria-label="New template name"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "Board pack");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(byText("Save as template")!);
    expect(m.createSyncTemplate).toHaveBeenCalledTimes(1);
    const [aud, name, sections] = m.createSyncTemplate.mock.calls[0] as any[];
    expect(aud).toBe("executive");
    expect(name).toBe("Board pack");
    expect(sections.order).toContain("exceptions");
    // The saved template now lists with its actions.
    expect(container.textContent).toContain("Board pack");
    expect(byText("Apply")).toBeTruthy();
    expect(byText("Update")).toBeTruthy();
    expect(byText("Rename")).toBeTruthy();
    expect(byText("Delete")).toBeTruthy();
    localStorage.clear();
  });

  it("applies a saved template to the arrangement (v217)", async () => {
    localStorage.clear();
    m.getWeeklySync.mockResolvedValue(DATA);
    m.listSyncTemplates.mockResolvedValue({
      templates: [
        {
          id: "t1", audience: "executive", name: "Exceptions first",
          sections: { order: ["counts", "exceptions", "decisions", "milestones", "wins", "blockers"], off: ["decisions"] },
          created_at: "2026-12-06T00:00:00Z", updated_at: "2026-12-06T00:00:00Z",
        },
      ],
    });
    await renderPage();
    const click = async (el: Element) => {
      await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    };
    const byText = (label: string) =>
      Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label);
    await click(byText("Executive")!);
    await click(byText("Edit sections")!);
    expect(container.textContent).toContain("Exceptions first");
    await click(byText("Apply")!);
    await click(byText("Done")!);
    const card = container.querySelector(".sync-recap-card");
    const text = card?.textContent ?? "";
    expect(text).toContain("Exceptions");
    expect(text).not.toContain("Decisions needed");
    expect(text.indexOf("Exceptions")).toBeGreaterThan(-1);
    const saved = JSON.parse(localStorage.getItem("tasketra:sync:sections:executive") ?? "{}");
    expect(saved.off).toContain("decisions");
    expect(saved.order.indexOf("exceptions")).toBeLessThan(saved.order.indexOf("decisions"));
    localStorage.clear();
  });
});
