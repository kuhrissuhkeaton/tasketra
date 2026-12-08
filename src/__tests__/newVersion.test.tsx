// @vitest-environment jsdom
//
// The "new version is ready" banner: how the app notices a deploy while a tab
// is open, and that reloading stays the person's choice.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { CHECK_EVERY_MS, MIN_GAP_MS, REMIND_AFTER_MS, entryFromHtml, loadedEntry, useNewVersion } from "../lib/newVersion";
import { NewVersionBanner } from "../components/NewVersionBanner";

describe("reading the version", () => {
  it("finds the hashed entry file in the built page", () => {
    expect(entryFromHtml('<script type="module" crossorigin src="/assets/index-Czoh6Y72.js"></script>')).toBe("/assets/index-Czoh6Y72.js");
    expect(entryFromHtml('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
  });

  it("knows which version this tab is running", () => {
    const doc = document.implementation.createHTMLDocument("t");
    doc.head.innerHTML = '<script type="module" src="/assets/jsx-runtime-CrgYBcIS.js"></script><script type="module" src="/assets/index-x9ONJDaQ.js"></script>';
    expect(loadedEntry(doc)).toBe("/assets/index-x9ONJDaQ.js");
    expect(loadedEntry(document.implementation.createHTMLDocument("dev"))).toBeNull();
  });
});

let container: HTMLDivElement;
let root: Root;
let fetchLive: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
let reload: ReturnType<typeof vi.fn<() => void>>;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetchLive = vi.fn<() => Promise<string | null>>().mockResolvedValue("/assets/index-NEW.js");
  reload = vi.fn<() => void>();
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); });

function render(loaded: string | null = "/assets/index-OLD.js") {
  const useWatch = () => useNewVersion({ loaded, fetchLive });
  act(() => { root.render(<NewVersionBanner watch={useWatch} onReload={reload} />); });
}
const banner = () => container.querySelector(".tk-newversion");
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;
async function wait(ms: number) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
async function focusTab() { await act(async () => { window.dispatchEvent(new Event("focus")); await vi.advanceTimersByTimeAsync(0); }); }

describe("the banner", () => {
  it("offers a reload once a new version is live, and only reloads when asked", async () => {
    render();
    expect(banner()).toBeNull();
    await focusTab();
    expect(fetchLive).not.toHaveBeenCalled(); // just loaded: no need to look yet
    await wait(CHECK_EVERY_MS);
    expect(fetchLive).toHaveBeenCalledTimes(1);
    expect(banner()?.textContent).toContain("A new version of Tasketra is ready.");
    expect(container.querySelector('[role="status"]')).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
    await act(async () => { button("Reload").click(); });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("checks when you come back to the tab, but not more than every few minutes", async () => {
    render();
    await wait(MIN_GAP_MS);
    await focusTab();
    expect(fetchLive).toHaveBeenCalledTimes(1);
    await focusTab();
    await focusTab();
    expect(fetchLive).toHaveBeenCalledTimes(1);
    expect(banner()).not.toBeNull();
  });

  it("Later hides it for an hour, then asks again", async () => {
    render();
    await wait(CHECK_EVERY_MS);
    await act(async () => { button("Later").click(); });
    expect(banner()).toBeNull();
    await wait(CHECK_EVERY_MS * 2);
    expect(banner()).toBeNull();
    await wait(REMIND_AFTER_MS);
    expect(banner()).not.toBeNull();
  });

  it("stays quiet when nothing changed or the site cannot be reached", async () => {
    fetchLive.mockResolvedValueOnce("/assets/index-OLD.js").mockResolvedValueOnce(null);
    render();
    await wait(CHECK_EVERY_MS * 2);
    expect(fetchLive).toHaveBeenCalledTimes(2);
    expect(banner()).toBeNull();
  });

  it("never checks while developing, where there is no built version", async () => {
    render(null);
    await wait(CHECK_EVERY_MS * 3);
    await focusTab();
    expect(fetchLive).not.toHaveBeenCalled();
  });
});
