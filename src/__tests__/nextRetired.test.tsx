// @vitest-environment jsdom
//
// Retiring the classic My activity and Founder hub pages: their addresses
// forward to the new design (Me, and a Founding member card in Settings).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const auth = vi.hoisted(() => ({ user: null as any }));
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, loading: false, sessionExpired: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { getFoundingMe: vi.fn(), setFoundingWallOptIn: vi.fn(), getFoundingWall: vi.fn(), getReferrals: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import { ToNext } from "../App";
import { FoundingCard, ReferralCard } from "../next/pages/SettingsAccount";
import { WHERE_MOVED } from "../next/help";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  auth.user = { id: "u1", email: "me@example.com", display_name: "Jordan Lee", plan: "founding", emailVerified: true };
  mocks.getFoundingMe.mockResolvedValue({ number: 12, since: "2026-09-03T10:00:00Z", cap: 100, wallOptIn: false });
  mocks.setFoundingWallOptIn.mockImplementation(async (on: boolean) => ({ number: 12, since: "2026-09-03T10:00:00Z", cap: 100, wallOptIn: on }));
  mocks.getFoundingWall.mockResolvedValue({ members: [{ number: 3, name: "Sam Rivera" }, { number: 12, name: "Jordan Lee" }] });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const Where = () => {
  const l = useLocation();
  return <span data-where>{l.pathname + l.hash}</span>;
};

describe("classic My activity and Founder hub", () => {
  it("forward to Me and to the Founding card in Settings", async () => {
    const app = (await import("node:fs" as string)).readFileSync("src/App.tsx", "utf8") as string;
    expect(app).toContain('<Route path="/app/activity" element={<ToNext to="/me" />} />');
    expect(app).toContain('<Route path="/app/founding" element={<ToNext to="/settings#nx-set-founding" />} />');
    expect(app).not.toMatch(/pages\/MyActivity"/);
    expect(app).not.toMatch(/pages\/Founding"/);
  });

  it("keep the card's place when forwarding", async () => {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/app/founding"]}><Routes>
        <Route path="/app/founding" element={<ToNext to="/settings#nx-set-founding" />} />
        <Route path="/next/*" element={<Where />} />
      </Routes></MemoryRouter>);
    });
    expect(container.querySelector("[data-where]")!.textContent).toBe("/next/settings#nx-set-founding");
  });

  it("are listed in Help's Where things moved", () => {
    expect(WHERE_MOVED.find((m) => m.was === "My activity")).toEqual({ was: "My activity", now: "part of Me", to: "/next/me" });
    expect(WHERE_MOVED.find((m) => m.was === "Founder hub")?.to).toBe("/next/settings#nx-set-founding");
  });
});

describe("Founding member card", () => {
  async function render() {
    await act(async () => { root.render(<MemoryRouter><FoundingCard /></MemoryRouter>); });
    await flush();
  }

  it("shows the number, the date and what it means", async () => {
    await render();
    expect(container.querySelector("h2")!.textContent).toBe("Founding member #12");
    expect(container.textContent).toContain("One of the first 100 people on Tasketra. Member since Sep 3, 2026.");
    expect(container.textContent).toContain("Tasketra is free for you, for good.");
  });

  it("no longer offers the founders' wall", async () => {
    await render();
    expect(container.querySelector("input[type=checkbox]")).toBeNull();
    expect(container.textContent).not.toMatch(/wall/i);
    expect(mocks.getFoundingWall).not.toHaveBeenCalled();
  });

  it("offers to try again when the details can't load", async () => {
    mocks.getFoundingMe.mockRejectedValue(new Error("down"));
    await render();
    expect(container.querySelector("[role=alert]")!.textContent).toContain("We could not load your founding details.");
  });

  it("is not shown to anyone who isn't a founding member", async () => {
    auth.user = { ...auth.user, plan: "active" };
    await render();
    expect(container.textContent).toBe("");
    expect(mocks.getFoundingMe).not.toHaveBeenCalled();
  });

  it("the referral card doesn't promise a founding member a free month", async () => {
    mocks.getReferrals.mockResolvedValue({ link: "https://app.tasketra.com/?ref=abc", totalReferred: 0, totalRewarded: 0, referred: [] });
    await act(async () => { root.render(<MemoryRouter><ReferralCard /></MemoryRouter>); });
    await flush();
    expect(container.textContent).toContain("Tasketra is already free for you, so there's nothing to earn.");
    expect(container.textContent).not.toContain("free month");
  });
});
