import { lazy, type ComponentType } from "react";

// v196.1: every route component loads through this wrapper.
//
// Why it exists: after a deploy, a tab that was already open still
// points at page chunks with the old hashed names, which no longer
// exist. Vite's preload helper reports that failure through the
// "vite:preloadError" event, and the handler in main.tsx answers it by
// reloading the page -- but it also calls preventDefault(), which
// makes Vite's helper swallow the failure and RESOLVE the dynamic
// import with undefined instead of rejecting it. React.lazy then
// treats the load as successful and reads ".default" off undefined,
// which is the TypeError Sentry kept catching on /app/decisions,
// /app/risks and /app/projects (three events on Dec 3, 2026, each in
// the minutes right after a deploy).
//
// The guard below closes that hole: a load that resolves without a
// default export, or rejects, while the handler's reload is on its way
// simply never settles, so the route stays on its Suspense fallback
// until the fresh page arrives. When no reload is coming (a real
// outage, or the handler's anti-loop guard held it back), the failure
// surfaces as a proper error for the ErrorBoundary instead of a hang.

export function chunkReloadPending(): boolean {
  return typeof window !== "undefined" && (window as any).__tasketraChunkReload === true;
}

export function guardPageLoad<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>
): Promise<{ default: T }> {
  return load().then(
    (m) => {
      if (m && m.default) return m;
      if (chunkReloadPending()) return new Promise<{ default: T }>(() => {});
      throw new Error("That page failed to load. Please reload.");
    },
    (err) => {
      if (chunkReloadPending()) return new Promise<{ default: T }>(() => {});
      throw err;
    }
  );
}

export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() => guardPageLoad(load));
}
