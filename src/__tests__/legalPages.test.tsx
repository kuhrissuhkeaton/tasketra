// @vitest-environment jsdom
//
// v223: the legal pages describe the ONE current offer. The retired "Pro"
// tier name is gone from Terms and Privacy, Terms §7 states the single
// subscription ($29/month or $290/year, 14-day trial, card required), and
// the founding sentence states the rule the code actually applies:
// founding status is awarded at EMAIL VERIFICATION (markEmailVerified in
// netlify/lib/emailVerification.ts, called by auth-verify-email), to the
// first 100 accounts -- not at registration.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

import Terms from "../pages/legal/Terms";
import Privacy from "../pages/legal/Privacy";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

function mount(ui: React.ReactElement, url = "/") {
  act(() => { root.render(<MemoryRouter key={url} initialEntries={[url]}>{ui}</MemoryRouter>); });
}

describe("legal pages carry the single-offer language (v223)", () => {
  it("terms: no Pro tier, no Free plan offer, subscription terms stated", () => {
    mount(<Terms />, "/legal/terms");
    const text = container.textContent ?? "";
    expect(text).not.toContain("Pro plan");
    expect(text).not.toContain("Pro trial");
    expect(text).not.toContain("Pro access");
    expect(text).not.toContain("Pro feature");
    expect(text).not.toContain("Free plan");
    expect(text).toContain("Tasketra is a subscription service.");
    expect(text).toContain("$29/month");
    expect(text).toContain("$290/year");
    expect(text).toContain("14-day free trial");
    expect(text).toContain("A payment method is required to start the trial.");
    expect(text).toContain("unlimited projects and 25GB of storage");
    expect(text).toContain("you keep full access until then");
    // v239: no legacy free tier; invited people still work in shared projects.
    expect(text).not.toContain("keep the free tier");
    expect(text).not.toContain("up to 3");
    expect(text).toContain("There is no free plan.");
    expect(text).toContain("you can still work in projects other people invite you to");
  });

  it("terms: founding is awarded at email verification, first 100, free permanently", () => {
    mount(<Terms />, "/legal/terms");
    const text = container.textContent ?? "";
    expect(text).toContain("The first 100 accounts to verify their email address become founding members");
    expect(text).toContain("full access free, permanently");
    expect(text).not.toContain("accounts to register get");
  });

  it("privacy: no Pro tier in the subprocessor list", () => {
    mount(<Privacy />, "/legal/privacy");
    const text = container.textContent ?? "";
    expect(text).not.toContain("Pro plan");
    expect(text).toContain("processes payments and manages subscriptions for Tasketra.");
  });
});
