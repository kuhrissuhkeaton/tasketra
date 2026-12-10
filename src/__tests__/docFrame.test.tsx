// @vitest-environment jsdom
//
// v253: the printable and shared documents (risk, RACI, stakeholder and
// snapshot prints; the public share, decision and roadmap links) open in
// the new design's frame, so they match the app in light, dark and print.
import { describe, it, expect, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { DocFrame } from "../next/DocFrame";

// @ts-ignore node builtin: the app tsconfig has no node types, vitest runs in node
const read = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

describe("document frame (v253)", () => {
  it("wraps a document in the new design's frame", () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(<DocFrame><main className="public-roadmap"><h1>Risk register</h1></main></DocFrame>));
    const frame = host.querySelector(".nx.nx-doc");
    expect(frame).not.toBeNull();
    expect(frame!.getAttribute("data-scheme")).toMatch(/light|dark/);
    expect(frame!.querySelector(".public-roadmap h1")!.textContent).toBe("Risk register");
  });

  it("every printable and shared page loads through it", async () => {
    const app = await read("src/App.tsx");
    for (const page of ["DecisionPublic", "RoadmapPublic", "SharePublic", "RaciPrint", "StakeholderPrint", "RiskPrint", "SnapshotPrint"]) {
      expect(app, page).toContain(`const ${page} = docPage(() => import("./pages/${page}"));`);
    }
    // v254: the legal pages ride along, with their dark top bar kept dark.
    for (const page of ["LegalHub", "Terms", "Privacy", "AcceptableUse", "Cookies"]) {
      expect(app, page).toContain(`const ${page} = docPage(() => import("./pages/legal/${page}"));`);
    }
  });

  it("the document styles read the new design's colours and keep print plain", async () => {
    const css = await read("src/next/next.css");
    const frame = css.match(/\.nx-doc \{[^}]*\}/)?.[0] ?? "";
    expect(frame).toContain("--slate: var(--nx-muted)");
    expect(frame).toContain("--lime: var(--nx-lime)");
    expect(css).toMatch(/\.nx-doc \.btn-primary, \.nx-doc \.btn-primary:hover \{ background: var\(--nx-ink\); color: var\(--nx-on-ink\); \}/);
    expect(css).toMatch(/@media print \{\s*\.nx-doc \{ background: var\(--nx-card\);/);
  });
});
