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
});
