// R4 format contract (Step 1 plan §3.2/§3.6): the two renderers and the
// rules around them.
//  - fmtDay renders a calendar day from its parts — identical output on
//    every machine on earth (the F8 fixture: one task due 2026-12-08,
//    rendered under machine zones America/New_York, UTC and
//    Pacific/Auckland, is "Dec 8, 2026" every time).
//  - fmtMoment renders a timestamp in an explicit zone with the zone
//    abbreviation always printed; moments follow the STORED zone, and
//    the fall-back day's two 1:30 AMs are told apart by their
//    abbreviations (EDT vs EST) — the reason the abbreviation is printed.
import { describe, it, expect, afterEach, vi } from "vitest";
import {
  dayKeyInZone, fmtDay, fmtMoment, fmtRange, fmtTaskDates, setViewerTimezone, zoneAbbrev,
} from "../lib/format";
import { addDays } from "../lib/today";

afterEach(() => {
  setViewerTimezone(null);
  vi.unstubAllEnvs();
});

describe("fmtDay — the F8 fixture", () => {
  it("renders the same day under machine zones New York, UTC and Auckland", () => {
    for (const tz of ["America/New_York", "UTC", "Pacific/Auckland"]) {
      vi.stubEnv("TZ", tz);
      expect(fmtDay("2026-12-08")).toBe("Dec 8, 2026");
      // The other wire shape: a DATE arriving as a UTC-midnight timestamp
      // names the same day and must render the same — this is the exact
      // Dec 7 / Dec 8 split the release closes.
      expect(fmtDay("2026-12-08T00:00:00.000Z")).toBe("Dec 8, 2026");
    }
  });

  it("long form is for document headers", () => {
    expect(fmtDay("2026-11-24", { long: true })).toBe("November 24, 2026");
  });

  it("year omission is the caller's explicit choice", () => {
    expect(fmtDay("2026-11-24", { year: false })).toBe("Nov 24");
  });

  it("missing or unparseable values render as --", () => {
    expect(fmtDay(null)).toBe("--");
    expect(fmtDay(undefined)).toBe("--");
    expect(fmtDay("not a date")).toBe("--");
  });
});

describe("fmtMoment — moments follow the named zone, labelled", () => {
  // A check-in recorded at 02:30 UTC on Nov 25, 2026.
  const CHECK_IN = "2026-11-25T02:30:00.000Z";

  it("renders the same moment as the New York evening and the Auckland afternoon", () => {
    expect(fmtMoment(CHECK_IN, "America/New_York")).toBe("Nov 24, 2026 · 9:30 PM EST");
    expect(fmtMoment(CHECK_IN, "UTC")).toBe("Nov 25, 2026 · 2:30 AM UTC");
    // Auckland's short zone name is ICU-build-dependent ("NZDT" in
    // browsers, "GMT+13" in this Node), so pin the day and time exactly
    // and require a zone label that is Auckland's own, not New York's.
    const auckland = fmtMoment(CHECK_IN, "Pacific/Auckland");
    expect(auckland).toMatch(/^Nov 25, 2026 · 3:30 PM \S+$/);
    expect(auckland).not.toContain("EST");
  });

  it("uses the viewer's stored zone when no zone is named", () => {
    setViewerTimezone("America/New_York");
    expect(fmtMoment(CHECK_IN)).toBe("Nov 24, 2026 · 9:30 PM EST");
    // An explicit zone still wins over the stored one.
    expect(fmtMoment(CHECK_IN, "UTC")).toBe("Nov 25, 2026 · 2:30 AM UTC");
  });

  it("dayOnly renders the day the moment falls on, in the zone", () => {
    expect(fmtMoment(CHECK_IN, "America/New_York", { dayOnly: true })).toBe("Nov 24, 2026");
    expect(fmtMoment(CHECK_IN, "Pacific/Auckland", { dayOnly: true })).toBe("Nov 25, 2026");
  });

  it("a bare day string is a day, never shifted through a zone", () => {
    expect(fmtMoment("2026-12-08", "America/New_York")).toBe("Dec 8, 2026");
    expect(fmtMoment("2026-12-08", "Pacific/Auckland")).toBe("Dec 8, 2026");
  });

  it("fall-back ambiguity: the two 1:30 AMs differ by abbreviation", () => {
    // Nov 1, 2026: clocks go back in New York; 1:30 AM happens twice.
    expect(fmtMoment("2026-11-01T05:30:00.000Z", "America/New_York")).toBe("Nov 1, 2026 · 1:30 AM EDT");
    expect(fmtMoment("2026-11-01T06:30:00.000Z", "America/New_York")).toBe("Nov 1, 2026 · 1:30 AM EST");
  });

  it("spring-forward: day keys step over the gap without skipping a day", () => {
    // Mar 8, 2026: 2:00–3:00 AM does not exist in New York. Moments on
    // either side of the gap still belong to Mar 8 there, and day-key
    // arithmetic (parsed keys via UTC, never millisecond addition)
    // walks Mar 7 → Mar 8 → Mar 9.
    expect(dayKeyInZone("2026-03-08T06:30:00.000Z", "America/New_York")).toBe("2026-03-08"); // 1:30 AM EST
    expect(dayKeyInZone("2026-03-08T07:30:00.000Z", "America/New_York")).toBe("2026-03-08"); // 3:30 AM EDT
    expect(addDays("2026-03-07", 1)).toBe("2026-03-08");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    // And across the fall-back day, which has 25 hours:
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
  });

  it("zoneAbbrev names the zone at the moment", () => {
    expect(zoneAbbrev("America/New_York", new Date("2026-07-01T12:00:00Z"))).toBe("EDT");
    expect(zoneAbbrev("America/New_York", new Date("2026-01-01T12:00:00Z"))).toBe("EST");
    expect(zoneAbbrev("UTC", new Date("2026-01-01T12:00:00Z"))).toBe("UTC");
  });
});

