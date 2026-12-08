// Dates & time on the server — the same two-function contract as
// src/lib/format.ts (Step 1 plan §3.2, shipped in R4), for the text the
// server itself renders (generated documents, activity summaries):
//
//   fmtDay(value)          — a calendar day, built from its parts, the
//                            same in every zone: "Nov 24, 2026".
//   fmtMoment(value, tz)   — a timestamp in an explicit zone with the
//                            zone abbreviation printed:
//                            "Nov 24, 2026 · 7:00 PM EST". Server text
//                            about a project renders in the PROJECT
//                            OWNER's stored zone; an owner with no stored
//                            zone falls back to UTC — and the printed
//                            abbreviation says so, so the fallback is
//                            labelled, never silent (plan §3.3 T4).
//
// Before R4 the generated documents dated themselves with a bare
// toLocaleDateString() — the server's locale and zone, unnamed.

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

type DayParts = { y: number; m: number; d: number };

function parseDay(value: string): DayParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.slice(0, 10));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

/** A stored day (bare YYYY-MM-DD, an ISO timestamp at UTC midnight, or a
 *  Date) -> "Dec 5, 2026". The day the value names; no zone is involved. */
export function fmtDay(value: string | Date | null | undefined, opts?: { long?: boolean }): string {
  if (value === null || value === undefined || value === "") return "--";
  const s = value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
  const p = parseDay(s);
  if (!p) return "--";
  const month = (opts?.long ? MONTHS_LONG : MONTHS_SHORT)[p.m - 1];
  return `${month} ${p.d}, ${p.y}`;
}

/** True when `tz` is a zone Intl (and Postgres) can actually use. Writes
 *  validate against this (plan §3.3 T6): an invalid zone is rejected and
 *  the previous value kept. */
export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** YYYY-MM-DD of a moment in a zone — the one sanctioned bridge between
 *  the two kinds (plan §3.5). An unset or unrecognized zone falls back to
 *  the UTC day; callers rendering the result as a moment name the zone
 *  they used (fmtMoment does), so the fallback stays visible. */
export function dayKeyInZone(now: Date, timeZone: string | null | undefined): string {
  if (isValidTimeZone(timeZone)) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now);
      const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
      const key = `${get("year")}-${get("month")}-${get("day")}`;
      if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return key;
    } catch {
      // Unknown zone string: fall through to UTC.
    }
  }
  return now.toISOString().slice(0, 10);
}

/** The local day, hour (0-23), weekday (0 = Sunday) and day of the month of
 *  a moment in a zone, for jobs that run at a set local time (the emailed
 *  reports go out at 8am in the sender's zone). Unset or unrecognized zones
 *  use UTC, exactly as dayKeyInZone does, and the day always agrees with it. */
export function clockInZone(now: Date, timeZone: string | null | undefined): { dayKey: string; hour: number; weekday: number; monthDay: number } {
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const dayKey = dayKeyInZone(now, zone);
  return {
    dayKey,
    hour: Number(get("hour")) % 24,
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")),
    monthDay: Number(dayKey.slice(8, 10)),
  };
}

/** A timestamp rendered in an explicit zone, abbreviation always printed:
 *  "Nov 24, 2026 · 7:00 PM EST". No zone (or an invalid one) means UTC,
 *  and the output says "UTC". */
export function fmtMoment(value: string | Date | null | undefined, tz?: string | null): string {
  if (value === null || value === undefined || value === "") return "--";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  const zone = isValidTimeZone(tz) ? tz : "UTC";
  const day = fmtDay(dayKeyInZone(date, zone));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${day} · ${get("hour")}:${get("minute")} ${get("dayPeriod")} ${get("timeZoneName")}`;
}

/**
 * "Today" for the owner of a project, as a day key — the replacement for
 * the bare CURRENT_DATE (the database's UTC day) in project-scoped
 * queries (plan §3.2 point 5): a task due yesterday where the owner
 * lives is overdue even when UTC has not rolled over, and vice versa.
 * Owners with no stored zone keep the UTC day, exactly the pre-R4
 * behaviour for them.
 */
export async function projectOwnerTodayKey(database: any, projectId: string): Promise<string> {
  const [row] = await database.sql`
    SELECT u.timezone AS timezone
    FROM projects p JOIN users u ON u.id = p.owner_id
    WHERE p.id = ${projectId}
  `;
  return dayKeyInZone(new Date(), row?.timezone);
}

/** "Today" for a user, as a day key in their stored zone (UTC fallback). */
export async function userTodayKey(database: any, userId: string): Promise<string> {
  const [row] = await database.sql`SELECT timezone FROM users WHERE id = ${userId}`;
  return dayKeyInZone(new Date(), row?.timezone);
}
