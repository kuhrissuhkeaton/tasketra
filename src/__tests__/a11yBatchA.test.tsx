// @vitest-environment jsdom
//
// Batch A (accessibility only): page titles, landmarks and headings on the
// sign-in and public pages, and keyboard access to scrolling regions.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act, useRef } from "react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: null, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

import { useDocumentTitle } from "../lib/documentTitle";
import { useIsScrollable } from "../lib/scrollRegion";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  document.title = "Tasketra -- Project Management for Project Managers";
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

function mount(ui: React.ReactElement, url = "/") {
  act(() => { root.render(<MemoryRouter key={url} initialEntries={[url]}>{ui}</MemoryRouter>); });
}

describe("page titles", () => {
  function Page({ title }: { title: string | null }) { useDocumentTitle(title); return <p>hi</p>; }

  it("names the page, and puts the default back when it goes away", () => {
    mount(<Page title="Billing" />);
    expect(document.title).toBe("Billing | Tasketra");
    act(() => root.render(<p>elsewhere</p>));
    expect(document.title).toBe("Tasketra -- Project Management for Project Managers");
  });

  it("follows a title that changes, and leaves the default alone when there is none yet", () => {
    mount(<Page title={null} />);
    expect(document.title).toBe("Tasketra -- Project Management for Project Managers");
    mount(<Page title="Tasks | Alpha" />);
    expect(document.title).toBe("Tasks | Alpha | Tasketra");
  });

});

describe("scrolling regions are reachable from the keyboard only while they scroll", () => {
  function Box({ wide }: { wide: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    const scrolls = useIsScrollable(ref);
    return <div ref={ref} data-testid="box" data-wide={String(wide)} {...(scrolls ? { tabIndex: 0 } : {})}><span /></div>;
  }

  function sizeIt(wide: boolean) {
    const proto = HTMLElement.prototype;
    Object.defineProperty(proto, "scrollWidth", { configurable: true, get: () => (wide ? 900 : 300) });
    Object.defineProperty(proto, "clientWidth", { configurable: true, get: () => 300 });
    Object.defineProperty(proto, "scrollHeight", { configurable: true, get: () => 100 });
    Object.defineProperty(proto, "clientHeight", { configurable: true, get: () => 100 });
  }
  afterEach(() => {
    for (const k of ["scrollWidth", "clientWidth", "scrollHeight", "clientHeight"]) delete (HTMLElement.prototype as any)[k];
  });

  it("adds a tab stop when the content is wider than the box", () => {
    sizeIt(true);
    mount(<Box wide />);
    expect(container.querySelector("[data-testid=box]")?.getAttribute("tabindex")).toBe("0");
  });

  it("adds none when everything fits", () => {
    sizeIt(false);
    mount(<Box wide={false} />);
    expect(container.querySelector("[data-testid=box]")?.hasAttribute("tabindex")).toBe(false);
  });

});
