// @vitest-environment jsdom
//
// The sign-up page. Since v218 there is ONE offer (14-day free trial, card
// required), whatever link brought the person here; the old ?plan= values
// only ride along on the analytics events as attribution.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: null, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const calls = { register: vi.fn(), login: vi.fn(), foundingStatus: vi.fn() };
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      register: (...a: unknown[]) => calls.register(...a),
      login: (...a: unknown[]) => calls.login(...a),
      foundingStatus: () => calls.foundingStatus(),
    },
  };
});

const track = vi.fn();
vi.mock("../lib/analytics", () => ({ track: (...a: unknown[]) => track(...a) }));

import Login from "../pages/Login";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  Object.values(calls).forEach((c) => c.mockReset());
  calls.foundingStatus.mockResolvedValue({ cap: 100, claimed: 63, remaining: 37, full: false });
  calls.register.mockResolvedValue({ user: { id: "u1", email: "a@b.co" } });
  track.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}</div>;
}

async function render(url: string) {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
  });
  await flush();
}

const submitButton = () => container.querySelector('button[type="submit"]') as HTMLButtonElement;
const headline = () => container.querySelector("h1")?.textContent;

function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const OFFER_HEADLINE = "Start your 14-day free trial";
const OFFER_SUBHEAD = "14 days free, then $29 a month or $290 a year. A card is needed to start the trial, and you won't be charged until day 15. Cancel anytime.";
const RETIRED_COPY = [
  "Start your first project free",
  "3 projects free",
  "Claim a founding member spot",
  "Free Pro forever for the first 100 accounts.",
  "spots left",
  "Your spot is confirmed once you confirm your email.",
  "Create free account",
  "Claim my founding spot",
];

describe("register page: one offer, whatever the link said", () => {
  for (const url of ["/login?mode=register", "/login?mode=register&plan=pro", "/login?mode=register&plan=founding"]) {
    it(`shows the trial offer at ${url}`, async () => {
      await render(url);
      expect(headline()).toBe(OFFER_HEADLINE);
      expect(container.textContent).toContain(OFFER_SUBHEAD);
      expect(submitButton().textContent).toBe("Create account and start trial");
      for (const old of RETIRED_COPY) expect(container.textContent).not.toContain(old);
      expect(container.querySelector(".form-success")).toBeNull();
      // The founding-spots lookup belonged to the retired variant.
      expect(calls.foundingStatus).not.toHaveBeenCalled();
    });
  }

  it("carries no Beta pill on the wordmark", async () => {
    await render("/login?mode=register");
    expect(container.querySelector(".brand-lockup-beta")).toBeNull();
  });

  it("carries the Level glyph beside the wordmark, in ink for the light card (v218.1)", async () => {
    await render("/login?mode=register");
    // Kk at the v218 gate: the create-account page needs the logo. The
    // lockup gains the Level glyph; its strokes are the favicon's ink
    // (#1C2415), not the sidebar's ivory, so it reads on the white card.
    const lockup = container.querySelector(".brand-lockup")!;
    expect(lockup).not.toBeNull();
    const glyph = lockup.querySelector("svg")!;
    expect(glyph).not.toBeNull();
    expect(glyph.getAttribute("viewBox")).toBe("26 71 148 58");
    expect(glyph.querySelector("rect")?.getAttribute("stroke")).toBe("#1C2415");
    // The lime bubble is the same in both tones.
    expect(glyph.querySelectorAll("rect")[3]?.getAttribute("fill")).toBe("#CFEA46");
    expect(lockup.querySelector(".brand-lockup-name")?.textContent).toBe("tasketra");
  });

  it("keeps the helper text, the founder note and the terms line", async () => {
    await render("/login?mode=register");
    expect(container.textContent).toContain("At least 8 characters. One email, one account.");
    expect(container.textContent).toContain("Built by a PM with 15+ years in the field. Reply to any email from us and I read it.");
    expect(container.textContent).not.toContain("20+ years");
    expect(container.textContent).toContain("Terms of Service");
    const note = container.querySelector(".auth-founder-note")!;
    // v218.1 (Kk's gate call): the sign-off carries a dash -- "— Karissa".
    expect(note.querySelector(".auth-founder-sign")?.textContent).toBe("— Karissa");
    const consent = container.querySelector(".auth-consent")!;
    expect(note.compareDocumentPosition(consent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("words the referral banner for the one-offer model", async () => {
    await render("/login?mode=register&ref=FRIEND1");
    const banner = container.querySelector(".form-success");
    expect(banner?.textContent).toContain("Referred by a friend -- you'll both get a free month once you subscribe.");
    expect(container.textContent).not.toContain("upgrade to Pro");
  });

  it("sign-in mode keeps Sign in and no offer", async () => {
    await render("/login?plan=founding");
    expect(submitButton().textContent).toBe("Sign in");
    expect(container.querySelector(".auth-headline")).toBeNull();
    expect(container.textContent).not.toContain("Built by a PM");
  });
});

describe("password field", () => {
  it("has an accessible show/hide toggle", async () => {
    await render("/login?mode=register");
    const input = container.querySelector("#f-login-75") as HTMLInputElement;
    const toggle = container.querySelector(".password-toggle") as HTMLButtonElement;
    expect(toggle.tagName).toBe("BUTTON");
    expect(toggle.getAttribute("type")).toBe("button");
    expect(toggle.getAttribute("aria-label")).toBe("Show password");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(input.type).toBe("password");
    await act(async () => { toggle.click(); });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(input.type).toBe("text");
    await act(async () => { toggle.click(); });
    expect(input.type).toBe("password");
  });
});

describe("after sign-up", () => {
  async function signUp(url: string) {
    await render(url);
    const [email, password] = container.querySelectorAll("input");
    await act(async () => { (email as HTMLInputElement).focus(); });
    await act(async () => { type(email as HTMLInputElement, "a@b.co"); type(password as HTMLInputElement, "longenough1"); });
    await act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await flush();
  }

  it("every new account continues to Billing to start the trial", async () => {
    await signUp("/login?mode=register");
    expect(container.querySelector('[data-testid="where"]')?.textContent).toBe("/app/billing");
    expect(track.mock.calls.filter((c) => c[0] === "signup_started")).toHaveLength(1);
    expect(track).toHaveBeenCalledWith("signup_completed", { plan: "none" });
  });

  it("a founding link still lands on Billing; the plan value is attribution only", async () => {
    await signUp("/login?mode=register&plan=founding");
    expect(container.querySelector('[data-testid="where"]')?.textContent).toBe("/app/billing");
    expect(track).toHaveBeenCalledWith("signup_started", { plan: "founding" });
    expect(track).toHaveBeenCalledWith("signup_completed", { plan: "founding" });
  });

  it("a pro link lands on Billing as before", async () => {
    await signUp("/login?mode=register&plan=pro");
    expect(container.querySelector('[data-testid="where"]')?.textContent).toBe("/app/billing");
    expect(track).toHaveBeenCalledWith("signup_completed", { plan: "pro" });
  });
});
