// v220: the auth screen's background glow, translated into the app.
// Kk loves the create-account page's wash (two radial glows over the
// base surface) and asked for the same treatment inside the app: the
// recipe now paints the shell's --page ground, showing in the margins
// around the content sheet on every screen. jsdom cannot run the
// cascade, so -- like noonFrame's dark-mode contract -- this reads
// the stylesheet and pins the rules.
import { describe, it, expect } from "vitest";

// @ts-ignore node types are not in the app tsconfig
const readText = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;

const LIME = "radial-gradient(circle at 15% 10%, rgba(201, 222, 69, 0.18), transparent 45%)";
const INK = "radial-gradient(circle at 85% 90%, rgba(27, 31, 20, 0.05), transparent 45%)";
const LIME_QUIET = "radial-gradient(circle at 15% 10%, rgba(201, 222, 69, 0.07), transparent 45%)";

// The last standalone rule for a selector that declares `background`.
// Several standalone .project-shell rules exist (an early --panel one,
// display/grid ones); the cascade winner for the background is the
// last one that sets it. Anchored ^/m so longer selectors ending in
// the same class cannot shadow the standalone rule (v214.1 lesson).
function lastBackgroundRule(css: string, selector: string): string {
  const blocks: string[] = css.match(new RegExp(`^\\${selector} \\{[^}]*\\}`, "gm")) ?? [];
  const withBackground: string[] = blocks.filter((b: string) => b.includes("background"));
  return withBackground[withBackground.length - 1] ?? "";
}

describe("v220 app background glow", () => {
  it("the shell ground carries both glows over --page, viewport-anchored", async () => {
    const css = await readText("src/index.css");
    const shell = lastBackgroundRule(css, ".project-shell");
    expect(shell).toContain(LIME);
    expect(shell).toContain(INK);
    expect(shell).toContain("var(--page)");
    expect(shell).toContain("background-attachment: fixed");
  });

  it("the top bar paints the identical recipe, so its strip does not cover the glow", async () => {
    const css = await readText("src/index.css");
    const topbar = lastBackgroundRule(css, ".app-topbar");
    expect(topbar).toContain(LIME);
    expect(topbar).toContain(INK);
    expect(topbar).toContain("var(--page)");
    expect(topbar).toContain("background-attachment: fixed");
  });

  it("dark mode quiets the lime to 0.07 over --page, under both dark entry points", async () => {
    const css = await readText("src/index.css");
    const system = css.match(/:root:not\(\[data-theme="light"\]\) \.project-shell,[^}]*\}/)?.[0] ?? "";
    expect(system).toContain(LIME_QUIET);
    expect(system).toContain("var(--page)");
    expect(system).toContain("background-attachment: fixed");
    const forced = css.match(/:root\[data-theme="dark"\] \.project-shell,[^}]*\}/)?.[0] ?? "";
    expect(forced).toContain(LIME_QUIET);
    expect(forced).toContain("var(--page)");
    expect(forced).toContain("background-attachment: fixed");
  });

  it("the auth screen's own recipe is untouched (still over --panel)", async () => {
    const css = await readText("src/index.css");
    const auth = css.match(/^\.auth-screen \{[^}]*\}/m)?.[0] ?? "";
    expect(auth).toContain(LIME);
    expect(auth).toContain(INK);
    expect(auth).toContain("var(--panel)");
  });
});
