import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import * as Sentry from "@sentry/react";
import App from "./App";
import { ErrorPage } from "./components/ErrorPage";
import { NewVersionBanner } from "./components/NewVersionBanner";
import { initDensity } from "./lib/density";
import "./index.css";

initDensity();

const dsn = import.meta.env.VITE_SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    tracesSampleRate: 0, // error tracking only, no perf tracing overhead
    environment: import.meta.env.MODE,
  });
}

// After a deploy, a tab that was already open still points at page files with
// the old hashed names, which no longer exist, so opening a new page fails.
// Vite fires this event when that happens: reload once to pick up the new
// version. The sessionStorage stamp stops a reload loop if the failure is a
// real outage rather than a stale tab (storage errors just skip the guard).
// The __tasketraChunkReload flag tells the lazyPage guard (lib/lazyPage)
// that this failure is already being answered with a reload: preventDefault
// makes Vite resolve the failed import with undefined rather than throwing,
// and without the flag React.lazy would read ".default" off that undefined
// and land on the error page in the moment before the reload arrives
// (v196.1 -- the Dec 3, 2026 Sentry events on decisions/risks/projects).
window.addEventListener("vite:preloadError", (event) => {
  try {
    const last = Number(sessionStorage.getItem("tasketra:preload-reload") || 0);
    if (Date.now() - last < 30000) return;
    sessionStorage.setItem("tasketra:preload-reload", String(Date.now()));
  } catch {
    // no storage: reload once anyway
  }
  event.preventDefault();
  (window as any).__tasketraChunkReload = true;
  window.location.reload();
});

function ErrorFallback() {
  return (
    <ErrorPage
      code="500"
      title="That one's on us. Scope creep reached the server."
      actions={
        <>
          <button className="error-btn error-btn-primary" onClick={() => window.location.reload()}>Try again</button>
          <a className="error-btn error-btn-ghost" href="/">Go home</a>
        </>
      }
    >
      Something broke on our side, not yours. Give it another try, and if it keeps happening, email info@tasketra.com.
    </ErrorPage>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Sentry.ErrorBoundary fallback={<ErrorFallback />}>
      <NewVersionBanner />
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </Sentry.ErrorBoundary>
  </StrictMode>
);
