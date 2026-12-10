import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, type BillingStatus } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { PRO_ANNUAL_USD, PRO_MONTHLY_USD } from "../../lib/pricing";
import { PLAN_NAME, billingSummary } from "../billing";
import { kindMessage } from "../people";
import { clearBillingCache } from "../useBilling";

// Billing in the new design. It reads the same /api/billing-status as the
// classic page and opens the same Stripe portal; paying happens on the new
// checkout page (v252), which makes the same server calls as the classic one.
// Stripe sends people back to /app/billing, which forwards here with its
// ?billing=… note intact.

/** Where the start buttons go: the checkout page in the new design. */
export const checkoutHref = (interval: "month" | "year") => `/next/billing/checkout?interval=${interval}`;

export default function Billing({ go = (url: string) => window.location.assign(url) }: { go?: (url: string) => void }) {
  useDocumentTitle("Billing");
  const { user, refresh } = useAuth();
  const [params] = useSearchParams();
  const [details, setDetails] = useState<BillingStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const plan = user?.plan ?? "free";
  const result = params.get("billing");
  const verified = params.get("verified") === "1";

  async function load() {
    setLoadFailed(false);
    try { setDetails(await api.billingStatus()); } catch { setLoadFailed(true); }
  }
  useEffect(() => { clearBillingCache(); void load(); }, [plan]);

  // Back from paying: our copy of the plan is updated by Stripe a few seconds
  // later, so check again for a short while instead of saying "No plan yet".
  useEffect(() => {
    if (result !== "success" || (plan !== "free" && plan !== "paused")) { setWaiting(false); return; }
    setWaiting(true);
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      void refresh();
      if (tries >= 10) { clearInterval(timer); setWaiting(false); }
    }, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, plan]);

  async function manage() {
    setError(null);
    setOpening(true);
    try {
      const { url } = await api.createPortalSession();
      go(url);
    } catch (err) {
      setError(kindMessage(err, "We could not open your billing page just now. Nothing was changed. Try again in a moment."));
      setOpening(false);
    }
  }

  if (!user) return null;
  const s = billingSummary(plan, details);
  const unpaid = plan === "free" || plan === "paused";

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">Settings</p>
          <h1 className="nx-h1">Billing</h1>
          <p className="nx-lede">Your plan, and where to change your card, see receipts or cancel.</p>
        </div>
      </div>

      <div className="nx-settings">
        {result === "success" && !unpaid && <p className="nx-ok" role="status">You're all set. Thank you for subscribing to Tasketra.</p>}
        {result === "success" && unpaid && waiting && <p className="nx-muted" role="status">Finishing up. Your plan will update in a few seconds…</p>}
        {result === "success" && unpaid && !waiting && (
          <p className="nx-warn" role="status">Your payment went through, but your plan hasn't updated yet. Refresh in a minute. If it still hasn't changed, reply to any of our emails and we will sort it out.</p>
        )}
        {result === "canceled" && <p className="nx-muted" role="status">You left checkout. Nothing was charged and nothing changed.</p>}
        {verified && plan === "free" && (
          <p className="nx-ok" role="status">Your email is confirmed. Next, start your 14-day free trial below. Your card isn't charged until day 15, and you can cancel any time before then.</p>
        )}

        <section className="nx-card nx-card-pad" aria-labelledby="nx-bill-plan">
          <p className="nx-field-label">Your plan</p>
          <h2 className="nx-settings-title nx-bill-plan" id="nx-bill-plan">
            {PLAN_NAME[plan]}
            {plan === "founding" && <span className="nx-pill">Free for good</span>}
          </h2>
          {loadFailed && (
            <div role="alert">
              <p>We could not load your plan details. Your plan itself is fine.</p>
              <button type="button" className="nx-btn nx-btn-outline" onClick={() => void load()}>Try again</button>
            </div>
          )}
          {s.warning && <p className="nx-warn nx-bill-warn" role="alert">{s.warning}</p>}
          {s.lines.map((l) => <p key={l} className="nx-bill-line">{l}</p>)}

          {s.start && (
            <div className="nx-bill-start">
              <a className="nx-btn nx-btn-primary" href={checkoutHref("month")}>
                {s.start === "trial" ? "Start free trial" : "Subscribe"}, ${PRO_MONTHLY_USD} a month
              </a>
              <a className="nx-btn nx-btn-outline" href={checkoutHref("year")}>
                {s.start === "trial" ? "Start free trial" : "Subscribe"}, ${PRO_ANNUAL_USD} a year
              </a>
            </div>
          )}
          {s.canManage && (
            <div>
              <button type="button" className={`nx-btn ${s.start ? "nx-btn-outline" : "nx-btn-primary"}`} disabled={opening} onClick={() => void manage()}>
                {opening ? "Opening…" : plan === "past_due" ? "Update your card" : plan === "paused" ? "Fix the card on your old subscription" : "Manage billing"}
              </button>
              <p className="nx-fine">Opens Stripe, our payment provider, in this tab. You come back here when you're done.</p>
            </div>
          )}
          {error && <p className="nx-error" role="alert">{error}</p>}
        </section>

        {plan === "founding" && <AddOnsCard />}
      </div>
    </>
  );
}

/** Founding members: nothing is for sale. This only notes interest, through the feedback inbox. */
function AddOnsCard() {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.submitFeedback(`Add-ons interest: ${note.trim() || "(no details given)"}`, "/next/billing");
      setSent(true);
    } catch (err) {
      setError(kindMessage(err, "That did not send. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-bill-addons">
      <h2 className="nx-settings-title" id="nx-bill-addons">Add-ons</h2>
      <p className="nx-muted">Nothing to buy today. If we ever offer extras, you choose whether to add them, and your free membership stays exactly as it is.</p>
      {sent ? (
        <p className="nx-ok" role="status">Thank you. We have noted that you would like to hear about add-ons.</p>
      ) : open ? (
        <form onSubmit={send} noValidate>
          <label className="nx-field">
            <span className="nx-field-label">What would you want? (optional)</span>
            <textarea className="nx-input" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="More storage, more team seats, something else" />
          </label>
          {error && <p className="nx-error" role="alert">{error}</p>}
          <div className="nx-confirm-actions">
            <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>{busy ? "Sending…" : "Let me know"}</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div><button type="button" className="nx-btn nx-btn-outline" onClick={() => setOpen(true)}>Tell us what you'd want</button></div>
      )}
    </section>
  );
}
