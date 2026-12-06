// @vitest-environment jsdom
//
// v174 sidebar structure, as amended by v184 (redesign Phase 1),
// v184.1 and v184.2: the frame's top bar carries search/bell/avatar
// (the avatar menu holds Account, Billing, Feedback, Tour, Community,
// Legal, Sign out, and the Admin pages); the wordmark heads the dark
// bar itself (v184.1 -- it disappeared into the top bar's light
// background), in the bar's own header row at the very top, beside the
// collapse control (v184.2 -- the bar runs the full height now, and
// the body's wordmark copy is the phone Menu sheet's brand); the dark
// bar holds the six work items with red needs-a-look badges, then
// the quiet zone (Learn, What's new, My activity) below a hairline; no
// New project button (Projects keeps the create path); the phone
// account list still replaces the nested menu.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import type { User } from "../lib/api";

let currentUser: User;
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));
vi.mock("../lib/api", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../lib/api")>();
  return {
    ...orig,
    api: {
      ...orig.api,
      getPortfolio: async () => ({
        openDecisions: [{ id: "d1" }, { id: "d2" }, { id: "d3" }],
        openRisks: [
          { id: "r1", probability: "high", impact: "high", status: "open", probability_score: null, impact_score: null },
          { id: "r2", probability: "low", impact: "low", status: "open", probability_score: null, impact_score: null },
        ],
      }),
      getNotifications: async () => [],
    },
  };
});

