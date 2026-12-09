// @vitest-environment jsdom
//
// The new app (src/next): the shell, Home and sign-in, rendered with the
// server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let currentUser: any = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const billingStatus = vi.fn();
const getMyToday = vi.fn();
vi.mock("../lib/api", () => ({
  api: {
    billingStatus: (...a: unknown[]) => billingStatus(...a),
    getMyToday: (...a: unknown[]) => getMyToday(...a),
    login: vi.fn(),
    register: vi.fn(),
  },
}));

import { Shell } from "../next/Shell";
import Home from "../next/pages/Home";
import SignIn from "../next/pages/SignIn";
import { clearBillingCache } from "../next/useBilling";
import { localISODate } from "../next/today";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  clearBillingCache();
  billingStatus.mockReset();
  getMyToday.mockReset();
  currentUser = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(node: React.ReactNode, url = "/next") {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="/next/*" element={node} /></Routes>
      </MemoryRouter>
    );
  });
  await act(async () => { await Promise.resolve(); });
}

const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return localISODate(d); };

describe("Shell", () => {
  it("shows the mockup navigation with the current page marked", async () => {
    await render(<Shell><p>BODY</p></Shell>, "/next/projects");
    const nav = container.querySelector('nav[aria-label="Main"]')!;
    expect(nav.textContent).toContain("Risks and decisions");
    const current = nav.querySelector('[aria-current="page"]');
    expect(current?.textContent).toBe("Projects");
    expect(container.textContent).toContain("BODY");
    expect(container.querySelector('a[href="#nx-main"]')?.textContent).toBe("Skip to content");
  });

  it("shows the paused notice only for a paused account", async () => {
    await render(<Shell><p>BODY</p></Shell>);
    expect(container.textContent).not.toContain("Your account is paused");
    currentUser = { ...currentUser, plan: "paused" };
    await render(<Shell><p>BODY</p></Shell>);
    expect(container.textContent).toContain("Your account is paused");
    expect(container.textContent).toContain("Your work is safe");
    expect(container.querySelector('a[href="/next/billing"]')?.textContent).toBe("Subscribe now");
  });

  it("opens and closes the phone menu with the keyboard", async () => {
    await render(<Shell><p>BODY</p></Shell>);
    const btn = container.querySelector<HTMLButtonElement>('button[aria-controls="nx-side"]')!;
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    await act(async () => { btn.click(); });
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("Phone tab bar", () => {
  const tabs = () => container.querySelector('nav[aria-label="Tabs"]')!;

  it("has Today, Projects, Inbox and Me, with the current one marked", async () => {
    await render(<Shell><p>BODY</p></Shell>, "/next/inbox");
    expect([...tabs().querySelectorAll(".nx-phonebar-tab")].map((t) => t.textContent)).toEqual(["Today", "Projects", "Inbox", "Me"]);
    expect(tabs().querySelector('a[href="/next/my-work"]')?.textContent).toBe("Today");
    expect(tabs().querySelector('a[href="/next/me"]')?.textContent).toBe("Me");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Inbox");
  });

  it("marks Projects for pages inside a project, even a project's meetings", async () => {
    await render(<Shell><p>BODY</p></Shell>, "/next/projects/p1/tasks");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Projects");
    await render(<Shell><p>BODY</p></Shell>, "/next/projects/p1/meetings");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Projects");
  });

  it("marks Me on the Me page and for pages that are only in the menu", async () => {
    await render(<Shell><p>BODY</p></Shell>, "/next/me");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Me");
    await render(<Shell><p>BODY</p></Shell>, "/next/workload");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Me");
  });

  it("links your name in the menu to Me", async () => {
    await render(<Shell><p>BODY</p></Shell>, "/next/me");
    const name = container.querySelector<HTMLAnchorElement>("a.nx-side-user")!;
    expect(name.getAttribute("href")).toBe("/next/me");
    expect(name.textContent).toBe("Jordan Lee");
    expect(name.getAttribute("aria-current")).toBe("page");
  });
});

describe("Home", () => {
  it("greets by first name and lists late and today's tasks with words, not colour alone", async () => {
    getMyToday.mockResolvedValue({ tasks: [
      { id: "a", title: "Send site access list", status: "not_started", due_date: inDays(-2), project_id: "p1", project_name: "Pilot rollout" },
      { id: "b", title: "Confirm training room booking", status: "in_progress", due_date: inDays(0), project_id: "p1", project_name: "Pilot rollout" },
      { id: "c", title: "Later thing", status: "not_started", due_date: inDays(5), project_id: "p1", project_name: "Pilot rollout" },
    ], recentlyDone: [], truncated: false });
    await render(<Home />);
    expect(container.querySelector("h1")?.textContent).toMatch(/^Good (morning|afternoon|evening), Jordan$/);
    const rows = [...container.querySelectorAll(".nx-row")].map((r) => r.textContent);
    expect(rows).toEqual(["Send site access listPilot rollout2 days late", "Confirm training room bookingPilot rolloutToday"]);
    expect(billingStatus).not.toHaveBeenCalled();
  });

  it("says when you are all caught up", async () => {
    getMyToday.mockResolvedValue({ tasks: [
      { id: "c", title: "Later thing", status: "not_started", due_date: inDays(2), project_id: "p1", project_name: "P" },
    ], recentlyDone: [], truncated: false });
    await render(<Home />);
    expect(container.textContent).toContain("You are all caught up");
    expect(container.textContent).toContain("1 task is due in the next 7 days.");
  });

  it("explains a failed load and offers to try again", async () => {
    getMyToday.mockRejectedValueOnce(new Error("offline"));
    await render(<Home />);
    expect(container.textContent).toContain("We could not load your tasks");
    getMyToday.mockResolvedValue({ tasks: [], recentlyDone: [], truncated: false });
    const retry = [...container.querySelectorAll("button")].find((b) => b.textContent === "Try again")!;
    await act(async () => { retry.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toContain("You are all caught up");
  });

  it("shows the trial banner and card while trialing", async () => {
    currentUser = { ...currentUser, plan: "trialing" };
    const end = new Date(Date.now() + 9 * 86_400_000 - 60_000).toISOString();
    billingStatus.mockResolvedValue({ plan: "trialing", trialEnd: end, interval: "month", cancelAtPeriodEnd: false });
    getMyToday.mockResolvedValue({ tasks: [], recentlyDone: [], truncated: false });
    await render(<Home />);
    expect(container.textContent).toContain("9 days left in your free trial.");
    expect(container.textContent).toContain("Your first charge of $29 is on");
    expect(container.textContent).toContain("Day 6 of 14");
    expect(container.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("36");
    expect(billingStatus).toHaveBeenCalledTimes(1);
  });
});

describe("Sign in", () => {
  it("shows the tagline and switches between sign in and create account", async () => {
    currentUser = null;
    await render(<SignIn />, "/next/login");
    expect(container.textContent).toContain("Project management built for project managers.");
    const tabs = [...container.querySelectorAll('[role="tab"]')] as HTMLButtonElement[];
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(container.querySelector('button[type="submit"]')?.textContent).toBe("Sign in");
    await act(async () => { tabs[1].click(); });
    expect(container.querySelector('button[type="submit"]')?.textContent).toBe("Create account and start trial");
    expect(container.textContent).toContain("14 days free, then $29 a month or $290 a year.");
    expect(container.textContent).not.toMatch(/\bPro\b/);
  });
});

describe("Phone tab bar styles stay separate from in-page switches", () => {
  // Dec 2026: the phone bar once shared .nx-tabs/.nx-tab with the Sign in and
  // Risks and decisions switches, which hid them on desktop and pinned them
  // to the bottom of the screen on phones.
  it("never hides or pins the shared switch styles", async () => {
    // @ts-ignore node builtin: the app tsconfig has no node types, vitest runs in node
    const { readFileSync } = await import("node:fs");
    const css: string = readFileSync("src/next/next.css", "utf8"); // tests run from the repo root
    expect(css).not.toMatch(/\.nx-tabs\s*\{[^}]*display:\s*none/);
    expect(css).not.toMatch(/\.nx-tabs\s*\{[^}]*position:\s*fixed/);
    expect(css).toMatch(/\.nx-phonebar\s*\{\s*display:\s*none/);
  });
});
