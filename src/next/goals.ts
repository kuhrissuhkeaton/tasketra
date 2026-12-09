// Goals on the Charter tab: what the project is working toward, each with a
// date and how it is going. These are the project's objectives; key results
// are shown, not edited (Dec 2026: nobody measured them). Pure, so it is
// tested without a browser.
import type { Objective } from "../lib/api";
import { fmtDay } from "../lib/format";

export const GOAL_STATUSES: { key: Objective["status"]; label: string; tone: "ok" | "soon" | "late" | "neutral" }[] = [
  { key: "on_track", label: "On track", tone: "ok" },
  { key: "at_risk", label: "At risk", tone: "soon" },
  { key: "off_track", label: "Off track", tone: "late" },
  { key: "achieved", label: "Achieved", tone: "neutral" },
];
export const goalStatus = (s: Objective["status"]) => GOAL_STATUSES.find((x) => x.key === s) ?? GOAL_STATUSES[0];

/** Open goals first (worst first), achieved ones last; soonest date first within each. */
export function orderGoals(goals: Objective[]): Objective[] {
  const order: Record<string, number> = { off_track: 0, at_risk: 1, on_track: 2, achieved: 3 };
  return [...goals].sort((a, b) =>
    order[a.status] - order[b.status] ||
    (a.target_date ?? "9999").localeCompare(b.target_date ?? "9999") ||
    a.created_at.localeCompare(b.created_at));
}

/** True when a goal is not achieved and its date has passed. */
export function goalLate(g: Objective, today: string): boolean {
  return g.status !== "achieved" && !!g.target_date && g.target_date.slice(0, 10) < today;
}

/** "Owner: Sam Ortiz · By Mar 31, 2027" */
export function goalSub(g: Objective): string {
  return [`Owner: ${g.owner_name || "No one yet"}`, g.target_date ? `By ${fmtDay(g.target_date)}` : "No date yet"].join(" · ");
}

/** A key result read out: "Days to answer: 40 of 7 days" */
export function keyResultWords(kr: Objective["key_results"][number]): string {
  if (kr.metric_type === "boolean") return `${kr.title}: ${Number(kr.current_value) >= 1 ? "Done" : "Not yet"}`;
  const n = (v: number) => (kr.metric_type === "currency" ? `$${Number(v).toLocaleString("en-US")}` : `${Number(v).toLocaleString("en-US")}${kr.metric_type === "percent" ? "%" : ""}`);
  return `${kr.title}: ${n(kr.current_value)} of ${n(kr.target_value)}${kr.unit && kr.metric_type === "number" ? ` ${kr.unit}` : ""}`;
}