import { AppSidebar } from "../components/AppSidebar";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(user: User) {
  currentUser = user;
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/app"]}><AppSidebar /></MemoryRouter>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}

const texts = (sel: string) => [...container.querySelectorAll(sel)].map((e) => e.textContent?.trim() ?? "");
const hrefs = (sel: string) => [...container.querySelectorAll(sel)].map((e) => e.getAttribute("href"));

describe("AppSidebar v174 structure (v184 frame)", () => {
  it("Learn appears exactly once and Guides is gone; the old tab bar is not rendered", async () => {
    await render({ id: "u1", email: "a@x.co", plan: "free" } as User);
    expect(texts("#sidebar-nav a").filter((t) => t === "Learn")).toHaveLength(1);
    expect(texts("#sidebar-nav a, .sidebar-footer a")).not.toContain("Guides");
    expect(container.querySelector(".app-tabs")).toBeNull();
  });

  it("the work list is exactly six ungrouped items; the quiet zone sits below it", async () => {
    await render({ id: "u1", email: "a@x.co", plan: "free" } as User);
    const navHrefs = hrefs("#sidebar-nav a");
    expect(navHrefs.slice(0, 6)).toEqual(["/app", "/app/projects", "/app/sync", "/app/workload", "/app/decisions", "/app/risks"]);
    // No group labels for a non-admin (the Portfolio and Help groups are
    // gone); the quiet zone is a plain group under a hairline.
    expect(texts(".side-nav-label").map((t) => t.replace("▾", ""))).toEqual([]);
    expect(navHrefs.slice(6)).toEqual(["/app/resources", "/app/whats-new", "/app/activity"]);
  });

  it("the Decisions and Risks rows carry red needs-a-look badges with exact labels", async () => {
    await render({ id: "u1", email: "a@x.co", plan: "free" } as User);
    const decisions = [...container.querySelectorAll("#sidebar-nav a")].find((a) => a.getAttribute("href") === "/app/decisions")!;
    expect(decisions.querySelector(".count-badge")?.textContent).toBe("3");
    expect(decisions.querySelector(".count-badge")?.getAttribute("aria-label")).toBe("3 waiting");
    const risks = [...container.querySelectorAll("#sidebar-nav a")].find((a) => a.getAttribute("href") === "/app/risks")!;
    // One of the two mock risks is high exposure (high x high, unscored).
    expect(risks.querySelector(".count-badge")?.textContent).toBe("1");
    expect(risks.querySelector(".count-badge")?.getAttribute("aria-label")).toBe("1 high risks");
  });

  it("admins get Founder console (renamed) and Email members; the member Founder hub keeps its name", async () => {
    await render({ id: "u2", email: "a@x.co", plan: "founding", isAdmin: true } as User);
    const navTexts = texts("#sidebar-nav a");
    expect(navTexts).toContain("Founder console");
    expect(navTexts).toContain("Email members");
    expect(hrefs("#sidebar-nav a")).toContain("/admin/email-founding-members");
    expect(hrefs("#sidebar-nav a")).toContain("/admin/founder-hub");
    // v184: the member-facing Founder hub link lives in the top bar's
    // avatar menu now (the sidebar user menu moved there).
    const chip = container.querySelector<HTMLButtonElement>(".topbar-avatar-btn")!;
    await act(async () => { chip.click(); });
    expect(texts(".topbar-menu a")).toContain("Founder hub");
  });

  it("the phone account list lists Account, Founder hub and Sign out flat for founding members, with no Billing", async () => {
    await render({ id: "u3", email: "f@x.co", plan: "founding" } as User);
    const phoneTexts = texts(".phone-account-links a, .phone-account-links button");
    expect(phoneTexts).toEqual(["Account", "Founder hub", "Sign out"]);
  });

  it("the phone account list shows Billing for paying-plan members", async () => {
    await render({ id: "u4", email: "p@x.co", plan: "active" } as User);
    const phoneTexts = texts(".phone-account-links a, .phone-account-links button");
    expect(phoneTexts).toEqual(["Account", "Billing", "Sign out"]);
  });

  it("there is no New project button in the sidebar; the team switcher heads the bar", async () => {
    await render({ id: "u1", email: "a@x.co", plan: "free" } as User);
    // v184: removed -- the Projects page keeps the create path
    // (/app/projects?new=1) and the phone + sheet keeps New project.
    expect(container.querySelector(".sidebar-new-project")).toBeNull();
    const switcher = container.querySelector(".side-switcher")!;
    expect(switcher).not.toBeNull();
    expect(switcher.getAttribute("href")).toBe("/app/people");
  });

  it("the top bar carries exactly search, help, bell and avatar at the right", async () => {
    await render({ id: "u1", email: "a@x.co", plan: "free" } as User);
    const actions = container.querySelector(".topbar-actions")!;
    expect(actions.querySelectorAll(".topbar-icon-btn")).toHaveLength(2); // search + help
    expect(actions.querySelector(".topbar-bell-btn")).not.toBeNull();
    expect(actions.querySelector(".topbar-avatar-btn")).not.toBeNull();
    // v185.1: no page label in the bar -- it is a quiet utility bar;
    // every page names itself in its sheet.
    expect(container.querySelector(".topbar-crumb")).toBeNull();
  });

  it("the wordmark heads the sidebar, not the top bar (v184.1)", async () => {
    await render({ id: "u1", email: "a@x.co", plan: "free" } as User);
    // No logo up there, and (v185.1) no page label either. v207: the
    // bar starts with the sidebar collapse control; the actions
    // cluster follows at the right.
    const topbar = container.querySelector(".app-topbar")!;
    expect(topbar.querySelector(".brand-lockup")).toBeNull();
    expect(topbar.firstElementChild?.classList.contains("topbar-collapse-btn")).toBe(true);
    expect(topbar.querySelector(".topbar-actions")).not.toBeNull();
    // The brand sits at the top of the sidebar body (so the phone Menu
    // sheet shows it too), as the home link, glyph + name + Beta tag.
    const wordmark = container.querySelector(".sidebar-body .sidebar-wordmark")!;
    expect(wordmark).not.toBeNull();
    expect(wordmark.getAttribute("href")).toBe("/app");
    expect(wordmark.getAttribute("aria-label")).toBe("Tasketra home");
    expect(wordmark.querySelector(".brand-lockup-name")?.textContent).toBe("tasketra");
    expect(wordmark.querySelector(".brand-lockup-beta")?.textContent).toBe("Beta");
    // It heads the bar: it comes before the team switcher.
    const switcher = container.querySelector(".side-switcher")!;
    expect(wordmark.compareDocumentPosition(switcher) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the sidebar's header row holds the wordmark; the collapse control sits in the top bar (v184.2, v207)", async () => {
    await render({ id: "u1", email: "a@x.co", plan: "free" } as User);
    // One header row at the very top of the full-height bar: the logo
    // at the left, the collapse control in the same row -- no separate
    // bar row and no empty band above the logo.
    const bar = container.querySelector(".sidebar-bar")!;
    expect(bar).not.toBeNull();
    const logo = bar.querySelector(".sidebar-wordmark")!;
    expect(logo).not.toBeNull();
    expect(logo.getAttribute("href")).toBe("/app");
    expect(logo.getAttribute("aria-label")).toBe("Tasketra home");
    expect(logo.querySelector(".brand-lockup-name")?.textContent).toBe("tasketra");
    // v218.1: the glyph's default tone stays ivory for dark surfaces --
    // the ink tone exists only where a caller opts in (the auth card).
    expect(logo.querySelector("svg rect")?.getAttribute("stroke")).toBe("#F2EBD9");
    // v207: the collapse control moved out of this row to the top
    // bar (the standard panel glyph); the brand card wraps the
    // wordmark alone.
    expect(bar.querySelector(".sidebar-collapse-btn")).toBeNull();
    expect(container.querySelector(".topbar-collapse-btn")).not.toBeNull();
    // v185.1: the lockup sits in the brand card so the header reads as
    // one designed unit (the switcher card's shape, below it).
    const card = bar.querySelector(".sidebar-brand-card")!;
    expect(card).not.toBeNull();
    expect(card.contains(logo)).toBe(true);
    // The header row precedes the sidebar body inside the aside.
    const body = container.querySelector(".sidebar-body")!;
    expect(bar.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The body's own wordmark copy is the phone sheet's brand (the
    // header row carries the logo on desktop; CSS shows one or the
    // other per width).
    expect(body.querySelector(".sidebar-wordmark-sheet")).not.toBeNull();
  });

  it("the Beta tag sits beside the name in the header lockup (v184.3)", async () => {
    await render({ id: "u1", email: "a@x.co", plan: "free" } as User);
    // Kk at the v184.2 gate: the logo, name and Beta pill looked
    // "smushed" -- the tag stacked under the name in the sidebar
    // variant. It belongs in the name row, beside "tasketra", in both
    // wordmark copies (header row and phone sheet).
    for (const wordmark of Array.from(container.querySelectorAll(".sidebar-wordmark"))) {
      const row = wordmark.querySelector(".brand-lockup-name-row")!;
      expect(row).not.toBeNull();
      expect(row.querySelector(".brand-lockup-name")?.textContent).toBe("tasketra");
      expect(row.querySelector(".brand-lockup-beta")?.textContent).toBe("Beta");
      // And nowhere else in the lockup: exactly one tag, in the row.
      expect(wordmark.querySelectorAll(".brand-lockup-beta")).toHaveLength(1);
    }
  });
});
