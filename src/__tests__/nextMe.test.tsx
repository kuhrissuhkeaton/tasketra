// @vitest-environment jsdom
//
// The new app (src/next): Me, the fourth phone tab (mockups U7, R9, R10),
// with the server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const logout = vi.fn();
let currentUser: any;
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { getMyToday: vi.fn(), getMyActivity: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Me from "../next/pages/Me";
import { activityByDay, activityHref, activitySummary, activityVerb } from "../next/me";
import { isMePath, tabFor, activeNav } from "../next/nav";
import { todayKeyInZone } from "../lib/format";
import { addDays } from "../next/schedule";

const act1 = (o: any) => ({ id: Math.random().toString(36).slice(2), projectId: "p1", projectName: "Case system", entityType: "task", entityTitle: "Draft requirements", action: "updated", summary: null, createdAt: new Date().toISOString(), ...o });
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(12, 0, 0, 0); return d.toISOString(); };

describe("Me helpers", () => {
  it("says what you did in plain words", () => {
    expect(activityVerb({ action: "created", entityType: "risk" })).toBe("Added a risk");
    expect(activityVerb({ action: "updated", entityType: "issue" })).toBe("Changed an issue");
    expect(activityVerb({ action: "restored", entityType: "meeting" })).toBe("Brought back a meeting");
    expect(activityVerb({ action: "deleted", entityType: "some_new_thing" })).toBe("Deleted a some new thing");
  });

  it("links each change to where it lives", () => {
    expect(activityHref({ projectId: "p1", entityType: "task", action: "updated" })).toBe("/next/projects/p1/tasks");
    expect(activityHref({ projectId: "p1", entityType: "decision", action: "created" })).toBe("/next/projects/p1/risks?show=decisions");
    expect(activityHref({ projectId: "p1", entityType: "meeting", action: "created" })).toBe("/next/projects/p1/meetings");
    expect(activityHref({ projectId: "p1", entityType: "stakeholder", action: "updated" })).toBe("/app/projects/p1?tab=stakeholder");
    expect(activityHref({ projectId: "p1", entityType: "task", action: "deleted" })).toBe("/next/projects/p1");
  });

  it("groups the last 7 days by day and sums them up", () => {
    const today = todayKeyInZone();
    const items = [act1({ createdAt: daysAgo(0) }), act1({ createdAt: daysAgo(0), projectId: "p2" }), act1({ createdAt: daysAgo(1) }), act1({ createdAt: daysAgo(3) }), act1({ createdAt: daysAgo(20) })] as any;
    const days = activityByDay(items, today);
    expect(days.map((d) => d.title.replace(/^[A-Z][a-z]{2} \d+$/, "date"))).toEqual(["Today", "Yesterday", "date"]);
    expect(days.map((d) => d.items.length)).toEqual([2, 1, 1]);
    expect(days[2].key).toBe(addDays(today, -3));
    expect(activitySummary(days)).toBe("4 changes in 2 projects over the last 7 days.");
    expect(activitySummary([])).toBe("Nothing yet this week.");
    expect(activityByDay(items, today, 7, 2).flatMap((d) => d.items).length).toBe(2);
  });

  it("knows which phone tab a page belongs to, and that Meetings is not Me", () => {
    const tab = (p: string) => tabFor(p, activeNav(p));
    expect(tab("/next/me")).toBe("me");
    expect(tab("/next/me/")).toBe("me");
    expect(tab("/next/meetings")).toBe("me"); // menu-only page, listed on Me
    expect(isMePath("/next/meetings")).toBe(false);
    expect(tab("/next/inbox")).toBe("inbox");
    expect(tab("/next/projects/p1/meetings")).toBe("projects");
    expect(tab("/next")).toBe("");
  });
});

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  logout.mockReset();
  currentUser = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee", job_title: "Program manager", plan: "active", emailVerified: true };
  const today = todayKeyInZone();
  const t = (id: string, due: string | null, o: any = {}) => ({ id, title: id, status: "not_started", owner_name: "Jordan Lee", owner_user_id: null, due_date: due, start_date: null, project_id: "p1", project_name: "Case system", ...o });
  mocks.getMyToday.mockResolvedValue({
    tasks: [t("late", addDays(today, -2)), t("now", today), t("soon", addDays(today, 2)), t("stuck", addDays(today, 1), { status: "blocked" }), t("theirs", today, { owner_name: "Sam" })],
    recentlyDone: [], truncated: false, owner_resolution: "legacy",
  });
  mocks.getMyActivity.mockResolvedValue({ items: [act1({ action: "created", entityType: "risk", entityTitle: "Contract award is delayed", createdAt: daysAgo(0) }), act1({ createdAt: daysAgo(1) })] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }
async function render() {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/next/me"]}><Where /><Routes><Route path="/next/me" element={<Me />} /><Route path="*" element={<p>Elsewhere</p>} /></Routes></MemoryRouter>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const text = () => container.textContent ?? "";

describe("Me page", () => {
  it("shows who you are, your work in numbers, and what you did lately", async () => {
    await render();
    expect(container.querySelector("h1")?.textContent).toBe("Jordan Lee");
    expect(text()).toContain("Program manager · jordan@example.com");
    expect(container.querySelector(".nx-me-avatar")?.textContent).toBe("JL");
    const stats = [...container.querySelectorAll(".nx-me-stat")].map((s) => s.textContent);
    expect(stats).toEqual(["1late", "1due today", "1in the next 7 days", "1blocked"]);
    expect(container.querySelector(".nx-me-stat-late")).not.toBeNull();
    expect(text()).toContain("2 changes in 1 project over the last 7 days.");
    expect(container.querySelector('a[href="/next/projects/p1/risks"]')?.textContent).toBe("Added a risk: Contract award is delayed");
    expect(text()).toContain("Today");
    expect(text()).toContain("Yesterday");
  });

  it("lists every place that is not already a tab", async () => {
    await render();
    const places = [...container.querySelectorAll(".nx-me-place")].map((a) => a.textContent);
    expect(places).toContain("Meetings");
    expect(places).toContain("Settings");
    expect(places).toContain("Help");
    expect(places[0]).toBe("Home");
    expect(places).not.toContain("Inbox");
    expect(places).not.toContain("Projects");
  });

  it("still shows the rest when one part does not load", async () => {
    mocks.getMyActivity.mockRejectedValue(new Error("HTTP 500"));
    await render();
    expect(text()).toContain("Your recent changes did not load.");
    expect(container.querySelectorAll(".nx-me-stat").length).toBe(4);
    expect(text()).not.toContain("500");
  });

  it("signs out and goes to sign-in", async () => {
    logout.mockResolvedValue(undefined);
    await render();
    const btn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Sign out")!;
    await act(async () => { btn.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(logout).toHaveBeenCalled();
    expect(container.querySelector('[data-testid="where"]')?.textContent).toBe("/next/login");
  });
});
