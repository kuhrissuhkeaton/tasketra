// @vitest-environment jsdom
//
// v219: the paused (read-only) workspace bar. It rides at the top of the
// ContentSheet on app screens when -- and only when -- the signed-in
// user's plan is "paused", and it stays off the Billing page itself
// (that page carries the full paused state).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

let plan: string = "paused";
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", email: "me@example.com", plan, emailVerified: true }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

import { ContentSheet } from "../components/ContentSheet";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => { container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });

const render = async (url = "/app") => {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <ContentSheet>
          <p>SCREEN BODY</p>
        </ContentSheet>
      </MemoryRouter>
    );
  });
};

describe("PausedBanner (via ContentSheet)", () => {
  it("shows the paused bar with the reason and the way back", async () => {
    plan = "paused";
    await render("/app");
    const bar = container.querySelector(".paused-banner");
    expect(bar).toBeTruthy();
    expect(bar?.textContent).toContain("Your workspace is paused");
    expect(bar?.textContent).toContain("editing is off until you subscribe");
    const link = bar?.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/app/billing");
    expect(link?.textContent).toContain("Subscribe to keep editing");
    expect(container.textContent).toContain("SCREEN BODY");
  });

  it("renders nothing for any other plan", async () => {
    for (const p of ["free", "trialing", "active", "past_due", "founding"]) {
      plan = p;
      await render("/app");
      expect(container.querySelector(".paused-banner")).toBeNull();
      act(() => root.unmount());
      container.innerHTML = "";
      root = createRoot(container);
    }
  });

  it("stays off the Billing page itself", async () => {
    plan = "paused";
    await render("/app/billing");
    expect(container.querySelector(".paused-banner")).toBeNull();
  });
});
