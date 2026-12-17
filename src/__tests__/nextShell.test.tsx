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
const listProjects = vi.fn();
const createProject = vi.fn();
vi.mock("../lib/api", () => ({
  api: {
    billingStatus: (...a: unknown[]) => billingStatus(...a),
    getMyToday: (...a: unknown[]) => getMyToday(...a),
    listProjects: (...a: unknown[]) => listProjects(...a),
    createProject: (...a: unknown[]) => createProject(...a),
    login: vi.fn(),
    register: vi.fn(),
  },
}));

import { Shell } from "../next/Shell";
import Home from "../next/pages/Home";
import SignIn from "../next/pages/SignIn";
import { clearBillingCache } from "../next/useBilling";
import { localISODate } from "../next/today";
import { readSidebarCollapsed, writeSidebarCollapsed } from "../lib/sidebarState";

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
  createProject.mockReset().mockResolvedValue({ project: { id: "p-new" } });
  listProjects.mockReset().mockResolvedValue({ projects: [{ id: "p1" }] });
  currentUser = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(node: React.ReactNode, url = "/") {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="/*" element={node} /></Routes>
      </MemoryRouter>
    );
  });
  await act(async () => { await Promise.resolve(); });
}

const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return localISODate(d); };

describe("Shell", () => {
  it("shows the mockup navigation with the current page marked", async () => {
    await render(<Shell><p>BODY</p></Shell>, "/projects");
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
    expect(container.querySelector('a[href="/billing"]')?.textContent).toBe("Subscribe now");
  });

  it("remembers the desktop sidebar choice after the shell reloads", async () => {
    writeSidebarCollapsed(false);
    try {
      await render(<Shell><p>BODY</p></Shell>, "/projects");
      const toggle = () => container.querySelector<HTMLButtonElement>(".nx-side-toggle")!;
      const nav = () => container.querySelector("#nx-side")!;
      const collapseButton = toggle();
      expect(collapseButton.getAttribute("aria-label")).toBe("Collapse sidebar");
      await act(async () => { collapseButton.click(); });
      expect(toggle()).toBe(collapseButton);
      expect(toggle().getAttribute("aria-expanded")).toBe("false");
      expect(nav().querySelector('[aria-current="page"]')?.getAttribute("aria-label")).toBe("Projects");
      expect(readSidebarCollapsed()).toBe(true);

      await act(async () => { root.unmount(); });
      root = createRoot(container);
      await render(<Shell><p>BODY</p></Shell>, "/projects");
      expect(nav().getAttribute("data-collapsed")).toBe("true");
      expect(toggle().getAttribute("aria-label")).toBe("Expand sidebar");
      await act(async () => { toggle().click(); });
      expect(toggle().getAttribute("aria-expanded")).toBe("true");
      expect(readSidebarCollapsed()).toBe(false);
    } finally {
      writeSidebarCollapsed(false);
    }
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
    await render(<Shell><p>BODY</p></Shell>, "/inbox");
    expect([...tabs().querySelectorAll(".nx-phonebar-tab")].map((t) => t.textContent)).toEqual(["Today", "Projects", "Inbox", "Me"]);
    expect(tabs().querySelector('a[href="/my-work"]')?.textContent).toBe("Today");
    expect(tabs().querySelector('a[href="/me"]')?.textContent).toBe("Me");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Inbox");
  });

  it("marks Projects for pages inside a project, even a project's meetings", async () => {
    await render(<Shell><p>BODY</p></Shell>, "/projects/p1/tasks");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Projects");
    await render(<Shell><p>BODY</p></Shell>, "/projects/p1/meetings");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Projects");
  });

  it("marks Me on the Me page and for pages that are only in the menu", async () => {
    await render(<Shell><p>BODY</p></Shell>, "/me");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Me");
    await render(<Shell><p>BODY</p></Shell>, "/workload");
    expect(tabs().querySelector('[aria-current="page"]')?.textContent).toBe("Me");
  });

  it("links your name in the menu to Me", async () => {
    await render(<Shell><p>BODY</p></Shell>, "/me");
    const name = container.querySelector<HTMLAnchorElement>("a.nx-side-user")!;
    expect(name.getAttribute("href")).toBe("/me");
    expect(name.textContent).toBe("Jordan Lee");
    expect(name.getAttribute("aria-current")).toBe("page");
  });
});

