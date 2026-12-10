// @vitest-environment jsdom
//
// Guides and Recently added in Help replace the classic Resources and
// What's new pages; their old addresses forward to the right place.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", plan: "active", emailVerified: true }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));
vi.mock("../lib/api", () => ({ api: new Proxy({}, { get: () => async () => ({}) }) }));

import { ToNext, ToNextGuides } from "../App";
import Guide from "../next/pages/Guide";
import { GUIDES, RECENTLY_ADDED, guideBySlug, guideForClassicArticle } from "../next/guides";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const Where = () => {
  const l = useLocation();
  return <span data-where>{l.pathname + l.hash}</span>;
};
async function renderAt(path: string, routes: React.ReactNode) {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[path]}><Routes>{routes}<Route path="/next/*" element={<Where />} /></Routes></MemoryRouter>);
  });
}
const where = () => container.querySelector("[data-where]")?.textContent;

describe("guides", () => {
  it("cover the parts of a project the new design has, each with a way there", () => {
    expect(GUIDES.map((g) => g.slug)).toEqual(["stakeholders", "risks", "issues", "decisions", "meetings", "budget", "files", "lessons"]);
    for (const g of GUIDES) {
      expect(g.body.length).toBeGreaterThanOrEqual(2);
      expect(g.to.startsWith("/next")).toBe(true);
      // Written for the new screens: no classic words left behind.
      expect(g.body.join(" ")).not.toMatch(/\bregister\b|1 to 5|Learn\b|tab\b.*Closure/);
    }
  });

  it("every classic article either has a guide or opens the list", () => {
    expect(guideForClassicArticle("documents")).toBe("files");
    expect(guideForClassicArticle("risks")).toBe("risks");
    expect(guideForClassicArticle("okrs")).toBeNull();
    // The classic Resources articles, by slug (the classic page is gone; its links may live on in old emails).
    const classic = ["risks", "issues", "assumptions", "dependencies", "quality", "compliance", "budget", "vendors", "documents", "stakeholders", "decisions", "meetings", "comms", "change-requests", "okrs", "lessons"];
    for (const a of classic) {
      const slug = guideForClassicArticle(a);
      if (slug) expect(guideBySlug(slug)).not.toBeNull();
    }
  });

  it("keep Recently added short and plain", () => {
    expect(RECENTLY_ADDED.length).toBeGreaterThan(0);
    expect(RECENTLY_ADDED.length).toBeLessThanOrEqual(6);
    for (const r of RECENTLY_ADDED) expect(r.title + r.text).not.toMatch(/\bv\d{3}/);
  });
});

describe("a guide page", () => {
  it("reads the guide, says where to find it, and lists the others", async () => {
    await renderAt("/next/help/guides/risks", <Route path="/next/help/guides/:slug" element={<Guide />} />);
    expect(container.querySelector("h1")!.textContent).toBe("How risks work");
    expect(container.textContent).toContain("Where to find it");
    expect(container.querySelector('a[href="/next/risks"]')!.textContent).toBe("Open risks and decisions");
    const more = [...container.querySelectorAll(".nx-guide-list a")].map((a) => a.textContent);
    expect(more).toHaveLength(GUIDES.length - 1);
    expect(more).not.toContain("How risks work");
  });

  it("says kindly when a guide doesn't exist", async () => {
    await renderAt("/next/help/guides/okrs", <Route path="/next/help/guides/:slug" element={<Guide />} />);
    expect(container.querySelector("h1")!.textContent).toBe("We couldn't find that guide");
    expect(container.querySelector('a[href="/next/help#nx-help-guides"]')!.textContent).toBe("See all guides");
  });
});

describe("classic Resources and What's new addresses", () => {
  it("open the matching guide, or the guides in Help", async () => {
    await renderAt("/app/resources?article=documents", <Route path="/app/resources" element={<ToNextGuides />} />);
    expect(where()).toBe("/next/help/guides/files");
    act(() => root.unmount()); root = createRoot(container);
    await renderAt("/app/resources?article=okrs", <Route path="/app/resources" element={<ToNextGuides />} />);
    expect(where()).toBe("/next/help#nx-help-guides");
    act(() => root.unmount()); root = createRoot(container);
    await renderAt("/app/resources", <Route path="/app/resources" element={<ToNextGuides />} />);
    expect(where()).toBe("/next/help#nx-help-guides");
  });

  it("What's new opens Recently added in Help", async () => {
    const app = (await import("node:fs" as string)).readFileSync("src/App.tsx", "utf8") as string;
    expect(app).toContain('<Route path="/app/whats-new" element={<ToNext to="/help#nx-help-new" />} />');
    expect(app).toContain('<Route path="/app/resources" element={<ToNextGuides />} />');
    await renderAt("/app/whats-new", <Route path="/app/whats-new" element={<ToNext to="/help#nx-help-new" />} />);
    expect(where()).toBe("/next/help#nx-help-new");
  });
});
