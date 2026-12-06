// @vitest-environment jsdom
/**
 * v216 (#7 build 2): the Weekly Sync section arrangements — per-audience
 * library, defaults that reproduce the shipped v215 reports exactly,
 * browser persistence, and sanitizing of stored arrangements.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  defaultSectionPrefs,
  enabledSectionIds,
  loadSectionPrefs,
  saveSectionPrefs,
  SYNC_SECTION_LIBRARY,
} from "../lib/syncSections";

describe("sync section prefs (v216)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("defaults reproduce the shipped v215 reports", () => {
    expect(enabledSectionIds(loadSectionPrefs("team"))).toEqual([
      "checked_in", "waiting_on", "wins", "blockers", "next_week",
    ]);
    expect(enabledSectionIds(loadSectionPrefs("executive"))).toEqual([
      "counts", "decisions", "exceptions", "milestones",
    ]);
    expect(enabledSectionIds(loadSectionPrefs("sponsor"))).toEqual([
      "waiting", "figures", "facts", "top_risks", "changes",
    ]);
  });

  it("round-trips a saved arrangement per audience", () => {
    const prefs = { order: ["milestones", "counts", "decisions", "exceptions", "wins", "blockers"], off: ["wins"] };
    saveSectionPrefs("executive", prefs);
    expect(loadSectionPrefs("executive")).toEqual(prefs);
    expect(enabledSectionIds(loadSectionPrefs("executive"))).toEqual([
      "milestones", "counts", "decisions", "exceptions", "blockers",
    ]);
    // Another audience is untouched.
    expect(loadSectionPrefs("team")).toEqual(defaultSectionPrefs("team"));
  });

  it("sanitizes unknown ids and appends library sections missing from a stored order", () => {
    localStorage.setItem(
      "tasketra:sync:sections:team",
      JSON.stringify({ order: ["bogus", "wins"], off: ["bogus", "blockers"] }),
    );
    const prefs = loadSectionPrefs("team");
    expect(prefs.order[0]).toBe("wins");
    expect(prefs.order).not.toContain("bogus");
    expect(prefs.order).toHaveLength(SYNC_SECTION_LIBRARY.team.length);
    expect(prefs.off).toEqual(["blockers"]);
  });

  it("falls back to defaults on corrupt storage", () => {
    localStorage.setItem("tasketra:sync:sections:sponsor", "{not json");
    expect(loadSectionPrefs("sponsor")).toEqual(defaultSectionPrefs("sponsor"));
  });
});
