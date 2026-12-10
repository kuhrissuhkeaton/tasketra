// @vitest-environment jsdom
//
// Batch B: live announcements go to one persistent polite region.
import { describe, it, expect, vi } from "vitest";
import { announce } from "../lib/announce";

describe("announce()", () => {
  it("writes into a persistent polite live region", () => {
    vi.useFakeTimers();
    announce("Task added.");
    vi.advanceTimersByTime(100);
    const r = document.getElementById("app-live-region")!;
    expect(r.getAttribute("role")).toBe("status");
    expect(r.getAttribute("aria-live")).toBe("polite");
    expect(r.textContent).toBe("Task added.");
    vi.useRealTimers();
  });
});
