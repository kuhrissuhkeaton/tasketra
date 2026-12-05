// @vitest-environment jsdom
/**
 * v208 pencil standard: the small field-action buttons across the app show
 * the pencil glyph, never the words Edit / Change / Assign. The words live on
 * in each button's aria-label (and hover title), which these contracts check
 * at the source level so a new word-button cannot slip back in.
 */
import { describe, it, expect } from "vitest";

// @ts-ignore node types are not in the app tsconfig
const { readFileSync, existsSync } = await import("node:fs");

const FILES = [
  "src/pages/ProjectHome.tsx",
  "src/components/ProjectOverview.tsx",
  "src/components/CharterTab.tsx",
  "src/pages/project/ComplianceTab.tsx",
  "src/pages/project/QualityTab.tsx",
];

describe("pencil standard (v208)", () => {
  it("the shared glyph exists", () => {
    expect(existsSync("src/components/PencilIcon.tsx")).toBe(true);
    const icon = readFileSync("src/components/PencilIcon.tsx", "utf8");
    expect(icon).toContain("<svg");
    expect(icon).toContain('aria-hidden="true"');
  });

  it("no word Edit / Change / Assign buttons remain in the converted files", () => {
    for (const f of FILES) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/>(Edit|Change|Assign)<\/button>/);
      expect(src, f).not.toMatch(/\?\s*"(Edit|Change|Assign)"\s*:\s*"(Add|Set|Assign|Edit|Change)"\s*\}<\/button>/);
    }
  });

  it("every pencil button carries an aria-label", () => {
    for (const f of FILES) {
      const src = readFileSync(f, "utf8");
      const tags = src.match(/<button[^>]*pencil-btn[^>]*>/g) ?? [];
      expect(tags.length, f).toBeGreaterThan(0);
      for (const t of tags) expect(t, `${f}: ${t.slice(0, 80)}`).toContain("aria-label");
    }
  });

  it("v214: no pencil rides on the .btn base classes, and the pencil rule carries no border", () => {
    // The Budget tab's Edit-budget pencil and the Overview check-in
    // pencil were `btn btn-ghost pencil-btn`: the ghost variant's navy
    // border framed the glyph in a large dark circle (Kk: "the edit
    // icon is massive"). Pencils use the bare btn-link / tk-action
    // bases, and .pencil-btn itself now states border: 0.
    for (const f of FILES) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toContain("btn-ghost pencil-btn");
      expect(src, f).not.toContain("btn-primary pencil-btn");
    }
    const css = readFileSync("src/index.css", "utf8");
    const rule = css.match(/^\.pencil-btn \{[^}]*\}/m)?.[0] ?? "";
    expect(rule).toContain("border: 0");
    // v214.1: on the Budget tab's baseline card the pencil is centred
    // on the figures' line and pulled in against them.
    const baselineRow = css.match(/\.evm-baseline \.stat-row \{[^}]*\}/)?.[0] ?? "";
    expect(baselineRow).toContain("align-items: center");
    expect(css).toContain(".evm-baseline .stat-row .pencil-btn");
  });
});
