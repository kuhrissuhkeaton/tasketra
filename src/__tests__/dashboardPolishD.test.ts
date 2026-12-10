// v118: all registers start collapsed when empty; Dashboard polish guards.
import { describe, it, expect } from "vitest";

async function read(path: string): Promise<string> {
  // @ts-ignore node builtin: the app tsconfig has no node types, vitest runs in node
  const { readFileSync } = await import("node:fs");
  return readFileSync(path, "utf8");
}

describe("every register's quick-add starts collapsed when empty", () => {
  it("passes startExpanded={false} to all 11 QuickAddForm usages", async () => {
    // v153: QualityTab and ComplianceTab live in their own files now; the
    // count covers ProjectHome plus both extracted tabs.
    const src = (await read("src/pages/ProjectHome.tsx"))
      + (await read("src/pages/project/QualityTab.tsx"))
      + (await read("src/pages/project/ComplianceTab.tsx"));
    const forms = src.split("<QuickAddForm").slice(1);
    expect(forms.length).toBe(11);
    for (const f of forms) {
      const head = f.slice(0, 300);
      const key = /storageKey="([^"]+)"/.exec(head)?.[1];
      expect(head, `register ${key}`).toContain("startExpanded={false}");
    }
  });
});
