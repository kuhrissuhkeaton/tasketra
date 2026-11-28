// Dates & time — the two-function contract (Step 1 plan §3.2, shipped in R4).
//
// A calendar day and a moment in time are different kinds of thing, and this
// module is the ONLY place either is turned into text:
//
//   fmtDay(value)    — a calendar day (a DATE column: due_date, start_date,
//                      deadline, meeting_date...). Built from the value's
//                      year/month/day parts, never through a timestamp, so
//                      it renders identically on every machine on earth.
//                      "Nov 24, 2026".
//   fmtMoment(value) — a real timestamp (created_at, responded_at...),
//                      always rendered in an explicit zone with the zone
//                      abbreviation printed: "Nov 24, 2026 · 7:00 PM EST".
//                      The zone is the viewer's stored timezone when known
//                      (set by the auth layer via setViewerTimezone), else
//                      this session's browser-detected zone, else UTC —
//                      and whichever zone was used is the one named in the
//                      output, so the fallback is labelled, never silent
//                      (plan §3.3 T4).
//
// The old names (fmtDate, fmtDateTime, fmtLocalDate, fmtLongDate) are
// deleted, not aliased — aliases are how the old paths survive. A guardrail
// test (onePathGuardrail.test.ts) fails the build if date formatting shows
// up outside this module again.

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type DayParts = { y: number; m: number; d: number };

/** The calendar day a value names: the first 10 chars, when they are a
 *  YYYY-MM-DD day. DATE columns arrive as either "2026-08-01" or
 *  "2026-08-01T00:00:00.000Z" depending on the path; both name the same day. */
function parseDay(value: string): DayParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.slice(0, 10));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

const isDayString = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value.trim());

// --- Days -------------------------------------------------------------------

export type FmtDayOptions = {
  /** Long month name ("November 24, 2026") — document headers only. */
  long?: boolean;
  /** Omit the year ("Nov 24") — only where the year is printed on the same
   *  visual group (dense register rows, group headings). Default: shown. */
  year?: boolean;
};

/** The one renderer of a calendar day. Zone-free by construction. */
export function fmtDay(value: string | null | undefined, opts?: FmtDayOptions): string {
  if (!value) return "--";
  const p = parseDay(value);
  if (!p) return "--";
  const month = (opts?.long ? MONTHS_LONG : MONTHS_SHORT)[p.m - 1];
  return opts?.year === false ? `${month} ${p.d}` : `${month} ${p.d}, ${p.y}`;
}

/** "Saturday, Nov 28" for a day key — page headers. The weekday is computed
 *  from the key itself (UTC parts), so it can never disagree with the day. */
export function fmtDayWithWeekday(key: string): string {
  const p = parseDay(key);
  if (!p) return "--";
  const weekday = WEEKDAYS_LONG[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
  return `${weekday}, ${fmtDay(key, { year: false })}`;
}

/** "Sep 2026" for a day key — timeline month ticks. */
export function fmtMonthYear(key: string): string {
  const p = parseDay(key);
  if (!p) return "--";
  return `${MONTHS_SHORT[p.m - 1]} ${p.y}`;
}

const NBSP = "\u00a0";

/**
 * Compact range of two day keys, roadmap style: the year (and month) are
 * repeated only when they differ — "Sep 1 – 30, 2026", "Sep 1 – Oct 25,
 * 2026". Spaces are non-breaking so a narrow cell wraps at the dash, never
 * in the middle of a date.
 */
export function fmtRange(start: string | null, end: string | null): string {
  if (!start) return "Undated";
  const a = parseDay(start);
  if (!a) return "Undated";
  const b = end ? parseDay(end) : null;
  if (!b || (a.y === b.y && a.m === b.m && a.d === b.d)) return fmtDay(start).replace(/ /g, NBSP);
  if (a.y === b.y && a.m === b.m) {
    // "Sep 1 – 30, 2026": month and year are stated once, on the outside.
    return `${MONTHS_SHORT[a.m - 1]} ${a.d} – ${b.d}, ${b.y}`.replace(/ /g, NBSP);
  }
  const left = a.y === b.y ? `${MONTHS_SHORT[a.m - 1]} ${a.d}` : fmtDay(start);
  return `${left} – ${fmtDay(end)}`.replace(/ /g, NBSP);
}

/**
 * The task date text (plan §3.4 S2) — exactly three forms, no fourth:
 * "Dec 8, 2026" (due only, or start = due) · "Dec 5 → Dec 8, 2026" (a
 * range; the start drops its year when the due date carries the same one)
 * · "Starts Dec 5, 2026" (start, no due). Null when neither date exists.
 */
export function fmtTaskDates(t: { start_date?: string | null; due_date?: string | null }): string | null {
  const start = t.start_date ? t.start_date.slice(0, 10) : null;
  const due = t.due_date ? t.due_date.slice(0, 10) : null;
  if (start && due && start !== due) {
    const a = parseDay(start);
    const b = parseDay(due);
    if (a && b) {
      const left = a.y === b.y ? fmtDay(start, { year: false }) : fmtDay(start);
      return `${left} → ${fmtDay(due)}`;
    }
    return `${fmtDay(start)} → ${fmtDay(due)}`;
  }
  if (due) return fmtDay(due);
  if (start) return `Starts ${fmtDay(start)}`;
  return null;
}

// --- Zones ------------------------------------------------------------------

/** True when `tz` is a zone Intl (and Postgres) can actually use. */
export function isValidZone(tz: string | null | undefined): tz is string {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** This browser's IANA zone ("America/New_York"), or null when unknown. */
export function detectedZone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidZone(tz) ? tz : null;
  } catch {
    return null;
  }
}

