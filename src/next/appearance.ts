// How the new app looks to you (mockup R33): light or dark, text size, less
// motion, more contrast. Kept on this device only, like the classic dark mode setting.
// Every storage call is wrapped, so a private window just means the choice
// is not remembered, never a crash.
import { useSyncExternalStore } from "react";
import { readStoredTheme, setTheme, type Theme } from "../lib/theme";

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
  theme = null;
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

// ---------- Theme: Light, Dark, or Match my device (mockup R33) ----------
// The choice is shared with the classic app (src/lib/theme.ts, the same
// stored key), so picking Dark here makes both dark. "Match my device"
// follows the computer or phone setting and changes when it does.
export type { Theme } from "../lib/theme";

export const THEMES: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match my device" },
];

let theme: Theme | null = null;
const themeListeners = new Set<() => void>();

function themeSnapshot(): Theme {
  if (!theme) theme = readStoredTheme();
  return theme;
}

export function chooseTheme(next: Theme): void {
  setTheme(next);
  theme = next;
  themeListeners.forEach((l) => l());
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => { themeListeners.add(l); return () => { themeListeners.delete(l); }; },
    themeSnapshot,
    () => "system" as Theme,
  );
}

const DARK_QUERY = "(prefers-color-scheme: dark)";
function deviceIsDark(): boolean {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
  } catch {
    return false;
  }
}

/** True while the computer or phone is set to dark; follows changes live. */
export function useDeviceDark(): boolean {
  return useSyncExternalStore(
    (l) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const mq = window.matchMedia(DARK_QUERY);
      mq.addEventListener?.("change", l);
      return () => mq.removeEventListener?.("change", l);
    },
    deviceIsDark,
    () => false,
  );
}

export function schemeFor(t: Theme, deviceDark: boolean): "light" | "dark" {
  return t === "dark" || (t === "system" && deviceDark) ? "dark" : "light";
}

/** Everything the new app's root element carries: text size, motion, contrast and light or dark. */
export function useRootAttrs(): Record<string, string | undefined> {
  const a = useAppearance();
  const scheme = schemeFor(useTheme(), useDeviceDark());
  return { ...appearanceAttrs(a), "data-scheme": scheme };
}
