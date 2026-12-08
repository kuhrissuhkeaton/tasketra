// Trial and plan wording for the new app. Pure functions so the words can
// be tested without a browser. Prices come from lib/pricing (the one source
// of truth); nothing here talks to Stripe or changes billing.
import { PRO_ANNUAL_USD, PRO_MONTHLY_USD } from "../lib/pricing";
import { dayKeyInZone, fmtDay } from "../lib/format";

export const TRIAL_LENGTH_DAYS = 14;
const DAY_MS = 86_400_000;

/** Whole days until the trial ends, rounded up; 0 on the last day or after. Null without a date. */
export function trialDaysLeft(trialEnd: string | null | undefined, now: number = Date.now()): number | null {
  if (!trialEnd) return null;
  const end = new Date(trialEnd).getTime();
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.ceil((end - now) / DAY_MS));
}

/** "Day 6 of 14", counted from the end date. */
export function trialDayOf(daysLeft: number): string {
  const day = Math.min(TRIAL_LENGTH_DAYS, Math.max(1, TRIAL_LENGTH_DAYS - daysLeft + 1));
  return `Day ${day} of ${TRIAL_LENGTH_DAYS}`;
}

/** Share of the trial used, 0 to 100, for the progress bar. */
export function trialPercentUsed(daysLeft: number): number {
  const used = TRIAL_LENGTH_DAYS - daysLeft;
  return Math.round(Math.min(TRIAL_LENGTH_DAYS, Math.max(0, used)) / TRIAL_LENGTH_DAYS * 100);
}

/** "9 days left in your free trial." / "1 day left…" / "Your free trial ends today." */
export function trialHeadline(daysLeft: number): string {
  if (daysLeft <= 0) return "Your free trial ends today.";
  return `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left in your free trial.`;
}

/** "$29" or "$290" for the first charge, by the interval chosen at checkout. */
export function firstChargeAmount(interval: "month" | "year" | null | undefined): string {
  return interval === "year" ? `$${PRO_ANNUAL_USD}` : `$${PRO_MONTHLY_USD}`;
}

/** "Dec 21": the day in the viewer's zone, through the app's one date formatter. */
export function shortDate(iso: string): string {
  return fmtDay(dayKeyInZone(iso), { year: false });
}

/**
 * The sentence under the headline. When the person has already cancelled,
 * it says so instead of promising a charge that will not happen.
 */
export function trialDetail(opts: {
  trialEnd: string;
  interval: "month" | "year" | null | undefined;
  cancelAtPeriodEnd: boolean;
}): string {
  if (opts.cancelAtPeriodEnd) {
    return `You have cancelled, so you will not be charged. You can use everything until ${shortDate(opts.trialEnd)}.`;
  }
  return `Your first charge of ${firstChargeAmount(opts.interval)} is on ${shortDate(opts.trialEnd)}. Cancel before then and you pay nothing.`;
}

/** Morning, afternoon or evening, by the viewer's clock. */
export function greeting(date: Date = new Date()): string {
  const h = date.getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}
