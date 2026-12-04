// @vitest-environment jsdom
//
// v202 (collapse pattern, Wren Dec 3): What's new keeps the last 30
// days open and folds everything older into one "Older updates"
// section whose header still carries the count.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", email: "t@x.co", plan: "free" }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

import WhatsNew from "../pages/WhatsNew";
import { CHANGES } from "../lib/whatsNewData";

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
});

async function renderPage() {
  await act(async () => { root.render(<MemoryRouter initialEntries={["/app/whats-new"]}><WhatsNew /></MemoryRouter>); });
}

describe("What's new (v202 collapse)", () => {
  it("shows recent entries and folds older ones behind the Older updates header", async () => {
    await renderPage();
    const newest = CHANGES[0];
    const oldest = CHANGES[CHANGES.length - 1];
    // The newest entry (dated today) is up front.
    expect(container.textContent).toContain(newest.title);
    // The oldest entry is folded away, but its section header reports
    // how much is in there, grey count and red badge alike.
    expect(container.textContent).not.toContain(oldest.title);
    const head = [...container.querySelectorAll(".layer-group-btn")].find((b) => b.textContent?.includes("Older updates")) as HTMLButtonElement;
    expect(head).toBeTruthy();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const cutoff = startOfToday.getTime() - 29 * 24 * 60 * 60 * 1000;
    const olderCount = CHANGES.filter((c) => new Date(c.date).getTime() < cutoff).length;
    expect(olderCount).toBeGreaterThan(9);
    expect(head.querySelector(".layer-group-count")?.textContent).toBe(String(olderCount));
    expect(head.querySelector(".layer-group-attn")?.textContent).toBe("9+");
    expect(head.getAttribute("aria-expanded")).toBe("false");
    // One tap opens the fold and the old entries are there.
    await act(async () => { head.click(); });
    expect(container.textContent).toContain(oldest.title);
    expect(window.localStorage.getItem("tasketra:layer:whatsnew-older")).toBe("1");
  });
});
