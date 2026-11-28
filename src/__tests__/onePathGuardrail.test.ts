// R4 one-path guardrail (Step 1 plan §3.2): the two-function contract
// only lasts if a new date-formatting path cannot sneak back in. This
// test fails the build when, outside the two sanctioned modules
// (src/lib/format.ts and netlify/lib/format.ts):
//   - a locale date/time rendering call appears (money/number rendering
//     is the documented exception — the three surviving call sites are
//     currency lines, matched by their markers below);
//   - a raw Intl.DateTimeFormat is constructed;
//   - any of the deleted pre-R4 formatter names (fmtDate, fmtDateTime,
//     fmtLocalDate, fmtLongDate) is referenced — the names were deleted,
//     not aliased, so their return anywhere is a new path by definition.
// DateField's M/D/YYYY helpers are the named typing-format exception
// (R4 package §4): they parse and echo typed input, they do not render
// stored values, and they use no locale calls, so they pass this
// guardrail on their own merits.
import { describe, it, expect } from "vitest";

const SANCTIONED = new Set([
  "src/lib/format.ts",
  "netlify/lib/format.ts",
]);

const MONEY_LINE = /currency|minimumFractionDigits|\$\$\{/;

type SourceFile = { rel: string; text: string };

async function loadTree(): Promise<SourceFile[]> {
  // @ts-ignore node builtin: the app tsconfig has no node types, vitest runs in node
  const { readdirSync, readFileSync } = await import("node:fs");
  // @ts-ignore node builtin
  const { join } = await import("node:path");
  const root = new URL("../../", import.meta.url).pathname;
  function* walk(dir: string): Generator<string> {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "__tests__" || entry.name.startsWith(".")) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) yield* walk(path);
      else if (/\.(ts|tsx|mts)$/.test(entry.name)) yield path;
    }
  }
  const out: SourceFile[] = [];
  for (const base of ["src", "netlify"]) {
    for (const abs of walk(join(root, base))) {
      const rel = abs.slice(root.length);
      if (!SANCTIONED.has(rel)) out.push({ rel, text: readFileSync(abs, "utf8") });
    }
  }
  return out;
}

describe("one-path guardrail", () => {
  it("no locale date/time rendering outside the format modules", async () => {
    const offenders: string[] = [];
    for (const { rel, text } of await loadTree()) {
      text.split("\n").forEach((line: string, i: number) => {
        if (/toLocaleDateString\(|toLocaleTimeString\(/.test(line)) offenders.push(`${rel}:${i + 1}`);
        if (/toLocaleString\(/.test(line) && !MONEY_LINE.test(line)) offenders.push(`${rel}:${i + 1}`);
        if (/new Intl\.DateTimeFormat\(/.test(line)) offenders.push(`${rel}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("the deleted formatter names stay deleted", async () => {
    const offenders: string[] = [];
    for (const { rel, text } of await loadTree()) {
      for (const m of text.matchAll(/\bfmtDate\b|\bfmtDateTime\b|\bfmtLocalDate\b|\bfmtLongDate\b/g)) {
        offenders.push(`${rel}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no CURRENT_DATE remains in server queries (owner-zone day keys instead)", async () => {
    const offenders: string[] = [];
    for (const { rel, text } of await loadTree()) {
      if (!rel.startsWith("netlify/")) continue;
      if (/\bCURRENT_DATE\b/.test(text)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
