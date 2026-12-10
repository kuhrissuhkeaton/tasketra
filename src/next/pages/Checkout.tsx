import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { proPriceLabel } from "../../lib/pricing";
import { loadStripeJs, type EmbeddedCheckoutHandle } from "../../lib/stripeJs";
import { kindMessage } from "../people";
import { NEXT_BASE } from "../nav";

const BILLING = `${NEXT_BASE}/billing`;

/**
 * v252: checkout in the new design. The same server calls as the classic
 * page, in the same order, with nothing about Stripe or the server changed:
 * an embedded Stripe form; the hosted Stripe page if that cannot start; and
 * the Stripe portal when a subscription already exists (409). Stripe still
 * returns people to /app/billing, which forwards to the new Billing page.
 */
export default function Checkout() {
  useDocumentTitle("Checkout");
  const [params] = useSearchParams();
  const interval: "month" | "year" = params.get("interval") === "year" ? "year" : "month";
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [fallbackBusy, setFallbackBusy] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let embedded: EmbeddedCheckoutHandle | null = null;

    async function openPortal() {
      // A subscription already exists (for example one with a failed
      // payment): the portal is where it gets fixed, not a second checkout.
      try {
        const { url } = await api.createPortalSession();
        window.location.href = url;
      } catch {
        if (!cancelled) setError("You already have a subscription. Open Billing and choose Manage billing to change it or update your card.");
      }
    }

    (async () => {
      try {
        const { clientSecret, publishableKey } = await api.createCheckoutSessionEmbedded(interval);
        if (cancelled) return;
        const stripeFactory = await loadStripeJs();
        if (cancelled) return;
        if (!stripeFactory) {
          setError("The secure payment form could not load. You can use Stripe's standard checkout page instead.");
          return;
        }
        const handle = await stripeFactory(publishableKey).initEmbeddedCheckout({ clientSecret });
        if (cancelled) { handle.destroy(); return; }
        embedded = handle;
        if (frameRef.current) {
          handle.mount(frameRef.current);
          setReady(true);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 409) { await openPortal(); return; }
        setError(kindMessage(err, "We could not start checkout just now. Nothing was charged."));
      }
    })();

    return () => {
      cancelled = true;
      embedded?.destroy();
    };
  }, [interval]);

  async function useStandardCheckout() {
    setError(null);
    setFallbackBusy(true);
    try {
      const { url } = await api.createCheckoutSession(interval);
      window.location.href = url;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        try {
          const { url } = await api.createPortalSession();
          window.location.href = url;
          return;
        } catch { /* fall through to the plain message below */ }
      }
      setError(kindMessage(err, "We could not start checkout just now. Nothing was charged."));
      setFallbackBusy(false);
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={BILLING}>Billing</Link> / Checkout</p>
          <h1 className="nx-h1">Checkout</h1>
        </div>
      </div>

      <div className="nx-settings">
        <section className="nx-card nx-card-pad nx-checkout" aria-labelledby="nx-co-plan">
          <p className="nx-field-label">Plan</p>
          <h2 className="nx-settings-title" id="nx-co-plan">Tasketra</h2>
          <p className="nx-bill-line"><strong>{proPriceLabel(interval)}</strong>. Renews automatically until you cancel. Cancel any time from Billing.</p>

          {!error && !ready && <p className="nx-muted" role="status">Loading the secure payment form…</p>}

          {/* Stripe mounts its form into this container. */}
          <div ref={frameRef} className="nx-checkout-frame" />
          {ready && (
            <p className="nx-fine">Payments are processed securely by Stripe. Your card details never touch Tasketra's servers.</p>
          )}

          {error && (
            <>
              <p className="nx-error" role="alert">{error}</p>
              <div className="nx-confirm-actions">
                <button type="button" className="nx-btn nx-btn-primary" disabled={fallbackBusy} onClick={() => void useStandardCheckout()}>
                  {fallbackBusy ? "Opening…" : "Use standard checkout instead"}
                </button>
                <Link className="nx-btn nx-btn-outline" to={BILLING}>Back to Billing</Link>
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
