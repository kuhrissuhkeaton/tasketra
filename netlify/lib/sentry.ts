import { getEnv } from "./env.ts";
import { runForRequest } from "./requestContext.ts";

type SentryModule = typeof import("@sentry/node");
let sentry: Promise<SentryModule | null> | null = null;

/**
 * Loads Sentry only when something has actually failed. @sentry/node is
 * about 2 MB and was most of every function's size, so loading it up front
 * added to every cold start (the first request after a quiet spell). Errors
 * are reported exactly as before; only the moment it loads has changed.
 */
function loadSentry(): Promise<SentryModule | null> {
  if (sentry) return sentry;
  const dsn = getEnv("SENTRY_DSN");
  if (!dsn) return (sentry = Promise.resolve(null)); // no-op if not configured, same convention as notify.ts
  sentry = import("@sentry/node")
    .then((Sentry) => {
      Sentry.init({
        dsn,
        tracesSampleRate: 0, // error tracking only, no perf tracing overhead
        environment: getEnv("CONTEXT") || "production",
      });
      return Sentry;
    })
    .catch(() => null);
  return sentry;
}

/**
 * Wraps a Netlify Function handler so any uncaught throw is reported to
 * Sentry before the caller gets a clean 500. Handlers already return their
 * own error responses (400/401/404) for expected cases -- this only catches
 * genuine bugs/unexpected failures that would otherwise be an unlogged,
 * unalerted crash.
 */
export function withSentry<A extends unknown[]>(
  fn: (...args: A) => Promise<Response>
): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    try {
      return await runForRequest(args[0], () => fn(...args));
    } catch (err) {
      const Sentry = await loadSentry();
      if (Sentry) {
        Sentry.captureException(err);
        await Sentry.flush(2000).catch(() => {});
      }
      console.error(err);
      return new Response(JSON.stringify({ error: "Internal server error" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }
  };
}
