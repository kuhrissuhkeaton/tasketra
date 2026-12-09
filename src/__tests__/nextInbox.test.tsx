// @vitest-environment jsdom
//
// The new app (src/next): the inbox (mockups R4, R9), with the server calls
// mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let currentUser: any = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { getNotifications: vi.fn(), getMyToday: vi.fn(), markNotificationsRead: vi.fn(), updateTask: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Inbox from "../next/pages/Inbox";
import { ToastProvider } from "../next/Toast";
import { applyFilter, buildInbox, groupInbox, inboxLink } from "../next/inbox";
import { todayKeyInZone } from "../lib/format";
import { addDays } from "../next/schedule";

const TODAY = "2026-12-08";
const task = (o: any) => ({ status: "not_started", owner_name: "Jordan Lee", start_date: null, project_id: "p1", project_name: "Case system", project_stage: "plan", ...o });
const note = (o: any) => ({ unread: false, ...o });

const TASKS = [
  task({ id: "late", title: "Send site access list", due_date: "2026-12-06" }),
  task({ id: "today", title: "Review charter comments", due_date: "2026-12-08" }),
  task({ id: "soon", title: "Friday check-in", due_date: "2026-12-10" }),
  task({ id: "far", title: "Plan the retro", due_date: "2026-12-20" }),
  task({ id: "done", title: "Finished", due_date: "2026-12-01", status: "done" }),
  task({ id: "undated", title: "Someday", due_date: null }),
];
const NOTES = [
  note({ id: "decision:1", type: "decision_response", text: 'Sponsor answered "Meeting day": Tuesdays', at: "2026-12-08T15:00:00Z", unread: true, to: "/app/projects/p1?tab=decisions" }),
  note({ id: "activity:1", type: "project_activity", text: "Samira: updated charter · Case system", at: "2026-12-05T15:00:00Z", to: "/app/projects/p1?tab=home" }),
  note({ id: "feedback-inbox", type: "feedback_inbox", text: "3 new pieces of feedback", at: "2026-12-08T10:00:00Z", to: "/admin/feedback" }),
];

