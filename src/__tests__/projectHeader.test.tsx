// @vitest-environment jsdom
//
// v227: the project page head is two deliberate parts — a title block
// (the title, with a meta row tight under it carrying the stage pill)
// and the Learn card docked in its own slot at the right. Before v227
// the head was one loose flex row: the title took the full width, the
// stage pill hung in space under it, and the card floated at whatever
// height the wrap left it. These tests pin the new structure on the
// real ProjectHome: the meta row under the title, the verdict and the
// stated check-in joining it (verdict first) when the project has a
// status, the card in its slot, and the title block taking the full
// width when the card is gone.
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

function projectFor(over: Record<string, unknown> = {}) {
  return {
    id: "p1", name: "Header Test Project", description: "A project", is_owner: true,
    size: "standard", approach: "hybrid", show_all_tabs: true, stage: "plan",
    created_at: "2026-09-01T00:00:00Z",
    ...over,
  };
}

// A project with a status: the engine verdict is At risk, and the owner
// stated On track at a check-in — the two facts the meta row carries
// next to the stage pill, verdict first.
const portfolioWithStatus = {
  projects: [
    {
      id: "p1", name: "Header Test Project", stage: "plan", nextUp: null, escalations: [],
      totalTasks: 8, doneTasks: 3, overdueTasks: 0, openRisks: 0, highRisks: 0,
      openIssues: 0, highIssues: 0, cpi: null, spi: null, objectivesCount: 0,
      avgObjectiveProgress: null, health: "at_risk",
      statedHealth: "on_track", statedAt: "2026-12-05T10:00:00.000Z",
    },
  ],
};

let host: HTMLDivElement;
let root: Root;
let errors: string[];
let consoleError: ReturnType<typeof vi.spyOn>;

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
  errors = [];
  consoleError = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(" "));
  });
  // The api layer caches GET responses per URL (the v172 lesson): the
  // portfolio URL is answered differently across these tests.
  clearApiCache();
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host.remove();
  consoleError.mockRestore();
  vi.restoreAllMocks();
});

async function mountProject(tab: string, opts?: { project?: Record<string, unknown>; answerPortfolio?: boolean }) {
  const project = projectFor(opts?.project);
  vi.stubGlobal("fetch", vi.fn((input: unknown) => {
    const url = String(input);
    if (/\/api\/project\?id=/.test(url)) {
      return Promise.resolve(new Response(JSON.stringify({ project }), { status: 200, headers: { "content-type": "application/json" } }));
    }
    if (opts?.answerPortfolio && /\/api\/portfolio\?projectId=/.test(url)) {
      return Promise.resolve(new Response(JSON.stringify(portfolioWithStatus), { status: 200, headers: { "content-type": "application/json" } }));
    }
    return new Promise(() => {}); // everything else stays loading
  }));
  root = createRoot(host, {
    onUncaughtError: (e) => { errors.push(`uncaught: ${e instanceof Error ? e.message + "\n" + e.stack : String(e)}`); },
    onCaughtError: (e) => { errors.push(`caught: ${e instanceof Error ? e.message : String(e)}`); },
  });
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[`/app/projects/p1?tab=${tab}`]}>
        <ConfirmProvider>
          <Routes>
            <Route path="/app/projects/:id" element={<ProjectHome />} />
          </Routes>
        </ConfirmProvider>
      </MemoryRouter>
    );
  });
  // Let the project (and portfolio, when answered) fetches resolve.
  await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
}

const head = () => host.querySelector(".project-page-head")!;
const headMain = () => host.querySelector(".project-head-main")!;
const meta = () => host.querySelector(".project-head-meta")!;

