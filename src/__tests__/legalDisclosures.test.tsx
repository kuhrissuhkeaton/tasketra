// @vitest-environment jsdom
//
// Disclosure audit (Dec 14, 2026): the policies must describe what actually
// runs. The marketing site loads Google Analytics 4 (site/ga4.js in the
// marketing repo), and the MCP server (netlify/functions/mcp.mts) lets a
// user's own AI assistant read -- or, with a write token, change -- their
// projects. Privacy, Cookies and Terms say so; the Connect your AI screen
// says where the data goes.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

import Terms from "../pages/legal/Terms";
import Privacy from "../pages/legal/Privacy";
import Cookies from "../pages/legal/Cookies";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

function textOf(ui: React.ReactElement): string {
  act(() => { root.render(<MemoryRouter>{ui}</MemoryRouter>); });
  return (container.textContent ?? "").replace(/\s+/g, " ");
}

describe("analytics disclosure matches what runs", () => {
  it("privacy names Google Analytics on the marketing site and lists Google as a provider", () => {
    const text = textOf(<Privacy />);
    expect(text).toContain("Google Analytics (marketing website only)");
    expect(text).toContain("It does not run inside the Tasketra application.");
    expect(text).toContain("add-on. See our Cookie Policy for detail.");
    expect(text).not.toMatch(/See our[A-Z]/);
    expect(text).toContain("Google -- Google Analytics 4 on our marketing website");
    expect(text).not.toContain("We do not use any advertising or cross-site tracking scripts on tasketra.com");
  });

  it("cookies no longer claims a single cookie site-wide and lists the GA cookies", () => {
    const text = textOf(<Cookies />);
    expect(text).not.toContain("Tasketra uses exactly one cookie, plus");
    expect(text).toContain("The Tasketra application uses exactly one cookie");
    expect(text).toContain("_ga --");
    expect(text).toContain("_ga_<ID> --");
    expect(text).not.toContain("we'll update this policy and add a cookie-consent banner where required by law before doing so");
    const optOut = container.querySelector('a[href="https://tools.google.com/dlpage/gaoptout"]');
    expect(optOut?.textContent).toContain("opt-out");
  });
});

describe("connections you choose are disclosed", () => {
  it("privacy describes AI assistants via MCP and webhooks", () => {
    const text = textOf(<Privacy />);
    expect(text).toContain("4. Public sharing and connections you choose");
    expect(text).toContain("AI assistants you connect (beta)");
    expect(text).toContain("handled under its own terms and privacy policy, not ours");
    expect(text).toContain("Webhooks you turn on");
    expect(text).toContain("we do not use your project content to train any AI/ML models");
  });

  it("terms covers AI connections and token responsibility", () => {
    const text = textOf(<Terms />);
    expect(text).toContain("5. Outbound webhooks and AI connections");
    expect(text).toContain("Model Context Protocol (MCP) server");
    expect(text).toContain("actions it takes with your token are treated as actions on your account");
  });

  it("all three pages carry the new date", () => {
    for (const page of [<Privacy />, <Terms />, <Cookies />]) {
      expect(textOf(page)).toContain("December 14, 2026");
    }
  });
});