describe("inbox helpers", () => {
  it("keeps late work and tasks due within two days, and leaves out the rest", () => {
    const items = buildInbox([], TASKS as any, TODAY, "UTC");
    expect(items.map((i) => i.id).sort()).toEqual(["task:late", "task:soon", "task:today"]);
    const late = items.find((i) => i.id === "task:late")!;
    expect(late.label).toBe("Late");
    expect(late.when).toBe("2 days late");
    expect(late.dayKey).toBe(TODAY); // late work needs you today
    expect(items.find((i) => i.id === "task:today")!.when).toBe("Today");
    expect(late.to).toBe("/next/projects/p1/tasks/late");
  });

  it("turns feed items into updates, answers into things that need you, and drops the admin queue", () => {
    const items = buildInbox(NOTES as any, [], TODAY, "UTC");
    expect(items.map((i) => i.id)).toEqual(["decision:1", "activity:1"]);
    expect(items[0]).toMatchObject({ label: "Decision answered", needsMe: true, unread: true, to: "/next/projects/p1/risks?show=decisions" });
    expect(items[1]).toMatchObject({ title: "Samira: updated charter", project: "Case system", needsMe: false, when: "Sat", to: "/next/projects/p1" });
  });

  it("filters and groups", () => {
    const items = buildInbox(NOTES as any, TASKS as any, TODAY, "UTC");
    expect(applyFilter(items, "needs").every((i) => i.needsMe)).toBe(true);
    expect(applyFilter(items, "updates").map((i) => i.id)).toEqual(["activity:1"]);
    expect(groupInbox(items, TODAY).map((g) => g.title)).toEqual(["Today", "Coming up", "Earlier"]);
    expect(groupInbox(items, TODAY)[0].items[0].id).toBe("task:late"); // late first within today
  });

  it("sends old-app links into the new app where it can", () => {
    expect(inboxLink("/app/projects/p9?tab=decisions")).toBe("/next/projects/p9/risks?show=decisions");
    expect(inboxLink("/app/projects/p9?tab=budget")).toBe("/next/projects/p9/budget");
    expect(inboxLink("/app/projects/p9?tab=stakeholders")).toBe("/next/projects/p9/team");
    expect(inboxLink("/app/projects/p9?tab=charter")).toBe("/next/projects/p9/charter");
    expect(inboxLink("/app/whats-new")).toBe("/app/whats-new");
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
  currentUser = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
  // The page uses the real clock: date the tasks from it.
  const today = todayKeyInZone();
  mocks.getMyToday.mockResolvedValue({ truncated: false, recentlyDone: [], tasks: [
    task({ id: "late", title: "Send site access list", due_date: addDays(today, -2) }),
    task({ id: "soon", title: "Friday check-in", due_date: addDays(today, 1) }),
  ] });
  mocks.getNotifications.mockResolvedValue({ whatsNewSeen: null, items: [
    note({ id: "activity:1", type: "project_activity", text: "Samira: updated charter · Case system", at: new Date().toISOString(), unread: true, to: "/app/projects/p1?tab=home" }),
  ] });
  mocks.markNotificationsRead.mockResolvedValue({ ok: true });
  mocks.updateTask.mockResolvedValue({});
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render() {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/next/inbox"]}><ToastProvider><Routes><Route path="/next/inbox" element={<Inbox />} /></Routes></ToastProvider></MemoryRouter>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const text = () => container.textContent ?? "";
const button = (match: string) => [...container.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes(match)) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); }

describe("Inbox page", () => {
  it("lists what needs you and what changed, with counts", async () => {
    await render();
    expect(text()).toContain("Send site access list");
    expect(text()).toContain("2 days late");
    expect(text()).toContain("Samira: updated charter");
    expect(button("All (3)")).toBeDefined();
    expect(button("Needs me (2)")).toBeDefined();
    expect(button("Updates (1)")).toBeDefined();
    expect(text()).toContain("New");
  });

  it("filters to what needs you", async () => {
    await render();
    await click(button("Needs me"));
    expect(text()).not.toContain("Samira: updated charter");
    expect(text()).toContain("Friday check-in");
  });

  it("opens an item and marks a task done, with Undo", async () => {
    await render();
    await click(button("Send site access list"));
    expect(text()).toContain("This task is past its date.");
    expect(container.querySelector('a[href="/next/projects/p1/tasks/late"]')).not.toBeNull();
    await click(button("Mark done"));
    expect(mocks.updateTask).toHaveBeenCalledWith("late", { status: "done" });
    expect(text()).not.toContain("2 days late");
    await click(button("Undo"));
    expect(mocks.updateTask).toHaveBeenLastCalledWith("late", { status: "not_started" });
    expect(text()).toContain("2 days late");
  });

  it("marks everything read", async () => {
    await render();
    await click(button("Mark all as read"));
    expect(mocks.markNotificationsRead).toHaveBeenCalled();
    expect(container.querySelector(".nx-unread")).toBeNull();
    expect(button("Mark all as read")).toBeUndefined();
  });

  it("says when you are all caught up", async () => {
    mocks.getMyToday.mockResolvedValue({ truncated: false, recentlyDone: [], tasks: [] });
    mocks.getNotifications.mockResolvedValue({ whatsNewSeen: null, items: [] });
    await render();
    expect(text()).toContain("You are all caught up");
  });

  it("is view only while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    await render();
    await click(button("Send site access list"));
    expect(button("Mark done")).toBeUndefined();
    expect(text()).toContain("Open the task");
  });

  it("shows a kind message when it will not load", async () => {
    mocks.getNotifications.mockRejectedValue(new Error("down"));
    await render();
    expect(button("Try again")).toBeDefined();
  });
});
