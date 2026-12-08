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

const mocks = { updateProfile: vi.fn(), changePassword: vi.fn(), signOutEverywhere: vi.fn(), getEmailPreferences: vi.fn(), updateEmailPreferences: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Settings from "../next/pages/Settings";
import { ToastProvider } from "../next/Toast";
import { Shell } from "../next/Shell";
import { appearanceAttrs, readAppearance, resetAppearanceCache, schemeFor, setAppearance } from "../next/appearance";
import { MORE_NAV } from "../next/nav";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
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
  mocks.getEmailPreferences.mockResolvedValue({ prefs: { decisionResponses: true, inviteAccepted: true, founderNews: true }, foundingMember: false });
  mocks.updateEmailPreferences.mockImplementation(async (patch: any) => ({ prefs: { decisionResponses: true, inviteAccepted: true, founderNews: true, ...patch } }));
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

describe("Settings > Notifications", () => {
  const notify = () => container.querySelector('[aria-labelledby="nx-set-notify"]')!;
  const choice = (label: string) => toggle(label);

  it("shows each email that can be turned off, all on to start, and says account emails always come", async () => {
    await render();
    expect(notify().textContent).toContain("Choose which emails you get. Each change saves right away.");
    expect(choice("When someone answers your decision").checked).toBe(true);
    expect(choice("When someone accepts your invitation").checked).toBe(true);
    expect(notify().textContent).not.toContain("Check-ins and news from Tasketra"); // founding members only
    expect(notify().textContent).toContain("Emails about your account, like password resets, sign-in and billing, always come");
    expect(container.querySelector(".nx-notify-list legend")?.textContent).toBe("Email me");
  });

  it("founding members also see check-ins and news from Tasketra", async () => {
    mocks.getEmailPreferences.mockResolvedValue({ prefs: { decisionResponses: true, inviteAccepted: true, founderNews: false }, foundingMember: true });
    await render();
    expect(choice("Check-ins and news from Tasketra").checked).toBe(false);
    expect(notify().textContent).toContain("Off. Occasional updates for founding members");
  });

  it("saves a change straight away and says so in words, not only with the checkbox", async () => {
    await render();
    await act(async () => { choice("When someone answers your decision").click(); });
    await flush();
    expect(mocks.updateEmailPreferences).toHaveBeenCalledWith({ decisionResponses: false });
    expect(choice("When someone answers your decision").checked).toBe(false);
    expect(notify().textContent).toContain("Off. Their answer is always saved in Tasketra");
    expect(text()).toContain("Email turned off");
  });

  it("puts the switch back and explains when a change does not save", async () => {
    mocks.updateEmailPreferences.mockRejectedValue(new Error("network down"));
    await render();
    await act(async () => { choice("When someone accepts your invitation").click(); });
    await flush();
    expect(choice("When someone accepts your invitation").checked).toBe(true);
    expect(notify().querySelector('[role="alert"]')?.textContent).toBeTruthy();
  });

  it("offers to try again if the choices cannot be loaded", async () => {
    mocks.getEmailPreferences.mockRejectedValueOnce(new Error("down"));
    await render();
    expect(notify().textContent).toContain("We could not load your email choices.");
    await act(async () => { [...notify().querySelectorAll("button")].find((b) => b.textContent === "Try again")!.click(); });
    await flush();
    expect(choice("When someone answers your decision").checked).toBe(true);
  });
});

// A stand-in for the computer or phone's light/dark setting.
function fakeDevice(dark: boolean) {
  const listeners = new Set<() => void>();
  const mq = {
    get matches() { return dark; },
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  };
  window.matchMedia = vi.fn(() => mq) as unknown as typeof window.matchMedia;
  return { set: (next: boolean) => { dark = next; listeners.forEach((l) => l()); } };
}

describe("dark mode (Settings, Appearance, Theme)", () => {
  afterEach(() => { delete (window as any).matchMedia; });

  it("works out light or dark from the choice and the device", () => {
    expect(schemeFor("light", true)).toBe("light");
    expect(schemeFor("dark", false)).toBe("dark");
    expect(schemeFor("system", true)).toBe("dark");
    expect(schemeFor("system", false)).toBe("light");
  });

  it("Dark turns the whole app dark right away, remembers it, and shares it with the classic app", async () => {
    fakeDevice(false);
    await render(true);
    const rootEl = container.querySelector(".nx")!;
    expect(rootEl.getAttribute("data-scheme")).toBe("light");
    expect(button("Match my device").getAttribute("aria-checked")).toBe("true");
    await click(button("Dark"));
    expect(rootEl.getAttribute("data-scheme")).toBe("dark");
    expect(button("Dark").getAttribute("aria-checked")).toBe("true");
    expect(button("Light").getAttribute("aria-checked")).toBe("false");
    expect(window.localStorage.getItem("tasketra.theme")).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    await click(button("Light"));
    expect(rootEl.getAttribute("data-scheme")).toBe("light");
    expect(window.localStorage.getItem("tasketra.theme")).toBe("light");
  });

  it("Match my device follows the device, and changes when the device does", async () => {
    window.localStorage.setItem("tasketra.theme", "light");
    const device = fakeDevice(true);
    await render(true);
    const rootEl = container.querySelector(".nx")!;
    expect(rootEl.getAttribute("data-scheme")).toBe("light"); // an explicit Light wins over the device
    await click(button("Match my device"));
    expect(rootEl.getAttribute("data-scheme")).toBe("dark");
    expect(window.localStorage.getItem("tasketra.theme")).toBeNull();
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    await act(async () => { device.set(false); });
    expect(rootEl.getAttribute("data-scheme")).toBe("light");
  });

  it("the Theme choice is a labelled group with a plain explanation", async () => {
    await render();
    const group = container.querySelector('[role="radiogroup"][aria-labelledby="nx-set-theme"]')!;
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(3);
    expect(text()).toContain("Match my device follows your computer or phone setting.");
    expect(text()).not.toContain("light only");
  });

  it("the styles: no hard-coded white, a dark set of colours, and printing stays light", async () => {
    // @ts-ignore node builtin in a jsdom test
    const { readFileSync } = await import("node:fs");
    const css: string = readFileSync("src/next/next.css", "utf8");
    expect(css).not.toMatch(/(?:color|background|border(?:-color)?):[^;]*#fff\b/i);
    const dark = css.slice(css.indexOf("@media screen {"), css.indexOf('.nx[data-motion="reduce"]'));
    expect(dark).toContain('.nx[data-scheme="dark"]');
    for (const token of ["--nx-ink", "--nx-muted", "--nx-paper", "--nx-card", "--nx-line", "--nx-on-ink"]) {
      expect(dark).toContain(`${token}:`);
    }
  });
});