// The signed-in viewer's stored zone, set by the auth layer whenever the
// user record loads (and cleared on sign-out). Module state, not React
// state: formatters are called from plain functions as well as components.
let viewerZone: string | null = null;

export function setViewerTimezone(tz: string | null | undefined): void {
  viewerZone = isValidZone(tz) ? tz : null;
}

/** The viewer's stored zone as currently known, or null. */
export function getViewerTimezone(): string | null {
  return viewerZone;
}

/**
 * The zone a moment renders in (plan §3.3 T4), resolved in exactly one
 * place: an explicit zone wins, then the viewer's stored zone, then this
 * session's browser-detected zone, then UTC. The abbreviation of whichever
 * zone wins is printed by fmtMoment, so no fallback is ever silent.
 */
export function effectiveZone(explicit?: string | null): string {
  if (isValidZone(explicit)) return explicit;
  if (viewerZone) return viewerZone;
  return detectedZone() ?? "UTC";
}

/** YYYY-MM-DD of a moment in a zone — the one sanctioned bridge between
 *  the two kinds (plan §3.5). Defaults to the effective zone. */
export function dayKeyInZone(iso: string, tz?: string | null): string {
  const zone = effectiveZone(tz);
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const key = `${get("year")}-${get("month")}-${get("day")}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return key;
  } catch {
    // Fall through to the UTC day.
  }
  return date.toISOString().slice(0, 10);
}

/** Today as a day key in a zone (the effective zone unless one is named). */
export function todayKeyInZone(tz?: string | null): string {
  return dayKeyInZone(new Date().toISOString(), tz);
}

/** The abbreviation of a zone at a moment ("EST", "EDT", "GMT", "UTC").
 *  The two 1:30 AMs of fall-back day differ here — which is the point of
 *  printing it. */
export function zoneAbbrev(tz: string, at: Date): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(at);
    return parts.find((p) => p.type === "timeZoneName")?.value ?? tz;
  } catch {
    return tz;
  }
}

// --- Moments ----------------------------------------------------------------

export type FmtMomentOptions = {
  /** Render only the day the moment falls on (in the zone), no time. */
  dayOnly?: boolean;
  /** Long month name for the day part — document headers. */
  long?: boolean;
};

/**
 * The one renderer of a timestamp: "Nov 24, 2026 · 7:00 PM EST" — day,
 * 12-hour time, and the abbreviation of the zone actually used, always.
 * A bare YYYY-MM-DD string is a day, not a moment, and is rendered by
 * fmtDay instead of being shifted through a zone.
 */
export function fmtMoment(value: string | null | undefined, tz?: string | null, opts?: FmtMomentOptions): string {
  if (!value) return "--";
  if (isDayString(value)) return fmtDay(value, { long: opts?.long });
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  const zone = effectiveZone(tz);
  const day = fmtDay(dayKeyInZone(value, zone), { long: opts?.long });
  if (opts?.dayOnly) return day;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${day} · ${get("hour")}:${get("minute")} ${get("dayPeriod")} ${get("timeZoneName")}`;
}

/** Just the time of a moment in a zone ("4:39 PM") — table cells whose day
 *  is already the group heading (My Activity rows). */
export function fmtTime(value: string | null | undefined, tz?: string | null): string {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  const zone = effectiveZone(tz);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("hour")}:${get("minute")} ${get("dayPeriod")}`;
}

// --- Numbers (unchanged by R4; they live here so format.ts stays the one
// formatting module the guardrail sanctions) -------------------------------

/** Whole-dollar USD ("$1,250"); "--" for a missing number. */
export function fmtMoney(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "--";
  return n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

/** A 0–1 fraction as a whole percent ("42%"); "--" for a missing number. */
export function fmtPct(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "--";
  return `${Math.round(n * 100)}%`;
}

/** A ratio to two decimals ("1.25"); "--" for a missing number. */
export function fmtRatio(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "--";
  return n.toFixed(2);
}

/** A byte count with units ("812 B", "4.2 KB", "1.3 MB", "2.0 GB"). */
export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
