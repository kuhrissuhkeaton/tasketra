// v172 (Plan A, "Layer It"): the shared building blocks every layered
// surface is made from, so Risks, Budget, Decisions and the rest are one
// kit, not eleven one-offs. Three ideas from the research: lead with a
// summary (StatCards), group the detail and let groups collapse
// (LayerGroup), and keep teaching text behind a user-triggered
// disclosure (HowItWorks) or in an empty state that teaches (TeachEmpty).
//
// LayerGroup remembers its open state per group id in localStorage,
// following the dashPrefs pattern, so a group a user collapsed stays
// collapsed on the next visit.

import { useId, useRef, useState } from "react";
import { HelpCircle } from "./HelpCircle";
import { Link } from "react-router-dom";

export function StatCards({ children }: { children: React.ReactNode }) {
  return <div className="layer-stats">{children}</div>;
}

export function StatCard({
  label,
  value,
  sub,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "warn" | "bad" | "ok";
  onClick?: () => void;
}) {
  const cls = `layer-stat${tone ? ` layer-stat-${tone}` : ""}`;
  const inner = (
    <>
      <span className="layer-stat-label">{label}</span>
      <span className="layer-stat-value">{value}</span>
      {sub && <span className="layer-stat-sub">{sub}</span>}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={`${cls} layer-stat-btn`} onClick={onClick}>
        {inner}
      </button>
    );
  }
  return <div className={cls}>{inner}</div>;
}

function readGroupOpen(key: string, fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}

/**
 * v202: the collapse pattern's remembered open state, shared by
 * LayerGroup and the register sections (ProjectHome's RegisterSection)
 * so every collapsible surface remembers the same way: per section id
 * in localStorage, following the dashPrefs pattern.
 */
export function useLayerOpen(id: string, defaultOpen: boolean): [boolean, () => void] {
  const key = `tasketra:layer:${id}`;
  const [open, setOpen] = useState<boolean>(() => readGroupOpen(key, defaultOpen));
  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(key, next ? "1" : "0");
    } catch {
      // session-only is fine
    }
  }
  return [open, toggle];
}

/** Count badges cap at 9 ("9+") per the Gate Zero badge rule. */
export function badgeCount(n: number): string {
  return n > 9 ? "9+" : String(n);
}

export function LayerGroup({
  id,
  title,
  count,
  attention,
  help,
  filter,
  defaultOpen = true,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  /** v202 (collapse pattern, Wren Dec 3): a collapsed-or-not header
   *  still reports what needs attention as a red badge, capped 9+. */
  attention?: number;
  /** v204: an optional help circle beside the header, for headers whose
   *  count + red badge pair needs a word of explanation. Rendered as a
   *  sibling of the toggle button, never inside it. */
  help?: { label: string; what: string; tip: string };
  /** v204: when present, the grey count and the red badge become
   *  buttons -- the count shows everything, the badge shows only the
   *  needs-attention rows. They render as siblings of the toggle
   *  button (buttons cannot nest), and clicking one opens the group
   *  if it was folded. */
  filter?: {
    mode: "all" | "attention";
    onShowAll: () => void;
    onShowAttention: () => void;
    allLabel: string;
    attentionLabel: string;
  };
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, toggle] = useLayerOpen(id, defaultOpen);
  const panelId = useId();
  const headId = useId();
  const toggleBtnRef = useRef<HTMLButtonElement>(null);

  return (
    <section className="layer-group" aria-labelledby={headId}>
      <h3
        className={`layer-group-head${filter ? " has-filter" : ""}`}
        id={headId}
        onClick={(e) => {
          // v213: the whole header row is the tap target (the Dec 3
          // collapse pattern). In the filter variant the toggle button
          // shrinks to the title, which left the chevron and the rest
          // of the row dead -- the group read as "not collapsing". The
          // row now owns the toggle; the toggle button carries no own
          // onClick (clicks on it bubble here, and keyboard Enter/Space
          // fire a click on the focused button, so both still work).
          // The filter numbers and the help circle keep their own
          // jobs: a click on them, or inside the help tip, never folds.
          const el = e.target as HTMLElement;
          if (el.closest(".help-circle")) return;
          const b = el.closest("button");
          if (b && b !== toggleBtnRef.current) return;
          toggle();
        }}
      >
        <button
          ref={toggleBtnRef}
          type="button"
          className="layer-group-btn"
          aria-expanded={open}
          aria-controls={panelId}
        >
          {/* v204.1: in the filter variant the chevron leaves the button
              and closes the header row instead (rendered after the help
              circle below), so the row reads title, counts, help, chevron
              -- the same order as every other group header in the app. */}
          {!filter && (
            <span className={`layer-group-chev${open ? " is-open" : ""}`} aria-hidden="true">
              ▸
            </span>
          )}
          <span className="layer-group-title">{title}</span>
          {!filter && typeof count === "number" && <span className="layer-group-count">{count}</span>}
          {!filter && typeof attention === "number" && attention > 0 && (
            <span className="layer-group-attn">{badgeCount(attention)}</span>
          )}
        </button>
        {filter && typeof count === "number" && (
          <button
            type="button"
            className={`layer-group-count layer-group-num-btn${filter.mode === "all" ? " is-active" : ""}`}
            aria-pressed={filter.mode === "all"}
            aria-label={filter.allLabel}
            onClick={() => {
              if (!open) toggle();
              filter.onShowAll();
            }}
          >
            {count}
          </button>
        )}
        {filter && typeof attention === "number" && attention > 0 && (
          <button
            type="button"
            className={`layer-group-attn layer-group-num-btn${filter.mode === "attention" ? " is-active" : ""}`}
            aria-pressed={filter.mode === "attention"}
            aria-label={filter.attentionLabel}
            onClick={() => {
              if (!open) toggle();
              filter.onShowAttention();
            }}
          >
            {badgeCount(attention)}
          </button>
        )}
        {help && <HelpCircle label={help.label} what={help.what} tip={help.tip} />}
        {filter && (
          <span className={`layer-group-chev${open ? " is-open" : ""}`} aria-hidden="true">
            ▸
          </span>
        )}
      </h3>
      <div id={panelId} className="layer-group-body" hidden={!open}>
        {open ? children : null}
      </div>
    </section>
  );
}

/**
 * The teaching-text disclosure: one quiet line on the working surface
 * ("How risks work"), the explanation appears only when asked for, and a
 * Learn link is offered when a full article exists. `article` is a Learn
 * article slug; the link lands on /app/resources?article=<slug>.
 */
export function HowItWorks({
  label,
  article,
  children,
}: {
  label: string;
  article?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="layer-how">
      <button
        type="button"
        className="layer-how-btn"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      <div id={panelId} className="layer-how-body" hidden={!open}>
        {open && (
          <>
            <div className="layer-how-text">{children}</div>
            {article && (
              <Link className="layer-how-link" to={`/app/resources?article=${article}`}>
                Read more in Learn
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** An empty state that teaches: what this is, why it matters, one action. */
export function TeachEmpty({
  title,
  body,
  actionLabel,
  onAction,
  article,
}: {
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  article?: string;
}) {
  return (
    <div className="layer-empty">
      <p className="layer-empty-title">{title}</p>
      <p className="layer-empty-body">{body}</p>
      <div className="layer-empty-actions">
        {actionLabel && onAction && (
          <button type="button" className="btn btn-primary" onClick={onAction}>
            {actionLabel}
          </button>
        )}
        {article && (
          <Link className="btn-link" to={`/app/resources?article=${article}`}>
            How this works
          </Link>
        )}
      </div>
    </div>
  );
}
