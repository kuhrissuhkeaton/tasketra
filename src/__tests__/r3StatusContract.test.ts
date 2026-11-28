// R3 (the status engine release) — guardrails and gate evidence.
//
// Guardrails (source scans, in the r3preSweep style): the v156
// selection policy cannot creep back, and the health vocabulary cannot
// fork again:
//  - headlineHealth / evidenceChallenge exist NOWHERE in src or netlify
//    (they were deleted, not deprecated).
//  - No file outside healthLabels.ts defines a health label map.
//  - The retired summary-surface phrase "Evidence suggests" survives
//    only in the check-in composer (ProjectHome.tsx), the one place
//    plan §2.2 keeps it.
//  - The D-3 deferral holds: no R3 rule touches .setup-seg-item sizing.
//
// Accessibility gate evidence that the build environment can execute
// (plan §8.2): the D-1/D-2 target sizes as CSS assertions, the two-line
// contract's 200%-zoom wrap rule, and the verdict pills' text contrast
// computed from the stylesheet's own colour pairs in both themes (the
// pill pairs do not flip in dark mode — same numbers). The VoiceOver /
// NVDA screen-reader combination pass is NOT executable here and is
// deliberately not claimed by this file; it is listed as outstanding
// in the R3 release report.
import { describe, it, expect } from "vitest";

// @ts-ignore node builtin: the app tsconfig has no node types, vitest runs in node
async function read(path: string): Promise<string> {
  // @ts-ignore node builtin
  const { readFileSync } = await import("node:fs");
  return readFileSync(path, "utf8");
}

// @ts-ignore node builtin
async function walk(dir: string, exts: string[]): Promise<string[]> {
  // @ts-ignore node builtin
  const { readdirSync, statSync } = await import("node:fs");
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = `${dir}/${name}`;
    if (statSync(p).isDirectory()) {
      if (name === "__tests__" || name === "node_modules") continue;
      out.push(...(await walk(p, exts)));
    } else if (exts.some((e) => name.endsWith(e))) {
      out.push(p);
    }
  }
  return out;
}

const SOURCE_FILES = async () => [
  ...(await walk("src", [".ts", ".tsx"])),
  ...(await walk("netlify", [".ts", ".mts"])),
];

describe("R3 guardrails — the v156 policy cannot creep back", () => {
  it("headlineHealth and evidenceChallenge exist nowhere in source", async () => {
    const offenders: string[] = [];
    for (const f of await SOURCE_FILES()) {
      const text = await read(f);
      if (/headlineHealth|evidenceChallenge/.test(text)) offenders.push(f);
    }
    expect(offenders).toEqual([]);
  });

  it("no health label map is defined outside healthLabels.ts", async () => {
    const offenders: string[] = [];
    for (const f of await SOURCE_FILES()) {
      if (f.endsWith("lib/healthLabels.ts")) continue;
      const text = await read(f);
      // The folded duplicates were local consts named HEALTH_LABEL /
      // HEALTH_LOWER / HEALTH_PHRASE; none may be re-declared anywhere
      // (imports of the shared names do not match `const`). The
      // objective-status map in ProjectHome (OBJECTIVE_STATUS_LABEL)
      // is a different concept's vocabulary (plan §2.5) and is not a
      // project-health label map.
      if (/const HEALTH_(?:LABEL|LOWER|PHRASE)\b/.test(text)) offenders.push(f);
    }
    expect(offenders).toEqual([]);
    // And the three files that carried duplicates stay clean of the
    // literal three-value map shape in any naming.
    for (const f of ["src/pages/WeeklySync.tsx", "src/lib/syncRecap.ts", "src/lib/needsALook.ts"]) {
      const text = await read(f);
      expect(text).not.toMatch(/on_track:\s*"(?:On track|on track)"/);
    }
  });

  it("'Evidence suggests' renders only in the check-in composer", async () => {
    const offenders: string[] = [];
    for (const f of await SOURCE_FILES()) {
      // whatsNewData.ts is the changelog: its historical entries quote
      // the retired phrase while describing the releases that shipped
      // it, and history entries are never edited (plan §2.6). It is
      // not a surface.
      if (f.endsWith("lib/whatsNewData.ts")) continue;
      const text = await read(f);
      if (text.includes("Evidence suggests") && !f.endsWith("pages/ProjectHome.tsx")) offenders.push(f);
    }
    expect(offenders).toEqual([]);
  });

  it("the capacity rename holds: the lightest load label is 'Has room'", async () => {
    const text = await read("src/lib/capacity.ts");
    expect(text).not.toMatch(/ok:\s*"On track"/);
    expect(text).toMatch(/ok:\s*"Has room"/);
  });
});

