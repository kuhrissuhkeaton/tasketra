// How the new app looks to you (mockup R33): text size, less motion, more
// contrast. Kept on this device only, like the classic dark mode setting.
// Every storage call is wrapped, so a private window just means the choice
// is not remembered, never a crash.
import { useSyncExternalStore } from "react";

export type TextSize = "standard" | "large" | "larger";
export type Appearance = { textSize: TextSize; reduceMotion: boolean; highContrast: boolean };

export const TEXT_SIZES: { value: TextSize; label: string }[] = [
  { value: "standard", label: "Standard" },
  { value: "large", label: "Large" },
  { value: "larger", label: "Larger" },
];

export const DEFAULT_APPEARANCE: Appearance = { textSize: "standard", reduceMotion: false, highContrast: false };
const KEY = "tasketra.next.appearance";

export function readAppearance(): Appearance {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
    if (!raw || typeof raw !== "object") return DEFAULT_APPEARANCE;
    return {
      textSize: TEXT_SIZES.some((t) => t.value === raw.textSize) ? raw.textSize : "standard",
      reduceMotion: raw.reduceMotion === true,
      highContrast: raw.highContrast === true,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

let current: Appearance | null = null;
const listeners = new Set<() => void>();

function snapshot(): Appearance {
  if (!current) current = readAppearance();
  return current;
}

export function setAppearance(patch: Partial<Appearance>): Appearance {
  current = { ...snapshot(), ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Not remembering it is fine: it applies until the page is reloaded.
  }
  listeners.forEach((l) => l());
  return current;
}

/** For tests: forget what was read so the next read starts fresh. */
export function resetAppearanceCache(): void {
  current = null;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_APPEARANCE);
}

/** The attributes the new app's root carries, which next.css reads. */
export function appearanceAttrs(a: Appearance): Record<string, string | undefined> {
  return {
    "data-text": a.textSize === "standard" ? undefined : a.textSize,
    "data-motion": a.reduceMotion ? "reduce" : undefined,
    "data-contrast": a.highContrast ? "more" : undefined,
  };
}
