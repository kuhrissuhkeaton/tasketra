// Budget (mockup R2) in plain terms: a total, an optional reserve, the
// budget split into categories (planned, committed, spent), and spending
// entries. Pure.
import type { BudgetData, BudgetLine, CostEntry } from "../lib/api";
import { fmtDay } from "../lib/format";

export type Summary = {
  total: number | null;
  reserve: number;
  spent: number;
  left: number;
  spentPct: number;
  reservePct: number;
  /** How much of the work was planned to be done by now, if the plan has dates. */
  plannedPct: number | null;
};

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export function budgetSummary(b: BudgetData): Summary {
  const total = b.budgetAtCompletion && b.budgetAtCompletion > 0 ? b.budgetAtCompletion : null;
  const reserve = b.contingencyReserve ?? 0;
  const spent = b.metrics.ac ?? b.costEntries.reduce((n, e) => n + e.amount, 0);
  return {
    total,
    reserve,
    spent,
    left: (total ?? 0) - spent,
    spentPct: total ? pct(spent, total) : 0,
    reservePct: total ? pct(reserve, total) : 0,
    plannedPct: b.metrics.pvPercent === null ? null : Math.round(b.metrics.pvPercent * 100), // a 0-1 fraction
  };
}

/** The spending pace in words, from the cost performance index. Null when it cannot be worked out yet. */
export function paceWords(cpi: number | null): { label: string; kind: "ok" | "soon" | "late"; detail: string } | null {
  if (cpi === null || !Number.isFinite(cpi)) return null;
  const per = `For every $1 spent, about $${cpi.toFixed(2)} of planned work is done.`;
  if (cpi >= 0.95) return { label: "Spending on plan", kind: "ok", detail: per };
  if (cpi >= 0.85) return { label: "Spending a little fast", kind: "soon", detail: `${per} Keep an eye on it.` };
  return { label: "Spending faster than the work", kind: "late", detail: `${per} Look at what is costing more than planned.` };
}

/** "$1,250.50", "1250", "1,250" -> 1250.5. Null when it is not a number. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Number(clean);
}

// ---------------------------------------------------------------------------
// Categories

export type LineTotals = {
  planned: number;
  committed: number;
  /** Spending sorted into a category. */
  spentInLines: number;
  /** Spending not sorted into any category (or into one since removed). */
  unsorted: number;
  /** What is already promised or paid: per category the larger of committed and spent, plus unsorted spending. */
  obligated: number;
};

export function lineTotals(lines: BudgetLine[], entries: CostEntry[]): LineTotals {
  const live = new Set(lines.map((l) => l.id));
  const spentBy = new Map<string, number>();
  let unsorted = 0;
  for (const e of entries) {
    const amount = Number(e.amount);
    if (e.budget_line_id && live.has(e.budget_line_id)) spentBy.set(e.budget_line_id, (spentBy.get(e.budget_line_id) ?? 0) + amount);
    else unsorted += amount;
  }
  let planned = 0, committed = 0, spentInLines = 0, obligated = unsorted;
  for (const l of lines) {
    const spent = spentBy.get(l.id) ?? 0;
    planned += l.planned;
    committed += l.committed;
    spentInLines += spent;
    obligated += Math.max(l.committed, spent);
  }
  return { planned, committed, spentInLines, unsorted, obligated };
}

/** Spent per category, from the entries on screen (so it updates the moment an entry is added or removed). */
export function spentByLine(entries: CostEntry[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of entries) if (e.budget_line_id) m.set(e.budget_line_id, (m.get(e.budget_line_id) ?? 0) + Number(e.amount));
  return m;
}

/**
 * The reserve still untouched: the reserve is only drawn on once what is
 * promised or paid goes past the rest of the budget.
 */
export function reserveLeft(total: number, reserve: number, obligated: number): number {
  const beyond = Math.max(0, obligated - (total - reserve));
  return Math.max(0, reserve - beyond);
}

// ---------------------------------------------------------------------------
// Fiscal years

export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type FiscalYear = { key: number; label: string; range: string };

/**
 * The fiscal year a date falls in. Named by the year it ends, like "FY27"
 * for Oct 1, 2026 to Sep 30, 2027. With no start month (or January) the
 * fiscal year is the calendar year, named in full.
 */
export function fiscalYearOf(dateKey: string, startMonth: number | null | undefined): FiscalYear {
  const y = Number(dateKey.slice(0, 4));
  const m = Number(dateKey.slice(5, 7));
  if (!startMonth || startMonth === 1) {
    return { key: y, label: String(y), range: `Jan 1 to Dec 31, ${y}` };
  }
  const end = m >= startMonth ? y + 1 : y;
  const startKey = `${end - 1}-${String(startMonth).padStart(2, "0")}-01`;
  const endMonth = startMonth - 1; // 1-12
  const lastDay = new Date(Date.UTC(end, endMonth, 0)).getUTCDate();
  const endKey = `${end}-${String(endMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { key: end, label: `FY${String(end).slice(2)}`, range: `${fmtDay(startKey)} to ${fmtDay(endKey)}` };
}

/** Spending per fiscal year, oldest first. */
export function spendByFiscalYear(entries: CostEntry[], startMonth: number | null | undefined): (FiscalYear & { amount: number })[] {
  const m = new Map<number, FiscalYear & { amount: number }>();
  for (const e of entries) {
    const fy = fiscalYearOf(e.incurred_date.slice(0, 10), startMonth);
    const row = m.get(fy.key) ?? { ...fy, amount: 0 };
    row.amount += Number(e.amount);
    m.set(fy.key, row);
  }
  return [...m.values()].sort((a, b) => a.key - b.key);
}