describe("v227 project page head", () => {
  it("title block carries the title, and the meta row tight under it carries the stage pill alone", async () => {
    await mountProject("tasks");
    expect(errors, errors.join("\n---\n")).toEqual([]);
    // The title block is the head's first part and holds the h1.
    expect(head().firstElementChild).toBe(headMain());
    expect(headMain().querySelector("h1")?.textContent).toBe("Header Test Project");
    // The meta row sits inside the title block, after the title.
    expect(meta().parentElement).toBe(headMain());
    expect(headMain().firstElementChild?.tagName).toBe("H1");
    expect(headMain().lastElementChild).toBe(meta());
    const chip = meta().querySelector(".stage-chip");
    expect(chip?.textContent).toBe("Stage: Plan");
    // Kk's correction: no "Plan stage" hint text beside the pill.
    expect(meta().textContent).not.toContain("Plan stage");
    // No status data loaded, so nothing else joins the meta row.
    expect(meta().querySelector(".hs-strip")).toBeNull();
  });

  it("with no Learn card, the title block is the head's only part (full width)", async () => {
    await mountProject("tasks");
    expect(errors, errors.join("\n---\n")).toEqual([]);
    // No doing-tour record and no first-run progress in storage: the
    // card renders nothing, leaving no slot behind.
    expect(head().querySelector(".first-run-checklist")).toBeNull();
    expect([...head().children]).toEqual([headMain()]);
  });

  it("the verdict and the stated check-in join the meta row, verdict first, when the project has a status", async () => {
    await mountProject("tasks", { answerPortfolio: true });
    expect(errors, errors.join("\n---\n")).toEqual([]);
    const strip = meta().querySelector(".hs-strip");
    expect(strip).not.toBeNull();
    // The strip is unboxed in the meta row (the bare variant).
    expect(strip!.classList.contains("hs-bare")).toBe(true);
    // Verdict first, then the stated check-in — the Overview's order.
    const pill = strip!.querySelector(".pill")!;
    const stated = strip!.querySelector(".hs-stated")!;
    expect(pill.textContent).toBe("At risk");
    expect(stated.textContent).toContain("You said On track");
    expect(pill.compareDocumentPosition(stated) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The stage pill is still in the meta row, and the strip exists
    // only here — it no longer stands alone under the head.
    expect(meta().querySelector(".stage-chip")?.textContent).toBe("Stage: Plan");
    expect(host.querySelectorAll(".hs-strip")).toHaveLength(1);
  });

  it("the Learn card docks in its own slot beside the title block, not inside it", async () => {
    window.localStorage.setItem(
      "tasketra:doing-tour:u1",
      JSON.stringify({
        projectId: "p1",
        baseline: { tasks: 0, decisions: 0, checkins: 0 },
        taskDone: false, decisionDone: false, checkinDone: false, dismissed: false,
      }),
    );
    await mountProject("tasks");
    expect(errors, errors.join("\n---\n")).toEqual([]);
    const card = head().querySelector(":scope > .first-run-checklist");
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain("Learn it by doing it");
    // The card is the head's second part: a sibling of the title block,
    // after it, and not nested inside it.
    expect([...head().children]).toEqual([headMain(), card]);
    expect(headMain().contains(card)).toBe(false);
  });

  it("the structure holds on the home tab, where the status tier carries the verdict instead", async () => {
    await mountProject("home", { answerPortfolio: true });
    expect(errors, errors.join("\n---\n")).toEqual([]);
    expect(headMain().querySelector("h1")).not.toBeNull();
    expect(meta().querySelector(".stage-chip")?.textContent).toBe("Stage: Plan");
    // No strip in the meta row on the home tab — the StatusTier below
    // presents the verdict and the stated check-in there.
    expect(meta().querySelector(".hs-strip")).toBeNull();
  });

  it("the structure holds on the calm home (light project, tabs hidden)", async () => {
    await mountProject("home", { project: { size: "light", show_all_tabs: false } });
    expect(errors, errors.join("\n---\n")).toEqual([]);
    expect(headMain().querySelector("h1")).not.toBeNull();
    expect(meta().querySelector(".stage-chip")?.textContent).toBe("Stage: Plan");
    expect(meta().querySelector(".hs-strip")).toBeNull();
  });

  it("the stylesheet gives the title block the flexible share and stacks the head on phones", async () => {
    // @ts-ignore node builtin: the app tsconfig has no node types, vitest runs in node
    const { readFileSync } = await import("node:fs");
    const css: string = readFileSync("src/index.css", "utf8");
    // The title block grows; the card keeps its own width beside it.
    expect(css).toMatch(/\.project-head-main \{[^}]*flex: 1 1 auto/);
    expect(css).toMatch(/\.project-main \.project-page-head \{[^}]*align-items: flex-start/);
    // Phones: the two parts stack in one column.
    const phoneBlock = css.slice(css.indexOf("/* Project page head"));
    expect(phoneBlock).toMatch(/\.project-main \.project-page-head \{[^}]*flex-direction: column/);
    // The old phone grid over the loose header children is gone (its
    // rules were the only ones keyed on the head's direct children).
    expect(css).not.toContain(".project-page-head >");
    expect(css).not.toContain(".project-page-head .stage-chip");
  });
});
