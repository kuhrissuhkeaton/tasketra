// @vitest-environment jsdom
//
// The screen-reader announcer: a newer message replaces one still waiting,
// old messages clear themselves, and the timers never reach for `window`
// (they used to, which threw when a test's page had already gone away).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { announce } from "../lib/announce";

const region = () => document.getElementById("app-live-region")!;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("announce", () => {
  it("shows the newest message, then clears it after a while", () => {
    announce("Risk added.");
    announce("Deleted.");
    expect(region().textContent).toBe("");
    vi.advanceTimersByTime(60);
    expect(region().textContent).toBe("Deleted.");
    vi.advanceTimersByTime(5000);
    expect(region().textContent).toBe("Deleted.");
    vi.advanceTimersByTime(1000);
    expect(region().textContent).toBe("");
  });

  it("keeps working when the page has gone away before the timer fires", () => {
    announce("Saved.");
    const saved = (globalThis as any).window;
    delete (globalThis as any).window;
    try {
      expect(() => vi.advanceTimersByTime(6100)).not.toThrow();
    } finally {
      (globalThis as any).window = saved;
    }
    expect(region().textContent).toBe("");
  });
});
