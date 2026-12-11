// @vitest-environment jsdom
// v260: the app moved from app.tasketra.com/next/... to the plain address.
// Old /next links (bookmarks, emails, inbox notes) must keep working.
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { LegacyNext, ToNext, isAppAddress } from "../App";
import { NEXT_BASE, HOME_PATH, navHref, activeNav, isMePath, MAIN_NAV } from "../next/nav";
import appSrc from "../App.tsx?raw";
import toml from "../../netlify.toml?raw";

beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

async function landAt(from: string, el: React.ReactElement, path = "/next/*"): Promise<string> {
  let seen = "";
  function Where() { const l = useLocation(); seen = l.pathname + l.search + l.hash; return null; }
  host = document.createElement("div"); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <MemoryRouter initialEntries={[from]}>
        <Routes>
          <Route path={path} element={el} />
          <Route path="/*" element={<Where />} />
        </Routes>
      </MemoryRouter>);
  });
  return seen;
}

describe("the plain address (v260)", () => {
  it("builds links without /next", () => {
    expect(NEXT_BASE).toBe("");
    expect(HOME_PATH).toBe("/");
    expect(navHref(MAIN_NAV[0])).toBe("/");
    expect(navHref(MAIN_NAV[2])).toBe("/projects");
    expect(activeNav("/")?.label).toBe("Home");
    expect(activeNav("/projects/p1/tasks")?.label).toBe("Projects");
    expect(isMePath("/me")).toBe(true);
    expect(isMePath("/meetings")).toBe(false);
  });

  it.each([
    ["/next", "/"],
    ["/next/", "/"],
    ["/next/projects", "/projects"],
    ["/next/projects/p1/tasks/t9", "/projects/p1/tasks/t9"],
    ["/next/reports?project=all", "/reports?project=all"],
    ["/next/help#nx-help-guides", "/help#nx-help-guides"],
    ["/next/billing/checkout?interval=year", "/billing/checkout?interval=year"],
  ])("an old link %s opens %s", async (from, to) => {
    expect(await landAt(from, <LegacyNext />)).toBe(to);
  });

  it("classic /app addresses go straight to the plain address", async () => {
    expect(await landAt("/app", <ToNext to="" />, "/app")).toBe("/");
    expect(await landAt("/app/projects", <ToNext to="/projects" />, "/app/projects")).toBe("/projects");
  });

  it("serves the app at the root, with no route that loops", () => {
    expect(appSrc).toContain('<Route path="/next/*" element={<LegacyNext />} />');
    expect(appSrc).toContain('<Route path="/*" element={<NextApp />} />');
    expect(appSrc).not.toContain("function Root()");
    expect(appSrc).not.toContain('`/next');
  });

  it("forwards full page loads permanently, above the catch-all", () => {
    const next = toml.indexOf('from = "/next/*"');
    const bare = toml.indexOf('from = "/next"\n');
    const all = toml.indexOf('from = "/*"');
    expect(next).toBeGreaterThan(-1);
    expect(bare).toBeGreaterThan(-1);
    expect(next).toBeLessThan(all);
    expect(bare).toBeLessThan(all);
    expect(toml.slice(next, all)).toMatch(/to = "\/:splat"\s+status = 301/);
  });

  it("starts loading the app early only on app pages", () => {
    expect(isAppAddress("/")).toBe(true);
    expect(isAppAddress("/projects")).toBe(true);
    expect(isAppAddress("/login")).toBe(false);
    expect(isAppAddress("/d/abc")).toBe(false);
    expect(isAppAddress("/legal/terms")).toBe(false);
    expect(isAppAddress("/invite")).toBe(false);
    expect(isAppAddress("/legacy-thing")).toBe(true);
  });
});
