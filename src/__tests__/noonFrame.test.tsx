// @vitest-environment jsdom
//
// v184 (redesign Phase 1): the new frame components -- CountBadge (the
// 9+ rule, exact accessible label), HelpCircle (tap to open, one at a
// time, tap elsewhere closes), StatCardRow (at most four cards),
// TabsSearchRow (views of one list; tab counts stay neutral, never the
// red badge), and the TopBar breadcrumb. v184.2 adds the top bar's
// dark-mode CSS contract (jsdom cannot run the cascade, so -- like
// navFixPass's D1/D3 -- it reads the stylesheet and pins the rules).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";

// @ts-ignore node types are not in the app tsconfig
const readText = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { CountBadge, countBadgeText } from "../components/CountBadge";
import { HelpCircle } from "../components/HelpCircle";
import { StatCard, StatCardRow } from "../components/StatCard";
import { TabsSearchRow } from "../components/TabsSearchRow";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

function render(node: React.ReactNode) {
  act(() => { root.render(<MemoryRouter>{node}</MemoryRouter>); });
}

describe("CountBadge", () => {
  it("shows the exact number up to 9 and 9+ above, with the exact count as its label", () => {
    render(<CountBadge count={3} label="3 waiting" />);
    const badge = container.querySelector(".count-badge")!;
    expect(badge.textContent).toBe("3");
    expect(badge.getAttribute("aria-label")).toBe("3 waiting");
    act(() => root.unmount()); root = createRoot(container);
    render(<CountBadge count={11} label="11 waiting" />);
    const big = container.querySelector(".count-badge")!;
    expect(big.textContent).toBe("9+");
    expect(big.getAttribute("aria-label")).toBe("11 waiting");
  });

  it("renders nothing at zero", () => {
    render(<CountBadge count={0} label="0 waiting" />);
    expect(container.querySelector(".count-badge")).toBeNull();
  });

  it("countBadgeText follows the same rule", () => {
    expect(countBadgeText(0)).toBe("");
    expect(countBadgeText(9)).toBe("9");
    expect(countBadgeText(10)).toBe("9+");
  });
});

