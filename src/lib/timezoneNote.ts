// R4 (plan §3.3 T2): the one provenance line in Account — "We set this
// from your browser. Change it if that's wrong." — is owed only to a
// member whose timezone was filled silently at login, and only until
// they save any value themselves. There is no provenance column (R4 is
// migration-free by design), so the fill is remembered in this browser,
// keyed by user id like the other per-user browser settings
// (firstRun.ts / delight.ts pattern): the login response says a fill
// happened, this module records it, Account reads it, and saving the
// profile clears it.

const KEY_PREFIX = "tasketra:tz-filled:";

export function markTimezoneFilled(userId: string): void {
  try {
    window.localStorage.setItem(`${KEY_PREFIX}${userId}`, "1");
  } catch {
    // Storage unavailable: the line just never shows.
  }
}

export function wasTimezoneFilled(userId: string): boolean {
  try {
    return window.localStorage.getItem(`${KEY_PREFIX}${userId}`) === "1";
  } catch {
    return false;
  }
}

export function clearTimezoneFilled(userId: string): void {
  try {
    window.localStorage.removeItem(`${KEY_PREFIX}${userId}`);
  } catch {
    // ignore
  }
}
