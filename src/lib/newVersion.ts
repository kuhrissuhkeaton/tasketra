// Notices when a new version of Tasketra has been deployed while a tab was
// already open, so the app can offer a reload instead of quietly running old
// screens (Dec 2026: a stale Reports tab still showed "3. Share it" after
// v232 went live).
//
// How: the built index.html names one hashed entry file
// (/assets/index-<hash>.js). Every deploy that changes the app changes that
// name. Now and then we fetch /index.html (a ~2 KB static file, no function
// call, so it costs next to nothing on Netlify) and compare the name with the
// one this tab was loaded with. In development there is no hashed entry, so
// nothing is ever checked.
import { useCallback, useEffect, useRef, useState } from "react";

export const CHECK_EVERY_MS = 15 * 60 * 1000;
/** Never check more often than this, however often the tab gains focus. */
export const MIN_GAP_MS = 5 * 60 * 1000;
/** After "Later", ask again no sooner than this. */
export const REMIND_AFTER_MS = 60 * 60 * 1000;

const ENTRY = /\/assets\/index-[\w-]+\.js/;

/** "/assets/index-Czoh6Y72.js" from a page's HTML, or null if there is none. */
export function entryFromHtml(html: string): string | null {
  return html.match(ENTRY)?.[0] ?? null;
}

/** The entry file this tab is running, from its own script tags. */
export function loadedEntry(doc: Document = document): string | null {
  for (const s of Array.from(doc.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'))) {
    const found = entryFromHtml(s.getAttribute("src") ?? "");
    if (found) return found;
  }
  return null;
}

/** The entry file the live site serves right now, or null if it cannot be read (offline, an outage). */
export async function fetchLiveEntry(): Promise<string | null> {
  try {
    const res = await fetch("/index.html", { cache: "no-store", credentials: "omit" });
    if (!res.ok) return null;
    return entryFromHtml(await res.text());
  } catch {
    return null;
  }
}

export function useNewVersion(options: { loaded?: string | null; fetchLive?: () => Promise<string | null> } = {}) {
  const loaded = options.loaded !== undefined ? options.loaded : loadedEntry();
  const fetchLive = options.fetchLive ?? fetchLiveEntry;
  const [show, setShow] = useState(false);
  const lastCheck = useRef(Date.now());
  const dismissedAt = useRef<number | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (!loaded) return;
    let stopped = false;
    const check = async () => {
      if (stopped || busy.current || document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastCheck.current < MIN_GAP_MS) return;
      lastCheck.current = now;
      busy.current = true;
      try {
        const live = await fetchLive();
        if (stopped || !live || live === loaded) return;
        if (dismissedAt.current === null || Date.now() - dismissedAt.current >= REMIND_AFTER_MS) setShow(true);
      } finally {
        busy.current = false;
      }
    };
    const onVisible = () => { if (document.visibilityState !== "hidden") void check(); };
    const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loaded, fetchLive]);

  const dismiss = useCallback(() => {
    dismissedAt.current = Date.now();
    setShow(false);
  }, []);

  return { show, dismiss };
}
