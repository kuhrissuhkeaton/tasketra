import type { ReactNode } from "react";

/**
 * v184 (redesign Phase 1, token sheet §4): the stat card -- one of at most
 * four in the row at the top of a content sheet. Label, big number, one
 * small line of context or consequence. No gauges, no donuts: the number
 * the gauge was computed from, said plainly. On a phone the row stacks
 * two-up (CSS).
 */
export function StatCard({
  label,
  value,
  context,
  help,
}: {
  label: string;
  value: ReactNode;
  /** One small line of context or consequence. */
  context?: string;
  /** Optional help circle slot (Phase 6 places them). */
  help?: ReactNode;
}) {
  return (
    <div className="stat-card">
      <div className="stat-card-label">
        {label}
        {help}
      </div>
      <div className="stat-card-value">{value}</div>
      {context && <div className="stat-card-context">{context}</div>}
    </div>
  );
}

/** The row: at most four cards. A fifth is a design error against the
 *  token sheet, so extra cards are dropped rather than squeezed in. */
export function StatCardRow({ cards }: { cards: ReactNode[] }) {
  return <div className="stat-card-row">{cards.slice(0, 4)}</div>;
}
