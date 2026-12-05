// @vitest-environment jsdom
//
// v214: the weekly Status report's budget figures stand as a card of
// labelled tiles (Kk's #9) instead of one long sentence. Source
// contract: the tiles and their labels exist in the report view, the
// old sentence form is gone, and Remaining is derived from the
// payload's budget minus spent (no API change).
import { describe, it, expect } from "vitest";

async function source(): Promise<string> {
  // @ts-ignore node types are not in the app tsconfig
  const { readFileSync } = await import("node:fs");
  return readFileSync("src/pages/ProjectHome.tsx", "utf8");
}

describe("weekly report budget card (v214)", () => {
  it("renders the budget as boxed StatCard tiles, not a sentence", async () => {
    const src = await source();
    expect(src).not.toContain("spent of");
    expect(src).toContain('<StatCard label="Budget"');
    expect(src).toContain('<StatCard label="Spent"');
    expect(src).toContain('<StatCard label="Remaining"');
    expect(src).toContain('<StatCard label="Work complete"');
    expect(src).toContain('<StatCard label="Forecast final cost"');
  });

  it("derives Remaining from the payload figures", async () => {
    const src = await source();
    expect(src).toContain("report.budget.bac - report.budget.ac");
  });
});
