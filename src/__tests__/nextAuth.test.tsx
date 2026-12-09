// @vitest-environment jsdom
//
// The sign-in pages in the new design: sign in / create account at /login,
// password reset, email confirmation (link and gate), and the invitation.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const auth = vi.hoisted(() => ({ user: null as any, refresh: vi.fn(), logout: vi.fn(), sessionExpired: false }));
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, loading: false, sessionExpired: auth.sessionExpired, refresh: auth.refresh, logout: auth.logout }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));
const tracked = vi.hoisted(() => [] as { name: string; props: unknown }[]);
vi.mock("../lib/analytics", () => ({ track: (name: string, props: unknown) => { tracked.push({ name, props }); } }));

const mocks = {
  login: vi.fn(), register: vi.fn(), forgotPassword: vi.fn(), resetPassword: vi.fn(), verifyEmail: vi.fn(),
  resendVerification: vi.fn(), changeUnverifiedEmail: vi.fn(), getInviteLanding: vi.fn(), respondToInviteLanding: vi.fn(),
};
vi.mock("../lib/api", async (orig) => {
  const real: any = await orig();
  return { ...real, api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }) };
});

import { ApiError } from "../lib/api";
import SignIn from "../next/pages/SignIn";
import ForgotPassword from "../next/pages/ForgotPassword";
import ResetPassword from "../next/pages/ResetPassword";
import ConfirmEmail, { CheckEmailGate } from "../next/pages/ConfirmEmail";
import Invite from "../next/pages/Invite";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  auth.user = null; auth.sessionExpired = false; auth.refresh.mockReset(); auth.logout.mockReset();
  tracked.length = 0;
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const Where = () => { const l = useLocation(); return <span data-where>{l.pathname}</span>; };
const where = () => container.querySelector("[data-where]")?.textContent ?? "";

async function render(path: string, route: string, el: React.ReactNode) {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={el} />
          <Route path="/next/*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
  });
  await flush();
}

