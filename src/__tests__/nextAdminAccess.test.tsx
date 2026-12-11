// @vitest-environment jsdom
//
// v255: who sees the admin pages in the new look. The server is the real
// lock (every admin function checks ADMIN_EMAIL, strictly); these tests
// cover the page side: non-admins see a calm note and no admin data is
// asked for, the Settings card shows only for the admin, and the old
// /admin addresses forward to the new pages.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { User } from "../lib/api";

const auth = vi.hoisted(() => ({ user: null as User | null }));
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, loading: false, sessionExpired: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const calls = vi.hoisted(() => ({ hub: vi.fn() }));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, adminGetFounderHub: () => calls.hub() } };
});

import { AdminOnly, FounderHub } from "../next/pages/Admin";
import { AdminCard } from "../next/pages/Settings";
import { LegacyNext } from "../App";
import appSrc from "../App.tsx?raw";
import nextAppSrc from "../next/NextApp.tsx?raw";

let host: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  calls.hub.mockReset().mockReturnValue(new Promise(() => {}));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const ADMIN = { id: "u-a", email: "admin@example.com", isAdmin: true, emailVerified: true } as User;
const MEMBER = { id: "u-m", email: "member@example.com", isAdmin: false, emailVerified: true } as User;

async function show(node: React.ReactNode, path = "/") {
  await act(async () => { root.render(<MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>); });
}

const Where = () => <span data-where>{useLocation().pathname}</span>;

describe("admin pages: who sees them", () => {
  it("a signed-in non-admin sees a calm note and no admin data is requested", async () => {
    auth.user = MEMBER;
    await show(<AdminOnly><FounderHub /></AdminOnly>);
    expect(host.textContent).toContain("This page is for the Tasketra admin");
    expect(host.textContent).not.toMatch(/forbidden|403|error/i);
    expect(calls.hub).not.toHaveBeenCalled();
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/");
  });

  it("the admin gets the page", async () => {
    auth.user = ADMIN;
    await show(<AdminOnly><FounderHub /></AdminOnly>);
    expect(host.querySelector("h1")?.textContent).toBe("Founder console");
    expect(calls.hub).toHaveBeenCalledTimes(1);
  });

  it("the Settings admin card shows only for the admin, with labelled links", async () => {
    auth.user = MEMBER;
    await show(<AdminCard />);
    expect(host.innerHTML).toBe("");

    auth.user = ADMIN;
    await act(async () => root.unmount());
    root = createRoot(host);
    await show(<AdminCard />);
    const links = Array.from(host.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links).toContainEqual(["Open founder console", "/admin/founder-hub"]);
    expect(links).toContainEqual(["Open accounts", "/admin/founding-members"]);
    expect(links).toContainEqual(["Open waitlist", "/admin/waitlist"]);
    expect(links).toContainEqual(["Open email", "/admin/email-founding-members"]);
    expect(links).toContainEqual(["Open feedback", "/admin/feedback"]);
    expect(host.querySelector("section")?.getAttribute("aria-labelledby")).toBe("nx-set-admin");
  });

  it.each([
    ["/next/admin/founder-hub", "/admin/founder-hub"],
    ["/next/admin/support/u-1", "/admin/support/u-1"],
    ["/next/admin/support/project/p-1", "/admin/support/project/p-1"],
    ["/next/admin/founding-members", "/admin/founding-members"],
    ["/next/admin/feedback", "/admin/feedback"],
    ["/next/admin/waitlist", "/admin/waitlist"],
    ["/next/admin/email-founding-members", "/admin/email-founding-members"],
  ])("v260: the old address %s opens %s", async (from, to) => {
    auth.user = ADMIN;
    await show(
      <Routes>
        <Route path="/next/*" element={<LegacyNext />} />
        <Route path="/*" element={<Where />} />
      </Routes>, from);
    expect(host.querySelector("[data-where]")?.textContent).toBe(to);
  });

  it("the app serves admin pages at their plain address, behind AdminOnly", () => {
    // v260: no forwarder is needed, and one would loop now that the app is at the root.
    expect(appSrc).not.toContain("ToNextAdmin");
    expect(appSrc).toContain('<Route path="/next/*" element={<LegacyNext />} />');
    expect(appSrc).toContain('<Route path="/*" element={<NextApp />} />');
    expect(appSrc).not.toMatch(/pages\/Admin(FounderHub|ProjectView|Waitlist|Feedback|FoundingMembers)/);
    expect(appSrc).not.toContain("AdminProtected");
    for (const r of ["admin/founder-hub", "admin/support/:userId", "admin/support/project/:projectId", "admin/founding-members", "admin/feedback", "admin/waitlist", "admin/email-founding-members"]) {
      expect(nextAppSrc).toMatch(new RegExp(`path="${r.replace(/[/:]/g, (c) => "\\" + c)}" element=\\{<AdminOnly>`));
    }
  });
});
