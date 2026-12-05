// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

// v210 contract: no two sidebar entries share a glyph by accident.
// Weekly Sync was rendering the Decisions icon and Founder console was
// rendering the Founding star (copy-paste slips in AppSidebar), so in
// the collapsed rail the pairs were indistinguishable. Each of these
// entries now owns its glyph; Founding members keep the star.
describe("v210 distinct sidebar glyphs", () => {
  it("NavIcon defines sync and console glyphs", async () => {
    // @ts-ignore node types are not in the app tsconfig
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/NavIcon.tsx", "utf8") as string;
    expect(src).toContain('"sync"');
    expect(src).toContain('"console"');
    expect(src).toMatch(/sync:\s*\[/);
    expect(src).toMatch(/console:\s*\[/);
  });

  it("AppSidebar assigns each entry its own icon", async () => {
    // @ts-ignore node types are not in the app tsconfig
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/AppSidebar.tsx", "utf8") as string;
    const blockFor = (href: string) => {
      const i = src.indexOf(`to="${href}"`);
      expect(i).toBeGreaterThan(-1);
      return src.slice(i, i + 260);
    };
    expect(blockFor("/app/sync")).toContain('name="sync"');
    expect(blockFor("/app/decisions")).toContain('name="decisions"');
    expect(blockFor("/admin/founding-members")).toContain('name="founding"');
    expect(blockFor("/admin/founder-hub")).toContain('name="console"');
  });
});