describe("Home", () => {
  it("greets by first name and lists late and today's tasks with words, not colour alone", async () => {
    getMyToday.mockResolvedValue({ tasks: [
      { id: "a", title: "Send site access list", owner_name: "Jordan Lee", status: "not_started", due_date: inDays(-2), project_id: "p1", project_name: "Pilot rollout" },
      { id: "b", title: "Confirm training room booking", owner_name: "Jordan Lee", status: "in_progress", due_date: inDays(0), project_id: "p1", project_name: "Pilot rollout" },
      { id: "c", title: "Later thing", owner_name: "Jordan Lee", status: "not_started", due_date: inDays(5), project_id: "p1", project_name: "Pilot rollout" },
    ], recentlyDone: [], truncated: false });
    await render(<Home />);
    expect(container.querySelector("h1")?.textContent).toMatch(/^Good (morning|afternoon|evening), Jordan$/);
    const focus = container.querySelector('[aria-label="Priority task"]');
    expect(focus?.querySelector("h2")?.textContent).toBe("Send site access list");
    expect(focus?.querySelector(".nx-pill")?.textContent).toBe("2 days late");
    expect(focus?.querySelector("a")?.getAttribute("href")).toBe("/projects/p1/tasks/a");
    const rows = [...container.querySelectorAll(".nx-row")];
    expect(rows.map((row) => row.querySelector("a")?.textContent)).toEqual(["Confirm training room booking", "Later thing"]);
    expect(rows[0].querySelector(".nx-pill")?.textContent).toBe("Today");
    expect(billingStatus).not.toHaveBeenCalled();
    expect(listProjects).not.toHaveBeenCalled();
  });

  it("prioritizes a decision, keeps the viewer's due tasks, and excludes teammates' tasks", async () => {
    getMyToday.mockResolvedValue({
      owner_resolution: "member_first",
      briefingDecisions: [{ id: "d1", title: "Approve the pilot date", projectId: "p1", projectName: "Pilot rollout", deadline: inDays(0) }],
      tasks: [
        { id: "mine", title: "My follow-up", status: "not_started", due_date: inDays(0), owner_user_id: "u1", project_id: "p1", project_name: "Pilot rollout" },
        { id: "theirs", title: "Teammate follow-up", status: "not_started", due_date: inDays(0), owner_user_id: "u2", project_id: "p1", project_name: "Pilot rollout" },
      ],
    });
    await render(<Home />);
    const priority = container.querySelector('[aria-label="Priority decision"]');
    expect(priority?.textContent).toContain("Approve the pilot date");
    expect(priority?.querySelector("a")?.getAttribute("href")).toBe("/projects/p1/risks?show=decisions&decision=d1");
    expect(container.textContent).toContain("My follow-up");
    expect(container.textContent).not.toContain("Teammate follow-up");
  });

  it("says when you are all caught up", async () => {
    getMyToday.mockResolvedValue({ tasks: [
      { id: "c", title: "Later thing", owner_name: "Jordan Lee", status: "not_started", due_date: inDays(2), project_id: "p1", project_name: "P" },
    ], recentlyDone: [], truncated: false });
    await render(<Home />);
    expect(container.textContent).toContain("Nothing is overdue or due today.");
    expect(container.textContent).toContain("Coming up");
    expect(container.querySelector(".nx-row a")?.textContent).toBe("Later thing");
  });

  it("creates a first project from Home with a template and a starter charter", async () => {
    getMyToday.mockResolvedValue({ tasks: [] });
    listProjects.mockResolvedValue({ projects: [] });
    await render(<Home />);
    const form = container.querySelector("form")!;
    const name = form.querySelector<HTMLInputElement>("input[required]")!;
    const [purpose, success] = form.querySelectorAll("textarea");
    await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(name);
    expect(createProject).not.toHaveBeenCalled();

    await act(async () => {
      for (const [field, value] of [[name, "  Pilot  "], [purpose, "Improve handoffs"], [success, "Reduce wait time"]] as const) {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      form.querySelector<HTMLInputElement>('input[type="radio"][value="grant-deadline"]')!.click();
    });
    expect(form.textContent).toContain("Grant-Deadline Project preview");
    expect(form.textContent).toContain("Map the milestones");
    await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(createProject).toHaveBeenCalledWith("Pilot", undefined, false, {
      template: "grant-deadline",
      charterDraft: { purpose: "Improve handoffs", success: "Reduce wait time" },
    });
    expect(container.textContent).not.toContain("Nothing is overdue or due today.");
  });

  it("keeps the agenda when you have a project but no assigned tasks", async () => {
    getMyToday.mockResolvedValue({ tasks: [] });
    await render(<Home />);
    expect(container.textContent).toContain("Nothing is overdue or due today.");
    expect(container.querySelector('a[href="/projects/new"]')).toBeNull();
  });

  it("keeps the agenda when the project list cannot be verified", async () => {
    getMyToday.mockResolvedValue({ tasks: [] });
    listProjects.mockRejectedValue(new Error("offline"));
    await render(<Home />);
    expect(container.textContent).toContain("Nothing is overdue or due today.");
    expect(container.querySelector('a[href="/projects/new"]')).toBeNull();
  });

  it.each(["paused", "free"])("does not offer project creation on the %s plan", async (plan) => {
    currentUser = { ...currentUser, plan };
    billingStatus.mockResolvedValue({ plan, trialEnd: null });
    getMyToday.mockResolvedValue({ tasks: [] });
    await render(<Home />);
    expect(container.querySelector('a[href="/projects/new"]')).toBeNull();
    expect(listProjects).not.toHaveBeenCalled();
  });

  it("explains a failed load and offers to try again", async () => {
    getMyToday.mockRejectedValueOnce(new Error("offline"));
    await render(<Home />);
    expect(container.textContent).toContain("We could not load your tasks");
    getMyToday.mockResolvedValue({ tasks: [], recentlyDone: [], truncated: false });
    const retry = [...container.querySelectorAll("button")].find((b) => b.textContent === "Try again")!;
    await act(async () => { retry.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toContain("Nothing is overdue or due today.");
    expect(container.textContent).toContain("No tasks due in the next 7 days.");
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

  it("remembers a dismissed banner for the same trial and leaves the trial card available", async () => {
    currentUser = { ...currentUser, id: "trial-dismiss-test", plan: "trialing" };
    const trialEnd = new Date(Date.now() + 9 * 86_400_000).toISOString();
    billingStatus.mockResolvedValue({ plan: "trialing", trialEnd, interval: "month", cancelAtPeriodEnd: false });
    getMyToday.mockResolvedValue({ tasks: [] });
    await render(<Home />);
    const dismiss = container.querySelector<HTMLButtonElement>('[aria-label="Dismiss trial banner"]')!;
    await act(async () => { dismiss.click(); });
    expect(container.querySelector('[aria-label="Your free trial"]')).toBeNull();
    expect(container.querySelector("#nx-trial-title")?.textContent).toBe("Your trial");
    expect(document.activeElement).toBe(container.querySelector("h1"));

    await render(null);
    await render(<Home />);
    expect(container.querySelector('[aria-label="Your free trial"]')).toBeNull();
    expect(container.querySelector("#nx-trial-title")).not.toBeNull();

    await render(null);
    clearBillingCache();
    billingStatus.mockResolvedValue({ plan: "trialing", trialEnd: new Date(Date.now() + 14 * 86_400_000).toISOString() });
    await render(<Home />);
    expect(container.querySelector('[aria-label="Your free trial"]')).not.toBeNull();
  });
});

describe("Sign in", () => {
  it("shows the tagline and switches between sign in and create account", async () => {
    currentUser = null;
    await render(<SignIn />, "/login");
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
