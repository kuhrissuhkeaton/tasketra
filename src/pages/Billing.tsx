import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AppSidebar } from "../components/AppSidebar";
import { ContentSheet } from "../components/ContentSheet";
import { useAuth } from "../lib/auth-context";
import { api, type BillingStatus } from "../lib/api";
import { fmtMoment } from "../lib/format";
import { PRO_MONTHLY_USD, PRO_ANNUAL_USD, proPriceLabel } from "../lib/pricing";
import { useDocumentTitle } from "../lib/documentTitle";
import { PageHeader, SoftCard, StatusPill } from "../components/ui";
import { announce } from "../lib/announce";

const PLAN_LABEL: Record<string, string> = {
  founding: "Founding member",
  trialing: "Free trial",
  active: "Subscribed",
  past_due: "Subscribed (payment problem)",
  paused: "Paused",
  free: "Free",
};


// The add-ons area for founding members. Nothing is for sale today, so there is no
// payment form: the only thing here records interest, through the same in-app feedback
// path the Feedback button uses (it lands in /admin/feedback, prefixed "Add-ons interest:").
function AddOnsCard() {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const text = note.trim();
      await api.submitFeedback(`Add-ons interest: ${text || "(no details given)"}`, "/app/billing");
      setSent(true);
      announce("Thanks. We've noted your interest.");
    } catch (e2: any) {
      setErr(e2?.message || "Couldn't send that. Try again?");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SoftCard title="Add-ons" className="ui-narrow billing-addons">
      <p className="muted">
        Nothing to buy today. If we ever offer optional extras, you'll choose whether to add them,
        and your free membership stays exactly as it is.
      </p>
      {sent ? (
        <p className="form-success" role="status">Thanks. We've noted that you'd like to hear about add-ons.</p>
      ) : open ? (
        <form onSubmit={send} className="billing-addons-form">
          <label htmlFor="addons-note">What would you want? (optional)</label>
          <textarea id="addons-note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="More storage, extra team seats, something else..." />
          {err && <p className="form-error">{err}</p>}
          <div className="inline-form" style={{ marginBottom: 0 }}>
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Sending..." : "Let me know"}</button>
            <button className="btn btn-ghost" type="button" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <button className="btn btn-ghost" type="button" onClick={() => setOpen(true)}>Tell us what you'd want</button>
      )}
    </SoftCard>
  );
}