function type(el: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
const $ = <T extends Element = HTMLElement>(s: string) => container.querySelector(s) as T;
const submit = () => act(async () => { $<HTMLFormElement>("form").requestSubmit(); });
const buttonNamed = (t: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === t) as HTMLButtonElement;

describe("Sign in at /login", () => {
  it("signs in and opens the new Home", async () => {
    mocks.login.mockResolvedValue({ user: { id: "u1" } });
    await render("/login", "/login", <SignIn />);
    type($("#nx-email"), "me@example.com");
    type($("#nx-password"), "secret123");
    await submit(); await flush();
    expect(mocks.login).toHaveBeenCalledWith("me@example.com", "secret123");
    expect(where()).toBe("/next");
  });

  it("passes a friend's referral code to signup, says so, and goes on to Billing", async () => {
    mocks.register.mockResolvedValue({ user: { id: "u1" } });
    await render("/login?mode=register&ref=abc123&src=decision-link", "/login", <SignIn />);
    expect(container.textContent).toContain("A friend invited you");
    expect(container.querySelector("h1")!.textContent).toBe("Start your 14-day free trial");
    expect(container.textContent).toContain("the Tasketra team will get back to you");
    expect(container.textContent).not.toContain("Karissa");
    type($("#nx-email"), "new@example.com");
    type($("#nx-password"), "secret123");
    await submit(); await flush();
    expect(mocks.register).toHaveBeenCalledWith("new@example.com", "secret123", "abc123");
    expect(tracked.find((t) => t.name === "signup_completed")?.props).toEqual({ plan: "none", source: "decision-link" });
    expect(where()).toBe("/next/billing");
  });

  it("offers the corrected email when the server spots a typo", async () => {
    const err = new ApiError("Did you mean gmail.com?", 400);
    (err as any).suggestion = "me@gmail.com";
    mocks.login.mockRejectedValue(err);
    await render("/login", "/login", <SignIn />);
    type($("#nx-email"), "me@gmial.com");
    type($("#nx-password"), "secret123");
    await submit(); await flush();
    expect($("[role=alert]").textContent).toContain("Did you mean");
    await act(async () => { buttonNamed("Use me@gmail.com").click(); });
    expect($<HTMLInputElement>("#nx-email").value).toBe("me@gmail.com");
  });

  it("explains a signed-out session in plain words", async () => {
    await render("/login?expired=1", "/login", <SignIn />);
    expect($("[role=status]").textContent).toContain("You were signed out");
  });

  it("shows and hides the password with a labeled button", async () => {
    await render("/login", "/login", <SignIn />);
    const pw = $<HTMLInputElement>("#nx-password");
    const toggle = $<HTMLButtonElement>(".nx-pw-toggle");
    expect(toggle.textContent).toBe("Show password");
    expect(pw.type).toBe("password");
    await act(async () => { toggle.click(); });
    expect(pw.type).toBe("text");
    expect(toggle.textContent).toBe("Hide password");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Forgot password", () => {
  it("sends a link and never says whether the account exists", async () => {
    mocks.forgotPassword.mockResolvedValue({ ok: true });
    await render("/forgot-password", "/forgot-password", <ForgotPassword />);
    type($("#nx-forgot-email"), " me@example.com ");
    await submit(); await flush();
    expect(mocks.forgotPassword).toHaveBeenCalledWith("me@example.com");
    expect($("[role=status]").textContent).toContain("If an account exists for that email");
  });
});

describe("Reset password", () => {
  it("asks for the password twice and kindly stops a mismatch", async () => {
    await render("/reset-password?token=t1", "/reset-password", <ResetPassword />);
    type($("#nx-new-pw"), "secret123");
    type($("#nx-new-pw-2"), "secret124");
    await submit(); await flush();
    expect(mocks.resetPassword).not.toHaveBeenCalled();
    expect($("[role=alert]").textContent).toContain("don't match");
  });

  it("saves the new password and opens Tasketra", async () => {
    mocks.resetPassword.mockResolvedValue({ user: { id: "u1" } });
    await render("/reset-password?token=t1", "/reset-password", <ResetPassword />);
    type($("#nx-new-pw"), "secret123");
    type($("#nx-new-pw-2"), "secret123");
    await submit(); await flush();
    expect(mocks.resetPassword).toHaveBeenCalledWith("t1", "secret123");
    expect(where()).toBe("/next");
  });

  it("offers a new link when the address is incomplete", async () => {
    await render("/reset-password", "/reset-password", <ResetPassword />);
    expect(container.querySelector("h1")!.textContent).toBe("This link isn't complete");
    expect($("a.nx-btn").getAttribute("href")).toBe("/forgot-password");
  });
});

describe("Email confirmation", () => {
  it("confirms the link and names founding members", async () => {
    mocks.verifyEmail.mockResolvedValue({ ok: true, email: "me@example.com", founding: true });
    await render("/verify-email?token=t1", "/verify-email", <ConfirmEmail />);
    expect(mocks.verifyEmail).toHaveBeenCalledWith("t1");
    expect(container.querySelector("h1")!.textContent).toBe("Your email is confirmed");
    expect(container.textContent).toContain("founding member");
    expect($("a.nx-btn").textContent).toBe("Sign in");
  });

  it("the gate resends the link and lets people fix a typo", async () => {
    auth.user = { id: "u1", email: "me@gmial.com", emailVerified: false };
    mocks.resendVerification.mockResolvedValue({ ok: true, email: "me@gmial.com" });
    mocks.changeUnverifiedEmail.mockResolvedValue({ ok: true, email: "me@gmail.com", verificationEmailSent: true });
    await render("/next", "/next", <CheckEmailGate />);
    expect(container.textContent).toContain("me@gmial.com");
    await act(async () => { buttonNamed("Send it again").click(); });
    await flush();
    expect($("[role=status]").textContent).toBe("We sent a new link to me@gmial.com.");
    await act(async () => { buttonNamed("Change my email").click(); });
    type($("#nx-fix-email"), "me@gmail.com");
    await submit(); await flush();
    expect(mocks.changeUnverifiedEmail).toHaveBeenCalledWith("me@gmail.com");
    expect($("[role=status]").textContent).toBe("We sent a link to me@gmail.com.");
  });
});

describe("Invitation", () => {
  const ok = { state: "ok", workspaceName: "Case team", inviterName: "Samira", invitedEmail: "me@example.com", expiresAt: "2026-12-15T00:00:00Z" };

  it("names who invited you, and offers sign in or create account when signed out", async () => {
    mocks.getInviteLanding.mockResolvedValue(ok);
    await render("/invite/tok1", "/invite/:token", <Invite />);
    expect(container.querySelector("h1")!.textContent).toBe("Samira invited you to Case team");
    const links = [...container.querySelectorAll("a.nx-btn")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/login?src=workspace-invite", "/login?mode=register&src=workspace-invite"]);
  });

  it("accepts for a signed-in person", async () => {
    auth.user = { id: "u1", email: "me@example.com", emailVerified: true };
    mocks.getInviteLanding.mockResolvedValue(ok);
    mocks.respondToInviteLanding.mockResolvedValue({ ok: true });
    await render("/invite/tok1", "/invite/:token", <Invite />);
    await act(async () => { buttonNamed("Accept invitation").click(); });
    await flush();
    expect(mocks.respondToInviteLanding).toHaveBeenCalledWith("accept");
    expect(container.querySelector("h1")!.textContent).toBe("You're in");
  });

  it("explains an expired invitation", async () => {
    mocks.getInviteLanding.mockResolvedValue({ state: "expired" });
    await render("/invite/tok1", "/invite/:token", <Invite />);
    expect(container.querySelector("h1")!.textContent).toBe("This invitation has expired");
  });
});
