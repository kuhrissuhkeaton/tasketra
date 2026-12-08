// Calm loading and error states (mockup R37), shared by every new screen.

export function Loading({ label }: { label: string }) {
  return (
    <div className="nx-card nx-empty" aria-busy="true" role="status" aria-label={label}>
      <div className="nx-skel" style={{ width: "55%" }} />
      <div className="nx-skel" style={{ width: "85%" }} />
      <div className="nx-skel" style={{ width: "40%" }} />
    </div>
  );
}

/** Says what happened and what to do next. No error codes. */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="nx-card nx-empty" role="alert">
      <p className="nx-empty-title">We could not load {what}</p>
      <p>Your connection may have dropped. Nothing was lost. Try again in a moment.</p>
      <button type="button" className="nx-btn nx-btn-outline" onClick={onRetry}>Try again</button>
    </div>
  );
}
