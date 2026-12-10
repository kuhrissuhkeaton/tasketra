// @vitest-environment jsdom
//
// The new app (src/next): Billing. It reads /api/billing-status and opens
// the Stripe portal exactly as the classic page did; paying happens on the
// checkout page in the new design (v252), and /app/billing forwards here.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const refresh = vi.fn();
let currentUser: any;
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { billingStatus: vi.fn(), createPortalSession: vi.fn(), submitFeedback: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Billing, { checkoutHref } from "../next/pages/Billing";
import { billingSummary, trialDaysLeft } from "../next/billing";

const status = (o: any = {}) => ({ plan: "active", status: "active", interval: "month", currentPeriodEnd: "2027-01-09T15:00:00Z", cancelAtPeriodEnd: false, trialEnd: null, graceEndsAt: null, canStartTrial: false, hasBillingAccount: true, ...o });
const NOW = new Date("2026-12-09T15:00:00Z").getTime();

let container: HTMLDivElement;
let root: Root;
let went: string[];
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  refresh.mockReset();
  went = [];
  currentUser = { id: "u1", email: "jordan@example.com", plan: "active" };
  mocks.billingStatus.mockResolvedValue(status());
  mocks.createPortalSession.mockResolvedValue({ url: "https://billing.stripe.com/session/x" });
  mocks.submitFeedback.mockResolvedValue({ ok: true });
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function render(at = "/next/billing") {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[at]}><Routes><Route path="/next/billing" element={<Billing go={(u) => went.push(u)} />} /></Routes></MemoryRouter>);
  });
  await flush();
}
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }

describe("billing words", () => {
  it("counts trial days and says what happens next", () => {
    expect(trialDaysLeft("2026-12-12T15:00:00Z", NOW)).toBe(3);
    expect(trialDaysLeft("2026-12-01T15:00:00Z", NOW)).toBeNull();
    const s = billingSummary("trialing", status({ plan: "trialing", trialEnd: "2026-12-12T15:00:00Z" }), NOW);
    expect(s.lines[0]).toMatch(/^Your free trial ends on Dec 12, 2026, 3 days from now\.$/);
    expect(s.lines[1]).toBe("After that your card is charged $29 per month until you cancel.");
    expect(s.canManage).toBe(true);
    expect(billingSummary("trialing", status({ plan: "trialing", trialEnd: "2026-12-12T15:00:00Z", cancelAtPeriodEnd: true }), NOW).lines[1]).toBe("You have canceled, so you won't be charged.");
  });

  it("explains each plan, with the warning first and in words", () => {
    expect(billingSummary("active", status({ interval: "year" })).lines[0]).toBe("Your plan renews on Jan 9, 2027, at $290 per year.");
    expect(billingSummary("active", status({ cancelAtPeriodEnd: true })).lines[0]).toContain("Your plan stays on until Jan 9, 2027.");
    expect(billingSummary("past_due", status({ graceEndsAt: "2026-12-20T15:00:00Z" })).warning).toContain("until about Dec 20, 2026");
    const paused = billingSummary("paused", status({ plan: "paused" }));
    expect(paused.warning).toContain("you can view and download everything");
    expect(paused.start).toBe("subscribe");
    expect(billingSummary("free", status({ plan: "free", canStartTrial: true, hasBillingAccount: false })).start).toBe("trial");
    expect(billingSummary("free", null).start).toBe("trial");
    const founding = billingSummary("founding", null);
    expect(founding.canManage).toBe(false);
    expect(founding.start).toBeNull();
  });
});

