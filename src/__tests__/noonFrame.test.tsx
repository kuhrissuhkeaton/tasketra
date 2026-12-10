// @vitest-environment jsdom
//
// v184 (redesign Phase 1): the new frame components -- CountBadge (the
// 9+ rule, exact accessible label), HelpCircle (tap to open, one at a
// time, tap elsewhere closes), StatCardRow (at most four cards),
// TabsSearchRow (views of one list; tab counts stay neutral, never the
// red badge), and the TopBar breadcrumb. v184.2 adds the top bar's
// dark-mode CSS contract (jsdom cannot run the cascade, so -- like
// navFixPass's D1/D3 -- it reads the stylesheet and pins the rules).
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";

// @ts-ignore node types are not in the app tsconfig
const readText = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { CountBadge, countBadgeText } from "../components/CountBadge";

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

  it("phase 5 risks: three-up board and clickable matrix chips (v188)", async () => {
    const css = await readText("src/index.css");
    // The Risks board has three status columns (Open / Monitoring /
    // Resolved) on the same even rhythm as the Tasks board.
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
    // Kk's gate note (Dec 3, 2026, v195.2): on the panel-template
    // registers the header card touched the stat cards below it -- the
    // stack now carries the standard gap under the header panel.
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
