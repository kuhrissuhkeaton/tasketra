import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { withSentry } from "../sentry.ts";

describe("withSentry loads Sentry only when something fails", () => {
  it("has no top-level import of @sentry/node, so cold starts stay small", () => {
    const src = readFileSync("netlify/lib/sentry.ts", "utf8");
    expect(src).not.toMatch(/^import[^\n]*["']@sentry\/node["']/m);
    expect(src).toContain('import("@sentry/node")');
    const toml = readFileSync("netlify.toml", "utf8");
    expect(toml).toMatch(/external_node_modules\s*=\s*\[[^\]]*"@sentry\/node"/);
  });

  it("passes a normal response straight through", async () => {
    const h = withSentry(async (_req: Request) => new Response("ok", { status: 200 }));
    const res = await h(new Request("http://x/api/test"));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });

  it("still turns an unexpected throw into a plain 500 (no Sentry set up here)", async () => {
    const h = withSentry(async (_req: Request): Promise<Response> => { throw new Error("boom"); });
    const orig = console.error; console.error = () => {};
    try {
      const res = await h(new Request("http://x/api/test"));
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Internal server error" });
    } finally { console.error = orig; }
  });
});
