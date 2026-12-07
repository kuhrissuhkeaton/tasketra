// @vitest-environment jsdom
//
// The Billing page: payment-problem banner, trial and renewal dates, and the
// upgrade hand-off to the checkout page (v148; the already-subscribed 409
// handling lives there now and is covered by checkout.test.tsx).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let plan = "past_due";
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", email: "me@example.com", plan, emailVerified: true }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));
vi.mock("../components/AppSidebar", () => ({ AppSidebar: () => null }));

const calls = { status: vi.fn(), checkout: vi.fn(), portal: vi.fn() };
const submit = vi.fn();
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, billingStatus: () => calls.status(), createCheckoutSession: (i: string) => calls.checkout(i), createPortalSession: () => calls.portal(), submitFeedback: (m: string, p: string) => submit(m, p) } };
});

import Billing from "../pages/Billing";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => { Object.values(calls).forEach((c) => c.mockReset()); container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const render = async (url = "/app/billing") => { await act(async () => { root.render(<MemoryRouter initialEntries={[url]}><Billing /></MemoryRouter>); }); await flush(); };
const button = (t: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(t)) as HTMLButtonElement;

describe("Billing page", () => {
  it("explains a failed payment and offers the card update", async () => {
    plan = "past_due";
    calls.status.mockResolvedValue({ plan: "past_due", graceEndsAt: "2026-11-01T00:00:00Z", canStartTrial: false, hasBillingAccount: true, cancelAtPeriodEnd: false });
    await render();
    expect(container.textContent).toContain("didn't go through");
    expect(button("Update payment method")).toBeTruthy();
  });

  it("shows when the trial ends and what happens next", async () => {
    plan = "trialing";
    calls.status.mockResolvedValue({ plan: "trialing", trialEnd: "2026-10-30T12:00:00Z", interval: "month", cancelAtPeriodEnd: false, canStartTrial: false, hasBillingAccount: true });
    await render();
    expect(container.textContent).toContain("free trial ends");
    expect(container.textContent).toContain("$29 per month");
  });

  it("says the plan stays on until the end date after cancelling", async () => {
    plan = "active";
    calls.status.mockResolvedValue({ plan: "active", currentPeriodEnd: "2026-11-15T12:00:00Z", interval: "year", cancelAtPeriodEnd: true, canStartTrial: false, hasBillingAccount: true });
    await render();
    expect(container.textContent).toContain("Canceled. Your plan stays on until");
  });

  it("counts down the days left in the trial", async () => {
    plan = "trialing";
    const trialEnd = new Date(Date.now() + 4.5 * 86_400_000).toISOString();
    calls.status.mockResolvedValue({ plan: "trialing", trialEnd, interval: "month", cancelAtPeriodEnd: false, canStartTrial: false, hasBillingAccount: true });
    await render();
    expect(container.textContent).toContain("free trial ends");
    expect(container.textContent).toContain("5 days left");
  });

  it("only promises a free trial to someone who hasn't had one", async () => {
    plan = "free";
    calls.status.mockResolvedValue({ plan: "free", canStartTrial: false, hasBillingAccount: true, cancelAtPeriodEnd: false });
    await render();
    expect(container.textContent).not.toContain("14 days free");
    expect(container.textContent).not.toContain("After 14 days, your Pro plan begins");
  });

  it("tells someone who can start a trial exactly what happens when it ends", async () => {
    plan = "free";
    calls.status.mockResolvedValue({ plan: "free", canStartTrial: true, hasBillingAccount: false, cancelAtPeriodEnd: false });
    await render();
    expect(container.textContent).toContain("Start a 14-day free trial for the full product");
    expect(container.textContent).toContain("Free for 14 days; your card is charged on day 15 unless you cancel.");
    expect(container.textContent).toContain("Monthly is $29; annual is $290 (two months free)");
  });

  it("acknowledges the confirmed email when the person lands here straight from verification (v221)", async () => {
    plan = "free";
    calls.status.mockResolvedValue({ plan: "free", canStartTrial: true, hasBillingAccount: false, cancelAtPeriodEnd: false });
    await render("/app/billing?verified=1");
    expect(container.textContent).toContain("Your email is confirmed");
    expect(container.textContent).toContain("Next step: start your 14-day free trial");
    expect(container.textContent).toContain("isn't charged until day 15");
    expect(button("Start trial · $29/month")).toBeTruthy();
  });

  it("does not show the confirmation line on a plain Billing visit", async () => {
    plan = "free";
    calls.status.mockResolvedValue({ plan: "free", canStartTrial: true, hasBillingAccount: false, cancelAtPeriodEnd: false });
    await render();
    expect(container.textContent).not.toContain("Your email is confirmed");
  });

  it("does not show the confirmation line to a trialing account even with the flag", async () => {
    plan = "trialing";
    calls.status.mockResolvedValue({ plan: "trialing", trialEnd: "2026-10-30T12:00:00Z", interval: "month", cancelAtPeriodEnd: false, canStartTrial: false, hasBillingAccount: true });
    await render("/app/billing?verified=1");
    expect(container.textContent).not.toContain("Your email is confirmed");
  });

  it("sends upgrades to the checkout page instead of starting a hosted session", async () => {
    plan = "free";
    calls.status.mockResolvedValue({ plan: "free", canStartTrial: true, hasBillingAccount: false, cancelAtPeriodEnd: false });
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/billing"]}>
          <Routes>
            <Route path="/app/billing" element={<Billing />} />
            <Route path="/app/billing/checkout" element={<p>CHECKOUT PAGE</p>} />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
    await act(async () => { button("Start trial · $290/year").click(); });
    await flush();
    expect(container.textContent).toContain("CHECKOUT PAGE");
    expect(calls.checkout).not.toHaveBeenCalled();
    expect(calls.portal).not.toHaveBeenCalled();
  });
});

describe("Billing page, paused workspaces (v219)", () => {
  it("names the state, says editing is off and the data is safe, and offers subscribing (never a second trial)", async () => {
    plan = "paused";
    calls.status.mockResolvedValue({ plan: "paused", canStartTrial: false, hasBillingAccount: true, cancelAtPeriodEnd: false });
    await render();
    expect(container.textContent).toContain("Paused");
    expect(container.textContent).toContain("Your workspace is paused");
    expect(container.textContent).toContain("editing is off");
    expect(container.textContent).toContain("exactly as you left them");
    expect(button("Subscribe · $29/month")).toBeTruthy();
    expect(button("Subscribe · $290/year")).toBeTruthy();
    expect(container.textContent).not.toContain("Start a 14-day free trial");
    expect(button("Manage billing")).toBeTruthy();
  });
});

describe("Billing page, founding members", () => {
  beforeEach(() => { plan = "founding"; calls.status.mockResolvedValue({ plan: "founding", canStartTrial: false, hasBillingAccount: false, cancelAtPeriodEnd: false }); });

  it("says plainly that it is free forever and shows no payment buttons", async () => {
    await render();
    expect(container.textContent).toContain("Founding member");
    expect(container.textContent).toContain("Free forever");
    expect(container.textContent).not.toContain("Upgrade");
    expect(button("Manage billing")).toBeUndefined();
  });

  it("has a quiet add-ons area that only records interest through the feedback path", async () => {
    submit.mockReset(); submit.mockResolvedValue({ ok: true });
    await render();
    expect(container.textContent).toContain("Nothing to buy today");
    await act(async () => { button("Tell us what you'd want").click(); });
    const ta = container.querySelector("#addons-note") as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(ta, "More storage");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { button("Let me know").click(); });
    await flush();
    expect(submit).toHaveBeenCalledWith("Add-ons interest: More storage", "/app/billing");
    expect(container.textContent).toContain("noted");
    expect(calls.checkout).not.toHaveBeenCalled();
    expect(calls.portal).not.toHaveBeenCalled();
  });

  it("other plans do not get the add-ons area", async () => {
    plan = "free";
    calls.status.mockResolvedValue({ plan: "free", canStartTrial: true, hasBillingAccount: false, cancelAtPeriodEnd: false });
    await render();
    expect(container.textContent).not.toContain("Nothing to buy today");
  });
});
