// Shared ordering for risks and decisions, with no dependency on the browser
// API client, so the server's emailed reports (netlify/lib/reportSchedule.ts)
// sort exactly as the screens do.
type Level = "low" | "medium" | "high";
const RANK: Record<Level, number> = { low: 1, medium: 2, high: 3 };

/** Open and watched risks, worst first (likelihood times impact), then oldest. */
export function activeRisks<T extends { status: string; probability: Level; impact: Level; created_at: string }>(risks: T[]): T[] {
  return risks
    .filter((r) => r.status !== "resolved")
    .sort((a, b) => RANK[b.probability] * RANK[b.impact] - RANK[a.probability] * RANK[a.impact] || a.created_at.localeCompare(b.created_at));
}

/** Open decisions, soonest deadline first, then oldest. */
export function openDecisions<T extends { status: string; deadline: string | null; created_at: string }>(items: T[]): T[] {
  return items.filter((d) => d.status === "open").sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.created_at.localeCompare(b.created_at));
}
