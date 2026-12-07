// v225: the content column is fluid -- every screen runs to the right
// edge of the window (Kk, Dec 7 gate). The old caps (960px base, 1400px
// Dashboard-wide, 1240px table tabs) ended the sheet mid-page on wide
// monitors. The variant classes stay in the markup as hooks; only the
// CSS values changed. jsdom cannot run the cascade, so -- like
// appBackground and noonFrame -- this reads the stylesheet and pins
// the rules.
import { describe, it, expect } from "vitest";

// @ts-ignore node types are not in the app tsconfig
const readText = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;

// Every standalone rule block for an exact selector (anchored ^/m so
// longer or combined selectors cannot shadow the standalone rule --
// the v214.1 lesson).
function standaloneRules(css: string, selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`^${escaped} \\{[^}]*\\}`, "gm")) ?? [];
}

describe("v225 full-width frame", () => {
  it("no standalone .project-main rule caps the column width", async () => {
    const css = await readText("src/index.css");
    const blocks: string[] = [
      ...standaloneRules(css, ".project-main"),
      ...standaloneRules(css, ".project-main.project-main-wide"),
      ...standaloneRules(css, ".project-main.project-main-tables"),
    ];
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block).not.toContain("max-width: 960px");
      expect(block).not.toContain("max-width: 1240px");
      expect(block).not.toContain("max-width: 1400px");
      const caps: string[] = block.match(/max-width: [^;]+/g) ?? [];
      for (const cap of caps) {
        expect(cap).toBe("max-width: none");
      }
    }
  });

  it("the variant rules declare max-width: none explicitly", async () => {
    const css = await readText("src/index.css");
    const wide = standaloneRules(css, ".project-main.project-main-wide");
    expect(wide.length).toBe(1);
    expect(wide[0]).toContain("max-width: none");
    const tables = standaloneRules(css, ".project-main.project-main-tables");
    expect(tables.length).toBe(1);
    expect(tables[0]).toContain("max-width: none");
  });

  it("the frame paddings are unchanged", async () => {
    const css = await readText("src/index.css");
    const base = standaloneRules(css, ".project-main").find((b: string) => b.includes("padding: 24px 40px 32px"));
    expect(base).toBeDefined();
    const tables = standaloneRules(css, ".project-main.project-main-tables");
    expect(tables[0]).toContain("padding-left: 28px");
    expect(tables[0]).toContain("padding-right: 28px");
  });

  it("inner caps stay: stacked forms and settings keep 640px", async () => {
    const css = await readText("src/index.css");
    const stacked = standaloneRules(css, ".project-main .stacked-form");
    expect(stacked.length).toBeGreaterThan(0);
    expect(stacked[0]).toContain("max-width: 640px");
    const settings = standaloneRules(css, ".settings-max");
    expect(settings.length).toBe(1);
    expect(settings[0]).toContain("max-width: 640px");
  });
});
