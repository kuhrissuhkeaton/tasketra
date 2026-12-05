// @vitest-environment jsdom
//
// The desktop sidebar can be tucked down to an icon rail, and remembers the choice.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import type { User } from "../lib/api";

const USER: User = { id: "u1", email: "t@x.co", plan: "free" };
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: USER, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

import { AppSidebar } from "../components/AppSidebar";

const KEY = "tasketra.sidebarCollapsed";
let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

async function renderSidebar() {
  await act(async () => { root.render(<MemoryRouter initialEntries={["/app"]}><AppSidebar /></MemoryRouter>); });
}
const aside = () => container.querySelector("aside") as HTMLElement;
const toggle = () => container.querySelector(".topbar-collapse-btn") as HTMLButtonElement;

describe("AppSidebar collapse", () => {
  it("is expanded by default, with a button that offers to collapse it", async () => {
    await renderSidebar();
    expect(aside().classList.contains("sidebar-collapsed")).toBe(false);
    expect(toggle().getAttribute("aria-label")).toBe("Collapse sidebar");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
  });

  it("collapses to the icon rail on click, remembers it, and expands again", async () => {
    await renderSidebar();
    await act(async () => { toggle().click(); });
    expect(aside().classList.contains("sidebar-collapsed")).toBe(true);
    expect(toggle().getAttribute("aria-label")).toBe("Expand sidebar");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(window.localStorage.getItem(KEY)).toBe("1");

    await act(async () => { toggle().click(); });
    expect(aside().classList.contains("sidebar-collapsed")).toBe(false);
    expect(window.localStorage.getItem(KEY)).toBe("0");
  });

  it("starts collapsed when that was the saved choice", async () => {
    window.localStorage.setItem(KEY, "1");
    await renderSidebar();
    expect(aside().classList.contains("sidebar-collapsed")).toBe(true);
  });

  it("gives each icon a tooltip while collapsed and removes them when expanded", async () => {
    await renderSidebar();
    const tabs = () => [...container.querySelectorAll<HTMLElement>(".side-nav .side-tab")];
    expect(tabs().some((t) => t.hasAttribute("title"))).toBe(false);

    await act(async () => { toggle().click(); });
    const dashboard = tabs().find((t) => t.textContent?.trim() === "Today");
    expect(dashboard?.getAttribute("title")).toBe("Today");

    await act(async () => { toggle().click(); });
    expect(tabs().some((t) => t.hasAttribute("title"))).toBe(false);
  });

  it("v207: the control carries the standard panel glyph, and the chevron flips with the state", async () => {
    await renderSidebar();
    const svg = toggle().querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg!.querySelector("rect")).not.toBeNull();
    const chevron = () => toggle().querySelector("path")?.getAttribute("d");
    expect(chevron()).toBe("m16 9-3 3 3 3");
    await act(async () => { toggle().click(); });
    expect(chevron()).toBe("m14 9 3 3-3 3");
    // The old text-mark button in the sidebar's header row is gone.
    expect(container.querySelector(".sidebar-collapse-btn")).toBeNull();
  });

  it("v207: Ctrl/Cmd+B toggles the rail, but not while typing", async () => {
    await renderSidebar();
    const press = async (target: EventTarget, init: KeyboardEventInit) => {
      await act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
      });
    };
    await press(document, { key: "b", ctrlKey: true });
    expect(aside().classList.contains("sidebar-collapsed")).toBe(true);
    await press(document, { key: "b", metaKey: true });
    expect(aside().classList.contains("sidebar-collapsed")).toBe(false);
    const field = document.createElement("textarea");
    container.appendChild(field);
    await press(field, { key: "b", ctrlKey: true });
    expect(aside().classList.contains("sidebar-collapsed")).toBe(false);
  });

  it("v207.1: the rail keeps one logo, one icon centreline, and a corner badge (CSS contract)", async () => {
    // @ts-ignore node types are not in the app tsconfig
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("src/index.css", "utf8");
    // Only the header's wordmark re-shows in the rail; the sheet copy stays hidden.
    expect(css).toContain(".sidebar-collapsed .sidebar-bar .sidebar-wordmark { display: inline-flex; }");
    expect(css).toContain(".sidebar-collapsed .sidebar-wordmark-sheet { display: none; }");
    // Rail items form the centred 44px column.
    const tab = css.match(/\.sidebar-collapsed \.side-tab \{[^}]*\}/g) ?? [];
    expect(tab.some((r: string) => r.includes("width: 44px"))).toBe(true);
    // The badge overlays the icon's corner instead of sitting in the flex row.
    const badge = css.match(/\.sidebar-collapsed \.count-badge \{[^}]*\}/)?.[0] ?? "";
    expect(badge).toContain("position: absolute");
    // v207.2: a small pill hugging the icon's corner, not a tab-corner circle.
    expect(badge).toContain("height: 14px");
    expect(badge).toContain("min-width: 14px");
    expect(badge).toContain("border-radius: 999px");
    expect(badge).toContain("right: 7px");
    // v207.2: the active mark is the icon's own disc, not a wide tab pill.
    expect(css).toContain(".sidebar-collapsed .side-tab.active { background: transparent; }");
    const activeWrap = css.match(/\.sidebar-collapsed \.side-tab\.active \.nav-icon-wrap \{[^}]*\}/)?.[0] ?? "";
    // v207.3: solid lime disc with a dark glyph (the ink fill read hollow).
    expect(activeWrap).toContain("background: var(--lime)");
    expect(css).toContain(".sidebar-collapsed .side-tab.active .nav-icon-glyph * { stroke: var(--ink); }");
  });

  it("still works when storage is blocked", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    await renderSidebar();
    expect(aside().classList.contains("sidebar-collapsed")).toBe(false);
    await act(async () => { toggle().click(); });
    expect(aside().classList.contains("sidebar-collapsed")).toBe(true);
  });
});
