/**
 * v184 (redesign Phase 1, token sheet §5): the count badge. One meaning
 * everywhere -- this many things in here need a look. A red circle, white
 * bold number, 23px; the exact number up to 9, "9+" above 9 (Kk's rule,
 * option C). The accessible label always carries the EXACT count and what
 * it counts (e.g. "11 waiting"), so assistive tech never hears "9+" for
 * eleven. Plain list sizes (tab bars, group counts) do NOT use this --
 * they stay neutral grey; this is only for needs-a-look counts.
 *
 * Renders nothing at zero: a badge that says 0 asks for a look at nothing.
 */
export function CountBadge({
  count,
  label,
  className,
}: {
  /** The exact count. */
  count: number;
  /** What the count means, for the accessible label: "11 waiting",
   *  "16 high risks". Always the exact number in words. */
  label: string;
  className?: string;
}) {
  if (!Number.isFinite(count) || count <= 0) return null;
  return (
    <span
      className={className ? `count-badge ${className}` : "count-badge"}
      role="img"
      aria-label={label}
      title={label}
    >
      <span aria-hidden="true">{count > 9 ? "9+" : count}</span>
    </span>
  );
}

/** The visual text a count badge shows (exact to 9, then "9+"). Exported
 *  for tests and for the notification bell's shared rule in lib. */
export function countBadgeText(count: number): string {
  if (count <= 0) return "";
  return count > 9 ? "9+" : String(count);
}
