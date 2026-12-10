// @vitest-environment jsdom
//
// v163 (Phase 6, Delight pack): the shared Delight setting and the pure
// egg helpers. The setting is per-user browser storage (the firstRun.ts
// pattern, no migration): unset means ON, and only "off" is ever
// written, so a user who never touches the switch has nothing stored.
import { describe, it, expect, beforeEach } from "vitest";
import { buildRecap } from "../lib/syncRecap";
import type { WeeklySyncProject } from "../lib/api";

beforeEach(() => {
  window.localStorage.clear();
});

describe("Egg 2 (Clean sweep) rides the toggle in the recap", () => {
  const project = (over: Partial<WeeklySyncProject> = {}): WeeklySyncProject => ({
    id: "p1", name: "Alpha", health: "on_track", statedHealth: null, statedAt: null,
    lastActivityAt: null, overdueTasks: 0, openDecisions: 0, ...over,
  });

  it("keeps the line by default and with delight on", () => {
    expect(buildRecap({ projects: [project({})], asks: [] }, "2026-11-04")).toContain("Clean sweep: nobody is waiting on anybody.");
    expect(buildRecap({ projects: [project({})], asks: [] }, "2026-11-04", undefined, { delight: true })).toContain("Clean sweep");
  });

  it("drops the line when delight is off, and nothing else changes", () => {
    const on = buildRecap({ projects: [project({})], asks: [] }, "2026-11-04");
    const off = buildRecap({ projects: [project({})], asks: [] }, "2026-11-04", undefined, { delight: false });
    expect(off).not.toContain("Clean sweep");
    expect(off.length).toBeLessThan(on.length);
    expect(off).toContain("Alpha");
  });
});
