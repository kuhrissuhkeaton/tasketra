// @vitest-environment jsdom
//
// The new app (src/next): Help (mockups R19, R27) and the keyboard
// shortcuts, with the server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

let currentUser: any;
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { submitFeedback: vi.fn(), billingStatus: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Help from "../next/pages/Help";
import { HELP_STEPS, readHelpProgress, saveHelpProgress, searchHelp } from "../next/help";
import { Shell } from "../next/Shell";
import { ToastProvider } from "../next/Toast";
import { GO_WINDOW_MS, isTyping, readShortcut } from "../next/shortcuts";
import { MORE_NAV } from "../next/nav";
import { clearBillingCache } from "../next/useBilling";

const key = (k: string, o: any = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, target: document.body, ...o });

describe("shortcut rules", () => {
  it("? shows the list, G then a letter goes somewhere, other keys do nothing", () => {
    expect(readShortcut(key("?"), null, 0)).toEqual({ kind: "help" });
    expect(readShortcut(key("g"), null, 0)).toEqual({ kind: "arm" });
    expect(readShortcut(key("m"), 1000, 1500)).toEqual({ kind: "go", path: "/my-work" });
    expect(readShortcut(key("I"), 1000, 1500)).toEqual({ kind: "go", path: "/inbox" });
    expect(readShortcut(key("h"), 1000, 1000 + GO_WINDOW_MS + 1)).toBeNull();
    expect(readShortcut(key("m"), null, 0)).toBeNull();
    expect(readShortcut(key("x"), 1000, 1200)).toBeNull();
  });

  it("stay out of the way while typing or with Ctrl, Cmd or Alt", () => {
    const input = document.createElement("input");
    const box = document.createElement("input"); box.type = "checkbox";
    expect(isTyping(input)).toBe(true);
    expect(isTyping(document.createElement("textarea"))).toBe(true);
    expect(isTyping(document.createElement("select"))).toBe(true);
    expect(isTyping(box)).toBe(false);
    expect(isTyping(document.body)).toBe(false);
    expect(readShortcut(key("?", { target: input }), null, 0)).toBeNull();
    expect(readShortcut(key("g", { ctrlKey: true }), null, 0)).toBeNull();
    expect(readShortcut(key("m", { metaKey: true }), 1000, 1100)).toBeNull();
  });

  it("every help step leads into the new app, and Help is in the menu", () => {
    expect(HELP_STEPS.every((s) => s.to.startsWith("/"))).toBe(true);
    expect(MORE_NAV.find((n) => n.path === "help")?.ready).toBe(true);
  });
});

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  clearBillingCache();
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.billingStatus.mockResolvedValue({ plan: "active" });
  mocks.submitFeedback.mockResolvedValue({ feedback: {} });
  currentUser = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

function Where() {
  const { pathname } = useLocation();
  return <p data-testid="where">{pathname}</p>;
}

async function render(url = "/help") {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <Routes>
            <Route path="/*" element={<Shell><Where /><Routes><Route path="help" element={<Help />} /><Route path="*" element={<p>Other page</p>} /></Routes></Shell>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
  });
  await flush();
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? "";
const where = () => container.querySelector('[data-testid="where"]')!.textContent;
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label) as HTMLButtonElement;
async function press(k: string, target: EventTarget = document.body) {
  await act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
  await flush();
}
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }
async function type(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("Help page", () => {
  it("shows the path, the shortcuts and the common questions", async () => {
    await render();
    expect(container.querySelectorAll(".nx-help-step").length).toBe(HELP_STEPS.length);
    expect(container.querySelector('a[href="/projects/new"]')?.textContent).toBe("Pick a template");
    expect(text()).toContain("Go to My work");
    expect(container.querySelectorAll("details.nx-faq-item").length).toBeGreaterThan(3);
    // Guides and Recently added live in Help now; nothing links to a classic page.
    expect(container.querySelector('a[href^="/app/"]')).toBeNull();
    expect(container.querySelector('a[href="/help/guides/risks"]')?.textContent).toBe("How risks work");
    expect(container.querySelector("#nx-help-new")!.textContent).toContain("Recently added");
  });

  it("finds task answers, guides and no-match states without a network search", async () => {
    expect(searchHelp("How do I assign a task?", "Tasks and timelines")[0]?.href).toBe("/help#nx-help-question-missing-task");
    expect(searchHelp("risk", "").some((result) => result.href === "/help/guides/risks")).toBe(true);
    expect(searchHelp("nonexistent-help-topic", "")).toEqual([]);
    await render();
    const input = container.querySelector<HTMLInputElement>("#nx-help-query")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "snooze");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const result = container.querySelector<HTMLAnchorElement>('[aria-label="Help search results"] a')!;
    expect(result.getAttribute("href")).toBe("/help#nx-help-question-inbox");
    await click(result);
    expect(container.querySelector<HTMLDetailsElement>("#nx-help-question-inbox")?.open).toBe(true);
  });

  it("stores explicit setup progress per account", async () => {
    localStorage.clear();
    await render();
    const first = container.querySelector<HTMLInputElement>("#nx-help-step-project input")!;
    await click(first);
    expect(container.querySelector("progress")?.value).toBe(1);
    expect(readHelpProgress("u1")).toEqual(["project"]);
    expect(readHelpProgress("another-user")).toEqual([]);
    saveHelpProgress("another-user", ["timeline"]);
    expect(readHelpProgress("u1")).toEqual(["project"]);
  });

  it("sends a message and says thanks", async () => {
    await render();
    await click(button("Send"));
    expect(text()).toContain("Write a few words first.");
    expect(mocks.submitFeedback).not.toHaveBeenCalled();
    await type(container.querySelector("textarea")!, "How do I move a task to another project?");
    await click(button("Send"));
    expect(mocks.submitFeedback).toHaveBeenCalledWith("How do I move a task to another project?", "/help");
    expect(text()).toContain("Thanks, we got it");
    expect(container.querySelector("textarea")!.value).toBe("");
  });

  it("keeps the message when it does not send", async () => {
    mocks.submitFeedback.mockRejectedValue(new Error("HTTP 500"));
    await render();
    await type(container.querySelector("textarea")!, "Hello");
    await click(button("Send"));
    expect(text()).toContain("Your message did not send. It is still in the box");
    expect(container.querySelector("textarea")!.value).toBe("Hello");
    expect(text()).not.toContain("500");
  });
});

describe("keyboard shortcuts in the new app", () => {
  it("? opens the list, Escape closes it and puts focus back", async () => {
    await render();
    const helpLink = container.querySelector<HTMLAnchorElement>('a[href="/projects/new"]')!;
    helpLink.focus();
    await press("?");
    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement?.textContent).toBe("Close");
    await press("Escape");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(helpLink);
  });

  it("G then M goes to My work, but not while typing", async () => {
    await render();
    const box = container.querySelector("textarea")!;
    await press("g", box);
    await press("m", box);
    expect(where()).toBe("/help");
    await press("g");
    await press("m");
    expect(where()).toBe("/my-work");
    expect(text()).toContain("Other page");
  });
});
