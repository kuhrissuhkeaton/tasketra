import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import Stripe from "stripe";

// v221: the two lifecycle emails a new paid account receives (trial ending,
// first failed payment) still spoke in the retired "Pro" tier name, and the
// failed-payment one promised a move to the Free plan -- since v219 the
// account is paused (read-only) instead. Capture sendEmail and pin the
// corrected wording.
const sent = vi.hoisted(() => [] as Array<{ to: string; subject: string; text: string; html?: string }>);
vi.mock("../../lib/notify.ts", () => ({
  sendEmail: async (to: string, subject: string, text: string, _replyTo?: string, html?: string) => {
    sent.push({ to, subject, text, html });
    return { sent: true };
  },
}));

import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser } from "./fixtures.ts";
import webhookHandler from "../stripe-webhook.mts";
import { db } from "../../lib/db.ts";

const WEBHOOK_SECRET = "whsec_test_secret_for_integration_tests";

function signedRequest(payload: object): Request {
  const rawBody = JSON.stringify(payload);
  const header = Stripe.webhooks.generateTestHeaderString({ payload: rawBody, secret: WEBHOOK_SECRET });
  return new Request("https://tasketra.com/api/stripe-webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": header },
    body: rawBody,
  });
}

describe("stripe-webhook lifecycle emails (v221 wording)", () => {
  beforeAll(async () => {
    await setupTestDb();
    process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.STRIPE_SECRET_KEY = "sk_test_not_a_real_key_never_called";
    delete process.env.ADMIN_EMAIL;
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_SECRET_KEY;
  });
  beforeEach(async () => {
    await resetTestDb();
    sent.length = 0;
  });

  it("trial-ending reminder: no Pro name, charge stated plainly", async () => {
    const user = await createTestUser("trial-ender@example.com");
    const trialEnd = Math.floor(Date.now() / 1000) + 3 * 86400;
    const res = await webhookHandler(signedRequest({
      id: "evt_trial_end_1",
      object: "event",
      type: "customer.subscription.trial_will_end",
      data: {
        object: {
          id: "sub_test_1",
          object: "subscription",
          customer: "cus_test_1",
          status: "trialing",
          trial_end: trialEnd,
          metadata: { userId: user.id },
          items: { data: [{ price: { recurring: { interval: "month" } }, current_period_end: trialEnd }] },
        },
      },
    }));
    expect(res.status).toBe(200);
    const mail = sent.find((m) => m.to === "trial-ender@example.com");
    expect(mail).toBeTruthy();
    expect(mail!.subject).toBe("Your Tasketra trial ends soon");
    expect(mail!.text).toContain("Your free trial ends on");
    expect(mail!.text).toContain("your card is charged $29 per month");
    expect(mail!.text).not.toContain("Pro");
    // v224: the branded HTML part carries the same corrected wording,
    // the hosted Level mark and the footer -- and no button (this email
    // has no action link; the billing link stays inline in the body).
    expect(mail!.html).toBeTruthy();
    expect(mail!.html).toContain("Your free trial ends on");
    expect(mail!.html).toContain("your card is charged $29 per month");
    expect(mail!.html).not.toContain("Pro");
    expect(mail!.html).toContain("/email-logo.png");
    expect(mail!.html).toContain("Tasketra — Your whole project. One place.");
    expect(mail!.html).not.toContain('bgcolor="#CFEA46"');
  });

  it("failed-payment email: full access during grace, paused after -- never the Free plan", async () => {
    const user = await createTestUser("failed-payment@example.com");
    const database = db();
    await database.sql`
      INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status)
      VALUES (${user.id}, 'cus_test_9', 'sub_test_9', 'active')
    `;
    const res = await webhookHandler(signedRequest({
      id: "evt_pay_fail_1",
      object: "event",
      type: "invoice.payment_failed",
      data: { object: { id: "in_test_1", object: "invoice", customer: "cus_test_9" } },
    }));
    expect(res.status).toBe(200);
    const mail = sent.find((m) => m.to === "failed-payment@example.com");
    expect(mail).toBeTruthy();
    expect(mail!.subject).toBe("Your Tasketra payment didn't go through");
    expect(mail!.text).toContain("We couldn't charge your card for Tasketra.");
    expect(mail!.text).toContain("you keep full access for now while we retry");
    expect(mail!.text).toContain("your workspace is paused (read-only)");
    expect(mail!.text).not.toContain("Pro");
    expect(mail!.text).not.toContain("Free plan");
    // v224: same wording in the branded HTML part, logo + footer, no button.
    expect(mail!.html).toBeTruthy();
    expect(mail!.html).toContain("We couldn't charge your card for Tasketra.");
    expect(mail!.html).toContain("you keep full access for now while we retry");
    expect(mail!.html).toContain("your workspace is paused (read-only)");
    expect(mail!.html).not.toContain("Pro");
    expect(mail!.html).not.toContain("Free plan");
    expect(mail!.html).toContain("/email-logo.png");
    expect(mail!.html).toContain("Tasketra — Your whole project. One place.");
    expect(mail!.html).not.toContain('bgcolor="#CFEA46"');
  });
});