describe("R3 accessibility gate — target sizes (D-1, D-2, D-3)", () => {
  it("D-1: the meeting action-item label is a 44px hit area with a 16px box", async () => {
    const css = await read("src/index.css");
    expect(css).toMatch(/\.action-check \{[^}]*min-height: 44px;[^}]*min-width: 44px;/);
    expect(css).toMatch(/\.action-check input\[type="checkbox"\] \{ width: 16px; height: 16px;/);
    // And the Meetings checkbox is actually wrapped in that label —
    // the label (not a pseudo-element, not an appearance restyle) is
    // the hit area, per the R3-pre checkbox decision Kk made.
    const home = await read("src/pages/ProjectHome.tsx");
    expect(home).toContain('<label className="action-check">');
    expect(home).toMatch(/<label className="action-check">\s*<input aria-label=\{`Mark done:/);
  });

  it("D-2: .btn and .btn-link reach 44px only under the three changed-page hooks", async () => {
    const css = await read("src/index.css");
    expect(css).toMatch(/\.r3-dash \.btn, \.r3-today \.btn, \.r3-sync \.btn,\s*\.r3-dash \.btn-link, \.r3-today \.btn-link, \.r3-sync \.btn-link \{ min-height: 44px; \}/);
    // The base rules keep their pre-R3 values (the global fix is deferred).
    expect(css).toMatch(/\.btn-link \{[^}]*min-height: 24px;/);
  });

  it("D-3 holds: no R3 rule resizes the setup segment pills", async () => {
    const css = await read("src/index.css");
    // Only the block R3 added (it ends where the next section begins) —
    // the R3-pre sweep later in the file names .setup-seg-item in its
    // own exclusion selector, which is R3-pre's text, not R3's.
    const start = css.indexOf("R3: line 2 of the two-line contract");
    const end = css.indexOf("Shared \"Today look\" pieces", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(css.slice(start, end)).not.toMatch(/setup-seg-item/);
  });

  it("200% zoom: the stated line takes its own row in the health strip", async () => {
    const css = await read("src/index.css");
    expect(css).toMatch(/\.hs-stated \{[^}]*flex-basis: 100%;/);
  });

  it("reduced motion: R3 adds no animation, and the global reduce rule stands", async () => {
    const css = await read("src/index.css");
    // The stylesheet's global reduced-motion kill switch is untouched.
    expect(css).toContain("@media (prefers-reduced-motion: reduce) {\n  *, *::before, *::after { animation-duration: 0.01ms !important;");
    // The R3 CSS block itself declares no animation or transition —
    // only sizes and wrapping, which motion settings do not affect.
    const start = css.indexOf("R3: line 2 of the two-line contract");
    const end = css.indexOf("Shared \"Today look\" pieces", start);
    const block = css.slice(start, end);
    expect(block).not.toMatch(/animation|transition/);
  });
});

describe("R3 accessibility gate — verdict pill contrast (both themes)", () => {
  function luminance(hex: string): number {
    const h = hex.replace("#", "");
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const f = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  function contrast(fg: string, bg: string): number {
    const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  }

  // The pill colour pairs from index.css (.pill-green/-gold/-red over
  // --tag-sage/--tag-tan/--red-border). The dark theme blocks do not
  // redefine these variables, so the same pairs — and the same ratios —
  // hold in dark mode; the pairs are asserted against the stylesheet
  // text so a future palette change re-runs the numbers.
  it("pill text meets WCAG AA (>= 4.5:1) on its own background", async () => {
    const css = await read("src/index.css");
    expect(css).toContain(".pill-green { background: var(--tag-sage); color: #3D5F24; }");
    expect(css).toContain(".pill-gold { background: var(--tag-tan); color: #6B4A1C; }");
    expect(css).toContain(".pill-red { background: var(--red-border); color: #8A3B2C; }");
    expect(css).toContain("--tag-sage: #D8E4C8;");
    expect(css).toContain("--tag-tan: #F3D8B0;");
    expect(css).toContain("--red-border: #E3C9C0;");
    expect(contrast("#3D5F24", "#D8E4C8")).toBeGreaterThanOrEqual(4.5); // 5.54:1
    expect(contrast("#6B4A1C", "#F3D8B0")).toBeGreaterThanOrEqual(4.5); // 5.82:1
    expect(contrast("#8A3B2C", "#E3C9C0")).toBeGreaterThanOrEqual(4.5); // 4.88:1
  });
});
