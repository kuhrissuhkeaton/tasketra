import { useEffect, useId, useRef, useState } from "react";

/**
 * v184 (redesign Phase 1, token sheet §5): the help circle. A 17px circled
 * "?" with a muted outline, placed beside a label that needs a word of
 * explanation. Tap/click -- never hover-only -- opens the dark tip card:
 * what this is (or what to enter, with format), then one quick tip whose
 * "Quick tip" label is in lime. One card open at a time across the whole
 * app (instances close each other via a window event); tapping anywhere
 * else, or pressing Escape, closes it.
 *
 * Placement is Phase 6: this phase builds the component only.
 */
const OPEN_EVENT = "tasketra:help-circle-open";

export function HelpCircle({
  label,
  what,
  tip,
}: {
  /** Accessible name for the button, e.g. "Help: Baseline". */
  label: string;
  /** What this is / what to enter. Two short lines at most. */
  what: string;
  /** One quick tip. */
  tip: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLSpanElement>(null);

  // One open at a time: when another circle opens, this one closes.
  useEffect(() => {
    if (!open) return;
    function onOtherOpen(e: Event) {
      if ((e as CustomEvent<string>).detail !== id) setOpen(false);
    }
    window.addEventListener(OPEN_EVENT, onOtherOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOtherOpen);
  }, [open, id]);

  // Tap elsewhere / Escape closes.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open ]);

  function toggle() {
    setOpen((o) => {
      if (!o) window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }));
      return !o;
    });
  }

  return (
    <span className="help-circle" ref={rootRef}>
      <button
        type="button"
        className="help-circle-btn"
        aria-label={label}
        aria-expanded={open}
        onClick={toggle}
      >
        <span aria-hidden="true">?</span>
      </button>
      {open && (
        <span className="help-tip-card" role="note">
          <span className="help-tip-what">{what}</span>
          <span className="help-tip-tip">
            <span className="help-tip-label">Quick tip</span>
            {tip}
          </span>
        </span>
      )}
    </span>
  );
}
