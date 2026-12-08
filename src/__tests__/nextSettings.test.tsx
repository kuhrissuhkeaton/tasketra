// @vitest-environment jsdom
//
// The new app (src/next): Settings (mockup R33) and the appearance choices,
// with the server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

const refresh = vi.fn();
let currentUser: any;
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { updateProfile: vi.fn(), changePassword: vi.fn(), signOutEverywhere: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Settings from "../next/pages/Settings";
import { ToastProvider } from "../next/Toast";
import { Shell } from "../next/Shell";
import { appearanceAttrs, readAppearance, resetAppearanceCache, setAppearance } from "../next/appearance";
import { MORE_NAV } from "../next/nav";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  window.localStorage.clear();
  resetAppearanceCache();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  refresh.mockReset();
  currentUser = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee", job_title: "PM", timezone: "America/New_York", plan: "active", emailVerified: true };
  mocks.updateProfile.mockResolvedValue({ user: {} });
  mocks.changePassword.mockResolvedValue({ ok: true });
  mocks.signOutEverywhere.mockResolvedValue({ ok: true });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(withShell = false) {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/next/settings"]}>
        <ToastProvider>{withShell ? <Shell><Settings /></Shell> : <Settings />}</ToastProvider>
      </MemoryRouter>,
    );
  });
  await flush();
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label) as HTMLButtonElement;
const field = (label: string) => [...container.querySelectorAll("label")].find((l) => l.querySelector(".nx-field-label")?.textContent === label)!.querySelector("input, select") as HTMLInputElement;
const toggle = (label: string) => [...container.querySelectorAll("label.nx-toggle")].find((l) => l.querySelector("b")?.textContent === label)!.querySelector("input") as HTMLInputElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("appearance choices", () => {
  it("are remembered on this device and ignore anything odd in storage", () => {
    expect(readAppearance()).toEqual({ textSize: "standard", reduceMotion: false, highContrast: false });
    setAppearance({ textSize: "larger", highContrast: true });
    expect(readAppearance()).toEqual({ textSize: "larger", reduceMotion: false, highContrast: true });
    window.localStorage.setItem("tasketra.next.appearance", JSON.stringify({ textSize: "huge", reduceMotion: "yes" }));
    expect(readAppearance()).toEqual({ textSize: "standard", reduceMotion: false, highContrast: false });
    window.localStorage.setItem("tasketra.next.appearance", "{not json");
    expect(readAppearance().textSize).toBe("standard");
  });

  it("turn into the attributes the styles read", () => {
    expect(appearanceAttrs({ textSize: "standard", reduceMotion: false, highContrast: false })).toEqual({ "data-text": undefined, "data-motion": undefined, "data-contrast": undefined });
    expect(appearanceAttrs({ textSize: "large", reduceMotion: true, highContrast: true })).toEqual({ "data-text": "large", "data-motion": "reduce", "data-contrast": "more" });
  });

  it("Settings is in the menu", () => {
    expect(MORE_NAV.find((n) => n.path === "settings")?.ready).toBe(true);
  });
});

describe("Settings page", () => {
  it("saves the profile only when something changed", async () => {
    await render();
    expect(text()).toContain("Signed in as jordan@example.com.");
    expect(button("Saved").disabled).toBe(true);
    await type(field("Your name"), "Jordan A. Lee");
    await click(button("Save profile"));
    expect(mocks.updateProfile).toHaveBeenCalledWith({ displayName: "Jordan A. Lee", jobTitle: "PM", timezone: "America/New_York" });
    expect(refresh).toHaveBeenCalled();
    expect(text()).toContain("Profile saved");
  });

  it("explains a failed profile save kindly", async () => {
    mocks.updateProfile.mockRejectedValue(new Error("Something went wrong"));
    await render();
    await type(field("Job title"), "Director");
    await click(button("Save profile"));
    expect(text()).toContain("Your profile did not save. Nothing was lost.");
  });

  it("changes the text size, motion and contrast at once, across the whole new app", async () => {
    await render(true);
    const rootEl = container.querySelector(".nx")!;
    expect(rootEl.getAttribute("data-text")).toBeNull();
    await click(button("Larger"));
    expect(rootEl.getAttribute("data-text")).toBe("larger");
    expect(button("Larger").getAttribute("aria-checked")).toBe("true");
    await click(toggle("Reduce motion"));
    await click(toggle("High contrast"));
    expect(rootEl.getAttribute("data-motion")).toBe("reduce");
    expect(rootEl.getAttribute("data-contrast")).toBe("more");
    expect(JSON.parse(window.localStorage.getItem("tasketra.next.appearance")!)).toEqual({ textSize: "larger", reduceMotion: true, highContrast: true });
  });

  it("changes the password and clears the boxes", async () => {
    await render();
    await click(button("Change password"));
    expect(text()).toContain("Fill in both passwords first.");
    expect(mocks.changePassword).not.toHaveBeenCalled();
    await type(field("Current password"), "old-secret-1");
    await type(field("New password"), "a long new phrase");
    expect(field("New password").type).toBe("password");
    await click(toggle("Show passwords"));
    expect(field("New password").type).toBe("text");
    await click(button("Change password"));
    expect(mocks.changePassword).toHaveBeenCalledWith("old-secret-1", "a long new phrase");
    expect(field("Current password").value).toBe("");
    expect(text()).toContain("Password changed");
  });

  it("shows the server's plain reason when the password is refused", async () => {
    mocks.changePassword.mockRejectedValue(new Error("Current password is incorrect."));
    await render();
    await type(field("Current password"), "wrong");
    await type(field("New password"), "a long new phrase");
    await click(button("Change password"));
    expect(text()).toContain("Current password is incorrect.");
  });

  it("asks before signing out other devices", async () => {
    await render();
    await click(button("Sign out on other devices"));
    expect(text()).toContain("Sign out on every other device?");
    expect(mocks.signOutEverywhere).not.toHaveBeenCalled();
    await click(button("Sign them out"));
    expect(mocks.signOutEverywhere).toHaveBeenCalled();
    expect(text()).toContain("You stay signed in here.");
  });

  it("links to billing and the rest of the account in the classic app", async () => {
    await render();
    expect(container.querySelector('a[href="/app/billing"]')?.textContent).toBe("Open billing");
    expect(container.querySelectorAll('a[href="/app/account"]').length).toBe(2);
  });
});