describe("fmtTaskDates — the three S2 forms, no fourth", () => {
  it("due only", () => {
    expect(fmtTaskDates({ due_date: "2026-12-08" })).toBe("Dec 8, 2026");
  });
  it("start equal to due collapses to the single day", () => {
    expect(fmtTaskDates({ start_date: "2026-12-08", due_date: "2026-12-08" })).toBe("Dec 8, 2026");
  });
  it("a range drops the start's year when the due date carries the same one", () => {
    expect(fmtTaskDates({ start_date: "2026-12-05", due_date: "2026-12-08" })).toBe("Dec 5 → Dec 8, 2026");
  });
  it("a cross-year range keeps both years", () => {
    expect(fmtTaskDates({ start_date: "2026-12-30", due_date: "2027-01-05" })).toBe("Dec 30, 2026 → Jan 5, 2027");
  });
  it("start only reads as Starts", () => {
    expect(fmtTaskDates({ start_date: "2026-12-05" })).toBe("Starts Dec 5, 2026");
  });
  it("neither date is null, not a fourth phrasing", () => {
    expect(fmtTaskDates({})).toBeNull();
    expect(fmtTaskDates({ start_date: null, due_date: null })).toBeNull();
  });
  it("start after due is member data, rendered as given (S7)", () => {
    expect(fmtTaskDates({ start_date: "2026-12-10", due_date: "2026-12-08" })).toBe("Dec 10 → Dec 8, 2026");
  });
});

describe("fmtRange — roadmap compact ranges", () => {
  it("single day", () => {
    expect(fmtRange("2026-09-01", null)).toBe("Sep\u00a01,\u00a02026");
  });
  it("same month repeats neither month nor year", () => {
    expect(fmtRange("2026-09-01", "2026-09-30")).toBe("Sep\u00a01\u00a0–\u00a030,\u00a02026");
  });
  it("different months in one year repeat the month only", () => {
    expect(fmtRange("2026-09-01", "2026-10-25")).toBe("Sep\u00a01\u00a0–\u00a0Oct\u00a025,\u00a02026");
  });
  it("no start is Undated", () => {
    expect(fmtRange(null, "2026-10-25")).toBe("Undated");
  });
});
