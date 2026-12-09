// Billing in the new design: what to say about a person's plan, in plain
// words. Pure, so it is tested without a browser. It only reads the existing
// /api/billing-status answer; nothing here talks to Stripe or changes a plan.
import type { BillingStatus } from "../lib/api";
import { fmtMoment } from "../lib/format";
import { PRO_ANNUAL_USD, PRO_MONTHLY_USD, proPriceLabel } from "../lib/pricing";

export type Plan = BillingStatus["plan"];

export const PLAN_NAME: Record<Plan, string> = {
  founding: "Founding member",
  trialing: "Free trial",
  active: "Subscribed",
  past_due: "Subscribed, payment problem",
  paused: "Paused",
  free: "No plan yet",
};

const day = (v: string) => fmtMoment(v, null, { dayOnly: true });

/** Whole days left in a trial, or null when there is nothing to count down. */
export function trialDaysLeft(trialEnd: string | null | undefined, now = Date.now()): number | null {
  if (!trialEnd) return null;
  const n = Math.ceil((new Date(trialEnd).getTime() - now) / 86_400_000);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export type BillingSummary = {
  /** A warning to show first, in words (never colour alone). */
  warning: string | null;
  /** Sentences about the plan, most important first. */
  lines: string[];
  /** Who can open the Stripe portal to change card, invoices or cancel. */
  canManage: boolean;
  /** Which start buttons to offer, if any. */
  start: "trial" | "subscribe" | null;
};

export function billingSummary(plan: Plan, d: BillingStatus | null, now = Date.now()): BillingSummary {
  const prices = `Monthly is $${PRO_MONTHLY_USD}. Yearly is $${PRO_ANNUAL_USD}, which is two months free.`;
  switch (plan) {
    case "founding":
      return { warning: null, canManage: false, start: null, lines: ["As a founding member, everything in Tasketra is free for you, for good. No card and no trial. Thank you for helping build it."] };
    case "trialing": {
      const lines: string[] = [];
      if (d?.trialEnd) {
        const left = trialDaysLeft(d.trialEnd, now);
        lines.push(`Your free trial ends on ${day(d.trialEnd)}${left ? `, ${left} ${left === 1 ? "day" : "days"} from now` : ""}.`);
        lines.push(d.cancelAtPeriodEnd ? "You have canceled, so you won't be charged." : `After that your card is charged ${proPriceLabel(d.interval)} until you cancel.`);
      }
      lines.push("Change your card, see receipts, switch between monthly and yearly, or cancel at any time.");
      return { warning: null, canManage: true, start: null, lines };
    }
    case "active": {
      const lines: string[] = [];
      if (d?.currentPeriodEnd) {
        lines.push(d.cancelAtPeriodEnd
          ? `You have canceled. Your plan stays on until ${day(d.currentPeriodEnd)}. After that your account becomes view-only and you keep all your projects.`
          : `Your plan renews on ${day(d.currentPeriodEnd)}, at ${proPriceLabel(d.interval)}.`);
      }
      lines.push("Change your card, see receipts, switch between monthly and yearly, or cancel at any time.");
      return { warning: null, canManage: true, start: null, lines };
    }
    case "past_due":
      return {
        warning: `Your last payment didn't go through. You still have full access while we try again${d?.graceEndsAt ? `, until about ${day(d.graceEndsAt)}` : ""}. Update your card to keep it. Your projects are safe either way.`,
        canManage: true, start: null, lines: [],
      };
    case "paused":
      return {
        warning: "Your account is paused. Your subscription ended without a payment in place, so you can view and download everything but not change it. Your projects are exactly as you left them.",
        canManage: !!d?.hasBillingAccount, start: "subscribe",
        lines: [`Subscribe to pick up where you left off. ${prices}`],
      };
    case "free":
    default: {
      const trial = d ? d.canStartTrial : true;
      const lines = ["You can keep working in projects you were invited to. To make your own projects, start a plan."];
      lines.push(trial
        ? `Try everything free for 14 days. Your card is charged on day 15 unless you cancel first. ${prices}`
        : `Subscribe for unlimited projects and 25 GB of file storage. ${prices}`);
      if (d?.hasBillingAccount) lines.push("Your earlier subscription has ended. Everything you made is still here.");
      return { warning: null, canManage: false, start: trial ? "trial" : "subscribe", lines };
    }
  }
}
