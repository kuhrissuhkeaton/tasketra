import { useEffect, useRef } from "react";
import { GO_SHORTCUTS } from "./shortcuts";

/** The list of shortcuts, shared by Help and the ? pop-up. */
export function ShortcutList() {
  return (
    <dl className="nx-keys">
      <div className="nx-keys-row">
        <dt><kbd>?</kbd></dt>
        <dd>Show this list</dd>
      </div>
      {GO_SHORTCUTS.map((s) => (
        <div key={s.key} className="nx-keys-row">
          <dt><kbd>G</kbd> <span className="nx-keys-then">then</span> <kbd>{s.key.toUpperCase()}</kbd></dt>
          <dd>Go to {s.label}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Press ? anywhere: the shortcuts, in a small window that Escape closes. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<Element | null>(typeof document !== "undefined" ? document.activeElement : null);

  useEffect(() => {
    closeBtn.current?.focus();
    const back = returnTo.current;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      // Keep focus inside while it is open: the only control is Close.
      if (e.key === "Tab") { e.preventDefault(); closeBtn.current?.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (back instanceof HTMLElement) back.focus();
    };
  }, [onClose]);

  return (
    <div className="nx-dialog-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="nx-dialog nx-card nx-card-pad" role="dialog" aria-modal="true" aria-labelledby="nx-keys-title">
        <div className="nx-detail-top">
          <h2 className="nx-settings-title" id="nx-keys-title">Keyboard shortcuts</h2>
          <button type="button" className="nx-btn nx-btn-outline" ref={closeBtn} onClick={onClose}>Close</button>
        </div>
        <p className="nx-muted">Optional and fast. They do nothing while you are typing in a box.</p>
        <ShortcutList />
      </div>
    </div>
  );
}
