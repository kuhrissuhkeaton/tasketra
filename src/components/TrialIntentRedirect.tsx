import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth-context";
import { takeTrialIntent } from "../lib/trialIntent";

/** v173.2: a Pro signup's trial intent is remembered at registration
 *  (lib/trialIntent) because the email-confirmation round trip used to drop
 *  it -- the tab the emailed link opens could only continue to the app home,
 *  so the trial never started. This sits in both apps' signed-in gate, the
 *  one place every post-verification entry passes through (the confirmation
 *  tab's continue, a later sign-in, a fresh app open), and sends a verified
 *  free account with a stored intent on to Billing exactly once. The intent
 *  is consumed even when the person is already on a Billing page (the
 *  original tab's path), so it can never fire late on a later visit. */
export function TrialIntentRedirect() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (!user || user.emailVerified === false) return;
    const onBilling = location.pathname.startsWith("/app/billing") || location.pathname.startsWith("/next/billing");
    if (takeTrialIntent(user) && !onBilling) {
      // ?verified=1 tells Billing this arrival came straight from the email
      // confirmation, so it can say the address is confirmed and name the
      // trial as the next step (v221) instead of dropping the person on an
      // unexplained Billing page.
      navigate("/app/billing?verified=1", { replace: true });
    }
  }, [user, location.pathname, navigate]);
  return null;
}
