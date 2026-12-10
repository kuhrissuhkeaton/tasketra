// @vitest-environment jsdom
//
// Look Book batch: register rows keep their columns in the same place.
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { RegisterRow, RegisterSummary, RegisterEmpty } from "../components/ui";
// @ts-ignore node types are not in the app tsconfig
const readText = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
let cleanup: (() => void) | null = null;
afterEach(() => { cleanup?.(); cleanup = null; });
function mount(node: React.ReactNode) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(node));
  cleanup = () => { act(() => root.unmount()); el.remove(); };
  return el;
}

describe("RegisterRow", () => {
  it("always renders the pill, flag, date, control and actions columns, even when empty", () => {
    const el = mount(<ul><RegisterRow title="Permit missing stamp" /></ul>);
    const slots = [...el.querySelectorAll("[data-slot]")].map((n) => n.getAttribute("data-slot"));
    expect(slots).toEqual(["pill", "flag", "date", "control", "actions"]);
  });

  it("keeps a late flag in its own column and marks it bad", () => {
    const el = mount(
      <ul><RegisterRow title="Permit" pill={<span>High</span>} flag={{ text: "3 days late", bad: true }} date="Oct 9" dateLabel="Due" /></ul>,
    );
    expect(el.querySelector('[data-slot="flag"]')?.textContent).toBe("3 days late");
    expect(el.querySelector('[data-slot="flag"]')?.className).toContain("is-bad");
    expect(el.querySelector('[data-slot="pill"]')?.textContent).toBe("High");
    expect(el.querySelector('[data-slot="date"]')?.textContent).toContain("Oct 9");
  });

  it("a row without a flag has the same columns as one with a flag", () => {
    const a = mount(<ul><RegisterRow title="A" pill="High" flag={{ text: "3 days late", bad: true }} /></ul>);
    const colsA = a.querySelectorAll("li > [data-slot]").length;
    cleanup?.(); cleanup = null;
    const b = mount(<ul><RegisterRow title="B" pill="Medium" /></ul>);
    expect(b.querySelectorAll("li > [data-slot]").length).toBe(colsA);
  });

  it("renders the summary and empty lines", () => {
    const el = mount(<div><RegisterSummary>5 open</RegisterSummary><RegisterEmpty>Nothing yet.</RegisterEmpty></div>);
    expect(el.textContent).toContain("5 open");
    expect(el.textContent).toContain("Nothing yet.");
  });

  it("content-sized columns, word-boundary title wrapping and the phone wrap are in the stylesheet", async () => {
    const css = await readText("src/index.css");
    // v173.1: fixed tracks (92px 116px 92px 150px 116px) reserved 566px before the
    // title got a pixel and crushed titles into a sliver in narrow content columns;
    // the columns now size to their content and the title takes the rest, wrapping
    // at word boundaries (break-word), never mid-word (anywhere).
    expect(css).toMatch(/\.rg-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto auto auto auto auto/);
    expect(css).toMatch(/\.rg-title\s*\{[^}]*overflow-wrap: break-word/);
    expect(css).toMatch(/@media \(max-width: 760px\)\s*\{\s*\.rg-row \{ display: flex; flex-wrap: wrap/);
  });
});

describe("sign-in and public pages use the Today card look", () => {
  it("auth and public cards share one panel style; the share page always has a heading", async () => {
    const css = await readText("src/index.css");
    expect(css).toMatch(/\.auth-card, \.public-decision, \.public-roadmap \{[^}]*background: var\(--panel\)/);
    const share = await readText("src/pages/SharePublic.tsx");
    expect(share).toContain('<h1 className="sr-only">Shared document</h1>');
  });
});

describe("admin pages use the shared header, rows and cards", () => {
  it("no old page-head or tables; legal hub cards use the panel look", async () => {
    for (const f of ["AdminWaitlist", "AdminFoundingMembers", "AdminFeedback", "AdminBroadcast"]) {
      const src = await readText(`src/pages/${f}.tsx`);
      expect(src).toContain("<PageHeader");
      expect(src).not.toContain('className="page-head"');
      expect(src).not.toContain("<ResizableTable");
    }
    const css = await readText("src/index.css");
    expect(css).toMatch(/\.legal-hub-card \{[^}]*background: var\(--panel\)/);
  });
});

describe("project setup approach labels keep readable contrast", () => {
  it("unselected Predictive/Hybrid/Agile labels use a text colour darker than plain slate", async () => {
    const css = await readText("src/index.css");
    expect(css).toMatch(/\.setup-seg-item \{[^}]*color: color-mix\(in srgb, var\(--slate\) 75%, var\(--navy\)\)/);
  });
});