export default function Billing() {
  useDocumentTitle("Billing");
  const { user, refresh } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [loadingPortal, setLoadingPortal] = useState(false);
  const [error, setError] = useState("");
  const [details, setDetails] = useState<BillingStatus | null>(null);
  const [waiting, setWaiting] = useState(false);

  const plan = user?.plan || "free";
  const billingResult = params.get("billing");
  // Set only by the trial-intent redirect (App.tsx) when it carries a
  // just-verified signup here: the person clicked the confirmation link in
  // their email and landed on Billing, so say so and name the next step.
  const verifiedArrival = params.get("verified") === "1";

  // Coming back from Stripe, our copy of the subscription is updated by a
  // webhook that can lag a few seconds. Check again for a short while rather
  // than showing "Free" right after someone paid.
  useEffect(() => {
    if (billingResult !== "success" || (plan !== "free" && plan !== "paused")) { setWaiting(false); return; }
    setWaiting(true);
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      refresh();
      if (tries >= 10) { clearInterval(timer); setWaiting(false); }
    }, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billingResult, plan]);

  useEffect(() => {
    let cancelled = false;
    api.billingStatus().then((d) => { if (!cancelled) setDetails(d); }).catch(() => {});
    return () => { cancelled = true; };
  }, [plan]);

  async function manageBilling() {
    setError("");
    setLoadingPortal(true);
    try {
      const { url } = await api.createPortalSession();
      window.location.href = url;
    } catch (err: any) {
      setError(err.message || "Couldn't open the billing portal.");
      setLoadingPortal(false);
    }
  }

  // Checkout happens on its own page now (the payment form renders inside
  // Tasketra). The already-subscribed 409 is handled there, the same way it
  // was handled here: by sending them to the portal instead.
  function upgrade(interval: "month" | "year") {
    setError("");
    navigate(`/app/billing/checkout?interval=${interval}`);
  }

  const trialOffer = details ? details.canStartTrial : true;

  // Whole days left in the trial, for the countdown next to the end date.
  // Null when there is no trial end to count down to (or it has passed).
  const trialDaysLeft = details?.trialEnd
    ? Math.ceil((new Date(details.trialEnd).getTime() - Date.now()) / 86_400_000)
    : null;

  return (
    <div className="project-shell">
      <AppSidebar />
      <main id="main-content" className="project-main">
        <ContentSheet>
        <PageHeader
          title="Billing"
          subtitle={plan === "founding" ? "Founding member \u00b7 free forever" : PLAN_LABEL[plan]}
        />

        {billingResult === "success" && plan !== "free" && plan !== "paused" && (
          <p className="form-success" style={{ marginBottom: 20 }}>
            You're all set. Thanks for subscribing to Tasketra.
          </p>
        )}
        {billingResult === "success" && (plan === "free" || plan === "paused") && waiting && (
          <p className="muted" role="status" style={{ marginBottom: 20 }}>
            Finishing up. Your plan will update in a few seconds...
          </p>
        )}
        {billingResult === "success" && (plan === "free" || plan === "paused") && !waiting && (
          <p className="muted" role="status" style={{ marginBottom: 20 }}>
            Your payment went through but your plan hasn't updated yet. Refresh in a minute; if it still hasn't changed, reply to any of our emails and we'll sort it out.
          </p>
        )}
        {billingResult === "canceled" && (
          <p className="muted" style={{ marginBottom: 20 }}>
            Checkout was canceled. No changes were made.
          </p>
        )}
        {verifiedArrival && plan === "free" && (
          <p className="form-success" style={{ marginBottom: 20 }}>
            Your email is confirmed. Next step: start your 14-day free trial below. Your card isn't charged until day 15, and you can cancel any time before then.
          </p>
        )}

        <SoftCard className="ui-narrow billing-card">
          <p className="muted" style={{ marginBottom: 4 }}>Current plan</p>
          <h2 className="billing-plan-name">
            {PLAN_LABEL[plan]}
            {plan === "founding" && <StatusPill tone="green">Free forever</StatusPill>}
          </h2>

          {plan === "founding" && (
            <p className="muted">
              As a founding member, everything in Tasketra is free for you, forever, as a
              thank-you for helping build it. No card, no trial, no catch.
            </p>
          )}

          {plan === "past_due" && (
            <div className="form-error" role="alert" style={{ marginBottom: 12 }}>
              Your last payment didn't go through. You still have full access while we retry
              {details?.graceEndsAt ? `, until about ${fmtMoment(details.graceEndsAt, null, { dayOnly: true })}` : ""}. Update your card to keep it.
              Your projects are safe either way.
            </div>
          )}

          {(plan === "trialing" || plan === "active" || plan === "past_due") && (
            <>
              {plan === "trialing" && details?.trialEnd && (
                <p>
                  Your free trial ends on <strong>{fmtMoment(details.trialEnd, null, { dayOnly: true })}</strong>
                  {trialDaysLeft !== null && trialDaysLeft > 0 && (
                    <> — <strong>{trialDaysLeft} {trialDaysLeft === 1 ? "day" : "days"} left</strong></>
                  )}.
                  {details.cancelAtPeriodEnd
                    ? " You've canceled, so you won't be charged."
                    : ` After that your card is charged ${proPriceLabel(details.interval)} until you cancel.`}
                </p>
              )}
              {plan === "active" && details?.currentPeriodEnd && (
                <p>
                  {details.cancelAtPeriodEnd
                    ? <>Canceled. Your plan stays on until <strong>{fmtMoment(details.currentPeriodEnd, null, { dayOnly: true })}</strong>, then your workspace becomes read-only (paused) and you keep all your projects.</>
                    : <>Renews on <strong>{fmtMoment(details.currentPeriodEnd, null, { dayOnly: true })}</strong> ({proPriceLabel(details.interval)}).</>}
                </p>
              )}
              <p className="muted">
                Unlimited projects, up to 25 members in your workspace, and 25GB of document storage.
                Update your card, view invoices, switch billing interval, or cancel any time, no need to contact us.
              </p>
              <button className="btn btn-primary" type="button" disabled={loadingPortal} onClick={manageBilling}>
                {loadingPortal ? "Opening..." : plan === "past_due" ? "Update payment method" : "Manage billing"}
              </button>
            </>
          )}

          {plan === "paused" && (
            <>
              <div className="form-error" role="alert" style={{ marginBottom: 12 }}>
                Your workspace is paused. Your subscription ended without a payment in place, so
                editing is off: you can still view and export everything, and all your projects
                are exactly as you left them. Subscribe to pick up right where you left off.
              </div>
              <p>
                Subscribe for the full product: unlimited projects, up to 25 members in your
                workspace, and 25GB of document storage.
                Monthly is ${PRO_MONTHLY_USD}; annual is ${PRO_ANNUAL_USD} (two months free).
              </p>
              <div className="inline-form">
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => upgrade("month")}
                >
                  Subscribe · ${PRO_MONTHLY_USD}/month
                </button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => upgrade("year")}
                >
                  Subscribe · ${PRO_ANNUAL_USD}/year (2 months free)
                </button>
              </div>
              {details?.hasBillingAccount && (
                <p className="muted">
                  Rather fix the card on your existing subscription?{" "}
                  <button className="view-banner-link" type="button" disabled={loadingPortal} onClick={manageBilling}>
                    Manage billing
                  </button>
                </p>
              )}
            </>
          )}

          {plan === "free" && (
            <>
              <p className="muted">
                Right now you're on the free plan: up to 3 active projects (finished projects don't count), up to 25 members in your workspace, and 2GB of document storage.
              </p>
              {trialOffer ? (
                <p>
                  Start a 14-day free trial for the full product: unlimited projects and 25GB of document storage.
                  Free for 14 days; your card is charged on day 15 unless you cancel.
                  Monthly is ${PRO_MONTHLY_USD}; annual is ${PRO_ANNUAL_USD} (two months free). Cancel any time from this page.
                </p>
              ) : (
                <p>
                  Subscribe for the full product: unlimited projects and 25GB of document storage.
                  Monthly is ${PRO_MONTHLY_USD}; annual is ${PRO_ANNUAL_USD} (two months free).
                </p>
              )}
              {details?.hasBillingAccount && (
                <p className="muted">
                  Your earlier subscription has ended. Everything you built is still here.
                </p>
              )}
              <div className="inline-form">
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => upgrade("month")}
                >
                  {trialOffer ? "Start trial" : "Subscribe"} · ${PRO_MONTHLY_USD}/month
                </button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => upgrade("year")}
                >
                  {trialOffer ? "Start trial" : "Subscribe"} · ${PRO_ANNUAL_USD}/year (2 months free)
                </button>
              </div>
            </>
          )}

          {error && <p className="form-error">{error}</p>}
        </SoftCard>

        {plan === "founding" && <AddOnsCard />}
        </ContentSheet>
      </main>
    </div>
  );
}
