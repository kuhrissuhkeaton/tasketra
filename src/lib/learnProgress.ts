// Per-device Learn progress: which Getting started lessons this
// browser has completed (the check-yourself question answered right).
// Device-level on purpose, like the density and collapse preferences —
// it changes nothing about the account or any project.
const KEY = "tasketra:learn:done";

export function readLearnDone(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function markLearnDone(slug: string): string[] {
  const done = readLearnDone();
  if (!done.includes(slug)) {
    done.push(slug);
    try {
      localStorage.setItem(KEY, JSON.stringify(done));
    } catch {
      /* storage unavailable; progress just will not persist */
    }
  }
  return done;
}
