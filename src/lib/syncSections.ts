/**
 * v216 (#7 build 2): the Weekly Sync reports' sections. Each audience
 * has a ready-made library of sections (Kk's rule: no blank write-your-
 * own sections); the PM can switch sections off, add library sections
 * back, and drag them into a new order for the week. The arrangement is
 * per audience and lives in the browser (localStorage), like the
 * sidebar and Learn state — no account data changes. Build 3 will let
 * an arrangement be saved as a named template.
 */

export type SyncAudience = "team" | "executive" | "sponsor";

export interface SyncSectionDef {
  id: string;
  label: string;
}

export const SYNC_SECTION_LIBRARY: Record<SyncAudience, SyncSectionDef[]> = {
  team: [
    { id: "checked_in", label: "Checked in" },
    { id: "waiting_on", label: "Waiting on" },
    { id: "wins", label: "Wins" },
    { id: "blockers", label: "Blockers" },
    { id: "next_week", label: "Next week" },
    { id: "milestones", label: "Milestones ahead" },
    { id: "overdue", label: "Overdue tasks" },
  ],
  executive: [
    { id: "counts", label: "Portfolio counts" },
    { id: "decisions", label: "Decisions needed" },
    { id: "exceptions", label: "Exceptions" },
    { id: "milestones", label: "Milestones ahead" },
    { id: "wins", label: "Wins this week" },
    { id: "blockers", label: "Blockers" },
  ],
  sponsor: [
    { id: "waiting", label: "Waiting on a decision" },
    { id: "figures", label: "Figures" },
    { id: "facts", label: "Status line" },
    { id: "top_risks", label: "Top risks" },
    { id: "changes", label: "Scope changes awaiting approval" },
  ],
};

// Library sections that start switched OFF (the shipped reports match
// v215 exactly until the PM changes something).
export const SYNC_SECTION_DEFAULT_OFF: Record<SyncAudience, string[]> = {
  team: ["milestones", "overdue"],
  executive: ["wins", "blockers"],
  sponsor: [],
};

export interface SectionPrefs {
  order: string[];
  off: string[];
}

const storageKey = (audience: SyncAudience) => `tasketra:sync:sections:${audience}`;

export function defaultSectionPrefs(audience: SyncAudience): SectionPrefs {
  return {
    order: SYNC_SECTION_LIBRARY[audience].map((s) => s.id),
    off: [...SYNC_SECTION_DEFAULT_OFF[audience]],
  };
}

/** Stored prefs, sanitized against the library: unknown ids drop out,
 *  library sections missing from a stored order are appended (so a
 *  future library addition appears instead of vanishing). */
/** Validate an unknown value as a SectionPrefs for an audience: unknown ids
 *  drop out, library ids the value predates are appended in library order.
 *  Anything unusable falls back to the defaults. Used for localStorage
 *  reads and for applied templates. */
export function sanitizeSectionPrefs(raw: unknown, audience: SyncAudience): SectionPrefs {
  const fallback = defaultSectionPrefs(audience);
  if (!raw || typeof raw !== "object") return fallback;
  const parsed = raw as Partial<SectionPrefs>;
  const known = new Set(fallback.order);
  const order = (Array.isArray(parsed.order) ? parsed.order : []).filter(
    (id): id is string => typeof id === "string" && known.has(id),
  );
  for (const id of fallback.order) if (!order.includes(id)) order.push(id);
  const off = (Array.isArray(parsed.off) ? parsed.off : []).filter(
    (id): id is string => typeof id === "string" && known.has(id),
  );
  return { order, off };
}

export function loadSectionPrefs(audience: SyncAudience): SectionPrefs {
  try {
    const raw = localStorage.getItem(storageKey(audience));
    if (!raw) return defaultSectionPrefs(audience);
    return sanitizeSectionPrefs(JSON.parse(raw), audience);
  } catch {
    return defaultSectionPrefs(audience);
  }
}

export function saveSectionPrefs(audience: SyncAudience, prefs: SectionPrefs): void {
  try {
    localStorage.setItem(storageKey(audience), JSON.stringify(prefs));
  } catch {
    // Storage unavailable (private mode, quota) — the arrangement just
    // doesn't persist; the report still renders.
  }
}

/** The sections the report shows, in the PM's order. */
export function enabledSectionIds(prefs: SectionPrefs): string[] {
  const off = new Set(prefs.off);
  return prefs.order.filter((id) => !off.has(id));
}

export function sectionLabel(audience: SyncAudience, id: string): string {
  return SYNC_SECTION_LIBRARY[audience].find((s) => s.id === id)?.label ?? id;
}

import { useEffect, useState } from "react";

/** The arrangement for one audience, persisted on every change. */
export function useSectionPrefs(audience: SyncAudience): [SectionPrefs, (next: SectionPrefs) => void] {
  const [prefs, setPrefsState] = useState<SectionPrefs>(() => loadSectionPrefs(audience));
  useEffect(() => {
    setPrefsState(loadSectionPrefs(audience));
  }, [audience]);
  const setPrefs = (next: SectionPrefs) => {
    setPrefsState(next);
    saveSectionPrefs(audience, next);
  };
  return [prefs, setPrefs];
}
