import { useEffect, useState } from "react";
import { api, type BillingStatus, type User } from "../lib/api";

// Reads the existing /api/billing-status (read-only) for the plan notices.
// Only accounts that will show a notice (trialing, paused) ask, and the
// answer is shared for the life of the page so moving between screens does
// not call the function again (Netlify credit guidance in CLAUDE.md).

let cache: { userId: string; promise: Promise<BillingStatus | null> } | null = null;

export function needsBillingDetails(plan: User["plan"]): boolean {
  return plan === "trialing" || plan === "paused";
}

export function loadBilling(userId: string): Promise<BillingStatus | null> {
  if (!cache || cache.userId !== userId) {
    cache = { userId, promise: api.billingStatus().catch(() => null) };
  }
  return cache.promise;
}

/** For tests and sign-out. */
export function clearBillingCache(): void {
  cache = null;
}

export function useBilling(user: User | null): BillingStatus | null {
  const [details, setDetails] = useState<BillingStatus | null>(null);
  const userId = user?.id;
  const wanted = !!user && needsBillingDetails(user.plan);
  useEffect(() => {
    if (!userId || !wanted) { setDetails(null); return; }
    let live = true;
    loadBilling(userId).then((d) => { if (live) setDetails(d); });
    return () => { live = false; };
  }, [userId, wanted]);
  return details;
}
