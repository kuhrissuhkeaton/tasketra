// @vitest-environment jsdom
//
// v221: the Beta pill came off every auth screen (Login went in v218; the
// gate and VerifyEmail page are covered in verifyEmail.page.test.tsx).
// These two screens were the last ones carrying it.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: null, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

import ForgotPassword from "../pages/ForgotPassword";
import ResetPassword from "../pages/ResetPassword";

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

describe("auth screens carry no Beta pill (v221)", () => {
  it("forgot password", () => {
    mount(<ForgotPassword />, "/forgot-password");
    expect(container.querySelector(".brand-lockup-beta")).toBeNull();
    expect(container.textContent).not.toContain("Beta");
    expect(container.textContent).toContain("Reset your password");
  });

  it("reset password, with and without a token", () => {
    mount(<ResetPassword />, "/reset-password?token=abc");
    expect(container.querySelector(".brand-lockup-beta")).toBeNull();
    expect(container.textContent).not.toContain("Beta");
    expect(container.textContent).toContain("Choose a new password");
    mount(<ResetPassword />, "/reset-password");
    expect(container.querySelector(".brand-lockup-beta")).toBeNull();
    expect(container.textContent).not.toContain("Beta");
  });
});