describe("Billing page", () => {
  it("shows a subscriber their renewal and opens Stripe from Manage billing", async () => {
    await render();
    expect(container.querySelector("h1")?.textContent).toBe("Billing");
    expect(text()).toContain("Subscribed");
    expect(text()).toContain("Your plan renews on Jan 9, 2027, at $29 per month.");
    expect(text()).toContain("Opens Stripe, our payment provider");
    await click(button("Manage billing"));
    expect(mocks.createPortalSession).toHaveBeenCalledTimes(1);
    expect(went).toEqual(["https://billing.stripe.com/session/x"]);
  });

  it("says kindly when Stripe cannot be opened", async () => {
    mocks.createPortalSession.mockRejectedValue(new Error("Something went wrong"));
    await render();
    await click(button("Manage billing"));
    expect(text()).toContain("We could not open your billing page just now. Nothing was changed.");
    expect(went).toEqual([]);
  });

  it("offers the trial to someone with no plan, through the checkout page", async () => {
    currentUser = { ...currentUser, plan: "free" };
    mocks.billingStatus.mockResolvedValue(status({ plan: "free", canStartTrial: true, hasBillingAccount: false }));
    await render("/next/billing?verified=1");
    expect(text()).toContain("Your email is confirmed. Next, start your 14-day free trial below.");
    const links = [...container.querySelectorAll(".nx-bill-start a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links).toEqual([["Start free trial, $29 a month", checkoutHref("month")], ["Start free trial, $290 a year", checkoutHref("year")]]);
    expect(checkoutHref("year")).toBe("/next/billing/checkout?interval=year");
    expect(button("Manage billing")).toBeUndefined();
  });

  it("puts a payment problem first and offers to update the card", async () => {
    currentUser = { ...currentUser, plan: "past_due" };
    mocks.billingStatus.mockResolvedValue(status({ plan: "past_due", graceEndsAt: "2026-12-20T15:00:00Z" }));
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Your last payment didn't go through.");
    expect(button("Update your card")).toBeTruthy();
  });

  it("founding members see free for good and can note interest in add-ons", async () => {
    currentUser = { ...currentUser, plan: "founding" };
    mocks.billingStatus.mockResolvedValue(status({ plan: "founding" }));
    await render();
    expect(text()).toContain("Free for good");
    expect(button("Manage billing")).toBeUndefined();
    await click(button("Tell us what you'd want"));
    await click(button("Let me know"));
    expect(mocks.submitFeedback).toHaveBeenCalledWith("Add-ons interest: (no details given)", "/next/billing");
    expect(text()).toContain("We have noted that you would like to hear about add-ons.");
  });

  it("coming back from paying: waits for the plan to update, checking every 2 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    currentUser = { ...currentUser, plan: "free" };
    mocks.billingStatus.mockResolvedValue(status({ plan: "free" }));
    await render("/next/billing?billing=success");
    expect(text()).toContain("Finishing up. Your plan will update in a few seconds");
    await act(async () => { vi.advanceTimersByTime(4000); });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("says nothing was charged when someone leaves checkout", async () => {
    await render("/next/billing?billing=canceled");
    expect(text()).toContain("You left checkout. Nothing was charged and nothing changed.");
  });

  it("offers to try again when the plan details cannot load", async () => {
    mocks.billingStatus.mockRejectedValueOnce(new Error("down"));
    await render();
    expect(text()).toContain("We could not load your plan details. Your plan itself is fine.");
    await click(button("Try again"));
    expect(text()).not.toContain("could not load");
  });
});

describe("the paused notice", () => {
  it("is not repeated on the Billing page, which already explains it", async () => {
    const { Shell } = await import("../next/Shell");
    currentUser = { ...currentUser, plan: "paused" };
    mocks.billingStatus.mockResolvedValue(status({ plan: "paused" }));
    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/next/billing"]}><Routes><Route path="/next/billing" element={<Shell><Billing go={() => {}} /></Shell>} /></Routes></MemoryRouter>);
    });
    await flush();
    expect(text()).not.toContain("Subscribe now");
    expect(text()).toContain("Your account is paused. Your subscription ended");
  });
});

describe("the old /app/billing address", () => {
  it("forwards to the new page and keeps Stripe's note", async () => {
    // The App route itself, read from source so the test does not load the whole app.
    // @ts-ignore node builtin: the app tsconfig has no node types, vitest runs in node
    const { readFileSync } = await import("node:fs");
    const app: string = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('<Route path="/app/billing" element={<ToNextBilling />} />');
    expect(app).toContain("<Navigate to={`/next/billing${path}${search}`} replace />");
    // v252: the old checkout address forwards to the new checkout, keeping ?interval=…
    expect(app).toContain('<Route path="/app/billing/checkout" element={<ToNextBilling path="/checkout" />} />');
    expect(app).not.toContain('import("./pages/Checkout")');
    // The servers that Stripe calls are unchanged: they still return to /app/billing.
    expect(readFileSync("netlify/functions/create-checkout-session.mts", "utf8")).toContain("/app/billing?billing=success");
    expect(readFileSync("netlify/functions/create-portal-session.mts", "utf8")).toContain("/app/billing`");
    let seen = "";
    function Where() { const l = useLocation(); seen = l.pathname + l.search; return null; }
    const { Navigate } = await import("react-router-dom");
    function ToNext() { const { search } = useLocation(); return <Navigate to={`/next/billing${search}`} replace />; }
    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/app/billing?billing=success"]}><Routes><Route path="/app/billing" element={<ToNext />} /><Route path="/next/billing" element={<Where />} /></Routes></MemoryRouter>);
    });
    expect(seen).toBe("/next/billing?billing=success");
  });
});
