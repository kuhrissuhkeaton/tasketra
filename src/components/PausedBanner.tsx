import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth-context";

/**
 * v219: the app-wide paused notice. A workspace whose trial ended without
 * a subscription is read-only (the "paused" plan in netlify/lib/billing.ts);
 * this bar says so at the top of every app screen's content sheet, with
 * the way back. It renders inside ContentSheet (see there), so print
 * routes, public share pages and auth pages never carry it. On the
 * Billing page itself it stays out of the way -- that page carries the
 * full paused state, including the subscribe buttons.
 */
export function PausedBanner() {
  const { user } = useAuth();
  const location = useLocation();
  if (!user || user.plan !== "paused") return null;
  if (location.pathname.startsWith("/app/billing")) return null;
  return (
    <div className="paused-banner" role="alert">
      <p className="paused-banner-text">
        Your workspace is paused — your trial ended without a subscription. You can view and
        export everything; editing is off until you subscribe.
      </p>
      <Link className="btn btn-primary" to="/app/billing">
        Subscribe to keep editing
      </Link>
    </div>
  );
}