describe("HelpCircle", () => {
  it("opens its tip card on tap, closes on a tap elsewhere, and only one opens at a time", () => {
    render(
      <>
        <HelpCircle label="Help: No owner" what="These tasks have nobody responsible." tip="Assign in People." />
        <HelpCircle label="Help: Baseline" what="The approved plan." tip="Lock it after the charter." />
      </>,
    );
    const buttons = [...container.querySelectorAll<HTMLButtonElement>(".help-circle-btn")];
    expect(container.querySelector(".help-tip-card")).toBeNull();
    act(() => { buttons[0].click(); });
    expect(container.querySelector(".help-tip-card")?.textContent).toContain("nobody responsible");
    expect(container.querySelector(".help-tip-label")?.textContent).toBe("Quick tip");
    // Opening the second closes the first.
    act(() => { buttons[1].click(); });
    const cards = container.querySelectorAll(".help-tip-card");
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toContain("approved plan");
    // A tap elsewhere closes it.
    act(() => { document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    expect(container.querySelector(".help-tip-card")).toBeNull();
  });
});

describe("StatCardRow", () => {
  it("renders at most four cards, each with label, value and context", () => {
    render(
      <StatCardRow
        cards={[
          <StatCard key="1" label="Open tasks" value={22} context="none done yet" />,
          <StatCard key="2" label="Due this week" value={1} context="Initiation · Fri, Dec 4" />,
          <StatCard key="3" label="No owner" value={22} context="every task" />,
          <StatCard key="4" label="Overdue" value={0} context="nothing late" />,
          <StatCard key="5" label="Extra" value={99} context="must be dropped" />,
        ]}
      />,
    );
    const cards = container.querySelectorAll(".stat-card");
    expect(cards).toHaveLength(4);
    expect(container.textContent).not.toContain("must be dropped");
    expect(cards[0].querySelector(".stat-card-value")?.textContent).toBe("22");
    expect(cards[0].querySelector(".stat-card-context")?.textContent).toBe("none done yet");
  });
});

describe("TabsSearchRow", () => {
  it("renders the views of one list as tabs; counts are neutral, never a red badge", () => {
    const onTab = vi.fn();
    render(
      <TabsSearchRow
        tabs={[
          { id: "all", label: "All", count: 22 },
          { id: "noowner", label: "No owner", count: 22 },
          { id: "blocked", label: "Blocked", count: 0 },
          { id: "done", label: "Done" },
        ]}
        activeId="all"
        onTab={onTab}
        tabsLabel="Task views"
        searchValue=""
        onSearch={() => {}}
        searchPlaceholder="Search tasks…"
      />,
    );
    const tabs = [...container.querySelectorAll<HTMLButtonElement>(".tabs-search-tab")];
    expect(tabs.map((t) => t.textContent)).toEqual(["All22", "No owner22", "Blocked0", "Done"]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector(".count-badge")).toBeNull();
    expect(container.querySelector(".tabs-search-count")?.textContent).toBe("22");
    act(() => { tabs[2].click(); });
    expect(onTab).toHaveBeenCalledWith("blocked");
  });
});

describe("top bar controls in dark mode (v184.2 CSS contract)", () => {
  // The bug: the top bar's icon buttons used fixed ink colours with a
  // dark override only under [data-theme="dark"], so on the system
  // path (no data-theme attribute, OS dark -- the default theme) they
  // stayed ink-on-ink and disappeared; only the avatar showed. The
  // fix derives every colour from --navy, which flips in both dark
  // blocks. jsdom cannot evaluate the cascade or the media query, so
  // these assertions pin the rules themselves.
  const rule = (css: string, sel: string) => css.match(new RegExp(`\\${sel} \\{[^}]*\\}`))?.[0] ?? "";

  it("the icon buttons (search, help) take glyph, border and hover from --navy, never fixed ink", async () => {
    const css = await readText("src/index.css");
    const btn = rule(css, ".topbar-icon-btn");
    expect(btn).toContain("color: var(--navy)");
    expect(btn).toContain("color-mix(in srgb, var(--navy) 30%, transparent)");
    expect(btn).not.toContain("--ink");
    expect(btn).not.toContain("28, 36, 21");
    const hover = rule(css, ".topbar-icon-btn:hover");
    expect(hover).toContain("color-mix(in srgb, var(--navy) 6%, transparent)");
    expect(hover).not.toContain("28, 36, 21");
  });

  it("the bell button follows the same token rule, badge included", async () => {
    const css = await readText("src/index.css");
    const bell = rule(css, ".topbar-bell-btn");
    expect(bell).toContain("color: var(--navy)");
    expect(bell).toContain("color-mix(in srgb, var(--navy) 30%, transparent)");
    expect(bell).not.toContain("--ink");
    const badge = rule(css, ".topbar-bell-btn .sidebar-bell-badge");
    expect(badge).toContain("background: var(--badge-red)");
    expect(badge).toContain("color: #fff");
  });

  it("no data-theme-only dark override remains for the top bar controls (the system path must work too)", async () => {
    const css = await readText("src/index.css");
    expect(css).not.toContain('[data-theme="dark"] .topbar-icon-btn');
    expect(css).not.toContain('[data-theme="dark"] .topbar-bell-btn');
  });

  it("the search panel's input text flips too", async () => {
    const css = await readText("src/index.css");
    const input = rule(css, ".search-input");
    expect(input).toContain("color: var(--navy)");
    expect(input).not.toContain("var(--ink)");
  });
});

describe("v184.3 sidebar polish (CSS contracts)", () => {
  // All rules carrying a selector, joined: these properties are spread
  // across the base rules and the v184.3 section, so the first-match
  // helper above is not enough.
  const rules = (css: string, sel: string) =>
    Array.from(css.matchAll(new RegExp(`\\${sel} \\{[^}]*\\}`, "g"))).map((m) => m[0]).join("\n");

  it("the header row spreads its ends: no flex-end rule shoves the lockup right", async () => {
    const css = await readText("src/index.css");
    // The v184-era rule (bar = collapse control only) survived v184.2
    // and pushed the wordmark + control to the right as one cramped
    // group. It is retired; space-between is the row's rule.
    expect(css).not.toContain(".sidebar-bar { justify-content: flex-end; }");
    expect(rules(css, ".sidebar-bar")).toContain("justify-content: space-between");
  });

  it("the sidebar shows no scrollbar, and the body is the scroll region under the pinned header", async () => {
    const css = await readText("src/index.css");
    expect(rules(css, ".sidebar")).toContain("scrollbar-width: none");
    expect(rules(css, ".sidebar::-webkit-scrollbar")).toContain("display: none");
    const body = rules(css, ".sidebar-body");
    expect(body).toContain("overflow-y: auto");
    expect(body).toContain("scrollbar-width: none");
    expect(rules(css, ".sidebar-body::-webkit-scrollbar")).toContain("display: none");
  });

  it("the project switcher draws its own chevron, inset, with room reserved", async () => {
    const css = await readText("src/index.css");
    const sel = rules(css, ".side-project-switcher select");
    expect(sel).toContain("appearance: none");
    expect(sel).toContain("padding-right: 38px");
    expect(sel).toContain("background-position: right 14px center");
    expect(sel).toContain("data:image/svg+xml");
  });

  it("the Meetings form row keeps natural field sizes (v199.2 gate fix)", async () => {
    const css = await readText("src/index.css");
    // The shared stacked-form grow rule made the meeting-type dropdown
    // span most of the row and squeezed the date field until its
    // calendar button wrapped underneath the box. The meeting-form
    // overrides cap the dropdown, hold the date field's width, and
    // keep the calendar button beside the box.
    expect(css).toContain(".project-main .stacked-form.meeting-form .inline-form > select { flex: none; width: 180px; }");
    expect(css).toContain(".meeting-form .inline-form > .datefield { flex: none; }");
    expect(css).toContain(".meeting-form .date-field { flex-wrap: nowrap; }");
    expect(css).toContain(".meeting-form .date-field input { width: 140px; flex: none; }");
  });

  it("the sidebar lockup gaps come from the spacing scale", async () => {
    const css = await readText("src/index.css");
    expect(rules(css, ".sidebar .brand-lockup")).toContain("gap: var(--space-3)");
    expect(rules(css, ".sidebar .brand-lockup-name-row")).toContain("gap: var(--space-2)");
  });
});

describe("v185.1 gate fixes (CSS contracts)", () => {
  const rule = (css: string, sel: string) =>
    Array.from(css.matchAll(new RegExp(`\\${sel} \\{[^}]*\\}`, "g"))).map((m) => m[0]).join("\n");

  it("buttons center their labels (inline-flex), so links and buttons match", async () => {
    const css = await readText("src/index.css");
    const btn = rule(css, ".btn");
    expect(btn).toContain("display: inline-flex");
    expect(btn).toContain("align-items: center");
    expect(btn).toContain("justify-content: center");
  });

  it("the top bar is slimmed and label-free", async () => {
    const css = await readText("src/index.css");
    expect(css).toContain("--topbar-height: 52px");
    expect(css).not.toContain(".topbar-crumb");
  });

  it("the Getting Started dismiss is a full-size target", async () => {
    const css = await readText("src/index.css");
    expect(rule(css, ".getting-started-dismiss")).toContain("min-height: 44px");
  });

  it("stage steps stay on one line and Overview columns cannot blow out (v186.2)", async () => {
    const css = await readText("src/index.css");
    // Kk's Phase 3 gate (Dec 2, 2026): Initiate-Plan-Execute-Close
    // wrapped onto two lines, and the Being watched card crossed the
    // sheet's right edge. The step row compresses instead of wrapping,
    // and the Overview columns may shrink below content width.
    expect(css).toMatch(/\.stage-steps\s*\{[^}]*flex-wrap:\s*nowrap/);
    expect(css).toMatch(/\.ov-cols\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)/);
    expect(css).toMatch(/\.ov-cols > \*\s*\{\s*min-width:\s*0/);
  });

  it("the sidebar grow button carries its own light color (v200.2)", async () => {
    const css = await readText("src/index.css");
    // Kk's Phase 6 gate (Dec 4, 2026): the "+ More sections" button
    // rendered as an empty dashed box in the dark sidebar -- it used
    // color: inherit, which resolves to the dark body text. Like
    // .side-tab, it now names the sidebar's light sage itself.
    const grow = rule(css, ".side-grow-btn");
    expect(grow).toContain("color: #B9C2A3");
    expect(grow).not.toContain("color: inherit;");
  });

  it("the Today headline fits on one line at desktop widths (v201.1)", async () => {
    const css = await readText("src/index.css");
    // Kk's Phase 6 note (Dec 4, 2026): the 24ch cap wrapped
    // "11 decisions are waiting on you" with "on you" orphaned on a
    // second line. v201's wider cap did not fix it live -- the action
    // buttons share the headline's row and squeeze it. v201.1: no cap,
    // the head row wraps (buttons drop below, right-aligned), and
    // balance keeps any narrow-screen wrap even.
    expect(css).toMatch(/\.tn-head h1\s*\{[^}]*max-width:\s*none/);
    expect(css).toMatch(/\.tn-head h1\s*\{[^}]*text-wrap:\s*balance/);
    expect(css).toMatch(/\.tn-head\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(css).toMatch(/\.tn-head-actions\s*\{[^}]*margin-left:\s*auto/);
  });

  it("tasks tab: two-panel work area, chips and segment, undo bar (v187)", async () => {
    const css = await readText("src/index.css");
    // Phase 4 (Dec 2, 2026): the list and the detail panel sit side by
    // side on the frame's two-column grid and stack on narrow screens;
    // the board's four columns all fit (the Done column used to fall
    // off the edge, TA9); deletes get the dark Undo bar.
    expect(css).toMatch(/\.tk-work\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1\.55fr\) minmax\(0, 1fr\)/);
    expect(css).toMatch(/\.kanban-board\s*\{[^}]*grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/\.tk-chip\.on\s*\{[^}]*background:\s*var\(--ink\)/);
    expect(css).toMatch(/\.tk-undo\s*\{[^}]*position:\s*fixed/);
    expect(css).toMatch(/\.tk-undo-btn\s*\{[^}]*background:\s*var\(--lime\)/);
    // Kk's gate note (Dec 2, 2026): in Board view the cards' tops were
    // uneven across columns -- a column head that wrapped to two lines
    // pushed its first card lower. Heads stay on one line now, every
    // head reserves the same height, and columns lay their cards out
    // in a single flex column so the rhythm is even.
    expect(css).toMatch(/\.kanban-column-head\s*\{[^}]*flex-wrap:\s*nowrap/);
    expect(css).toMatch(/\.kanban-column-head\s*\{[^}]*min-height:\s*28px/);
    expect(css).toMatch(/\.kanban-column\s*\{[^}]*display:\s*flex; flex-direction:\s*column/);
  });

  it("phase 5 risks: three-up board and clickable matrix chips (v188)", async () => {
    const css = await readText("src/index.css");
    // The Risks board has three status columns (Open / Monitoring /
    // Resolved) on the same even rhythm as the Tasks board.
    expect(css).toMatch(/\.kanban-board-3\s*\{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/);
    // Matrix chips become real buttons when the matrix is interactive:
    // full-width, left-aligned, pointer, with a hover lift and a
    // visible focus ring (Kk's gate ask: tell me what it is and open
    // it without leaving the page).
    expect(css).toMatch(/\.risk-matrix-chip-btn\s*\{[^}]*cursor:\s*pointer/);
    expect(css).toMatch(/\.risk-matrix-chip-btn:hover\s*\{/);
    expect(css).toMatch(/\.risk-matrix-chip-btn:focus-visible\s*\{/);
    // Kk's gate note (Dec 2, 2026): on the Projects page the All /
    // Needs attention / On track filter pills touched the card below
    // them — the filters row carries real bottom spacing now.
    expect(css).toMatch(/\.pw-filters\s*\{[^}]*margin-bottom:\s*16px/);
    // Kk's gate note (Dec 3, 2026, v195.2): on the panel-template
    // registers the header card touched the stat cards below it -- the
    // stack now carries the standard gap under the header panel.
    expect(css).toMatch(/\.tk-panel \+ \.layer-stats,\s*\.tk-panel \+ \.tk-work\s*\{\s*margin-top:\s*var\(--gap-stack\)/);
  });

  it("stage rail gives the steps the full row and left-aligns its band (v186.3)", async () => {
    const css = await readText("src/index.css");
    // Kk's re-gate (Dec 2, 2026): the steps shared their row with the
    // stage buttons and a stage word could clip; the Monitor and
    // control band sat indented with its message pushed right. The
    // wide-screen rail grid is retired (steps full width, names never
    // clipped), and the band is flush left, title and message together.
    expect(css).not.toMatch(/\.stage-rail\s*\{\s*display:\s*grid/);
    expect(css).toMatch(/\.stage-step-name\s*\{\s*white-space:\s*nowrap;\s*\}/);
    expect(css).toMatch(/\.stage-band\s*\{[^}]*justify-content:\s*flex-start/);
    expect(css).not.toMatch(/\.stage-band\s*\{[^}]*margin-left:\s*132px/);
  });

  it("selects reserve room for their dropdown arrow app-wide (v185.3)", async () => {
    const css = await readText("src/index.css");
    // Kk (Dec 2, 2026): the arrows sat jammed against the box edge. The
    // base rule reserves 30px on the right for every select, the pill
    // selects match it, and the overrides that used to squeeze the
    // arrow back down (list rows 8px, add rows 10px) are gone.
    expect(css).toMatch(/\.status-select \{[^}]*padding: 5px 30px 5px 12px/);
    expect(css).toMatch(/\.today-list-row \.status-select \{[^}]*padding: 3px 26px 3px 10px/);
    expect(css).toMatch(/\.tw-add select \{[^}]*padding: 9px 30px 9px 10px/);
    expect(css).toMatch(/\.pw-select select \{[^}]*padding: 7px 30px 7px 10px/);
  });

  it("selects draw their own chevron, inset from the edge (v186.1)", async () => {
    const css = await readText("src/index.css");
    // v185.3's padding moved the label, not the arrow: the browser
    // paints the native arrow at the box edge regardless (Kk: "I don't
    // see anything different"). The fix is the v184.3 switcher move,
    // app-wide: appearance off, the same drawn chevron as a background,
    // inset 12px, room reserved by the same 30px right padding.
    const base = css.match(/select:not\(\[multiple\]\):not\(\[size\]\) \{[^}]*\}/)?.[0] ?? "";
    expect(base).toContain("appearance: none");
    expect(base).toContain("padding-right: 30px");
    expect(base).toContain("background-position: right 12px center");
    expect(base).toContain("stroke='%236B6A5A'");
    // The dark sidebar switcher keeps its ivory chevron.
    const switcher = css.match(/\.side-project-switcher select:not\(\[multiple\]\):not\(\[size\]\) \{[^}]*\}/)?.[0] ?? "";
    expect(switcher).toContain("stroke='%23F2EBD9'");
    expect(switcher).toContain("background-position: right 14px center");
  });

  it("the page top aligns with the sidebar team switcher (v185.2)", async () => {
    const css = await readText("src/index.css");
    // Sheet top = 52px bar + 24px main top padding = 76px; switcher
    // top = 52px header row + 24px top margin = 76px. Same line.
    expect(rule(css, ".project-main")).toContain("padding: 24px 40px 32px");
    expect(rule(css, ".side-switcher")).toContain("margin-top: var(--space-5)");
  });

  it("the sidebar brand card uses the sidebar's raised tone and hairline", async () => {
    const css = await readText("src/index.css");
    const card = rule(css, ".sidebar-brand-card");
    expect(card).toContain("background: var(--side-2)");
    expect(card).toContain("border: 1px solid var(--side-line)");
    expect(card).toContain("border-radius: 10px");
  });
});
