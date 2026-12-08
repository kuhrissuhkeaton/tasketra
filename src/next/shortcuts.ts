// Keyboard shortcuts (mockup R27): optional and fast. Only shortcuts that
// really work are listed. Press ? anywhere to see them; G then a letter
// goes to a page.
import { NEXT_BASE } from "./nav";

export type GoShortcut = { key: string; label: string; path: string };

export const GO_SHORTCUTS: GoShortcut[] = [
  { key: "h", label: "Home", path: NEXT_BASE },
  { key: "m", label: "My work", path: `${NEXT_BASE}/my-work` },
  { key: "p", label: "Projects", path: `${NEXT_BASE}/projects` },
  { key: "t", label: "Timeline", path: `${NEXT_BASE}/timeline` },
  { key: "i", label: "Inbox", path: `${NEXT_BASE}/inbox` },
  { key: "r", label: "Reports", path: `${NEXT_BASE}/reports` },
  { key: "s", label: "Settings", path: `${NEXT_BASE}/settings` },
];

/** How long after G the second letter still counts. */
export const GO_WINDOW_MS = 1500;

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "target">;

/** True while someone is typing, so letters stay letters. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  const tag = el.tagName.toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input") {
    const type = ((el as HTMLInputElement).type || "text").toLowerCase();
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"].includes(type);
  }
  return el.isContentEditable === true;
}

export type ShortcutResult = { kind: "help" } | { kind: "go"; path: string } | { kind: "arm" } | null;

/**
 * What a key press means. `armedAt` is when G was pressed (or null);
 * `now` is the current time, so this stays pure and testable.
 */
export function readShortcut(e: KeyLike, armedAt: number | null, now: number): ShortcutResult {
  if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (e.key === "?") return { kind: "help" };
  if (armedAt !== null && now - armedAt <= GO_WINDOW_MS) {
    const hit = GO_SHORTCUTS.find((s) => s.key === key);
    if (hit) return { kind: "go", path: hit.path };
  }
  if (key === "g") return { kind: "arm" };
  return null;
}
