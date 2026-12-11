// @vitest-environment jsdom
//
// v196.1: the lazyPage guard. After a deploy, a stale tab's page-chunk
// load fails; the vite:preloadError handler in main.tsx preventDefault()s
// it and reloads -- but preventDefault makes Vite's preload helper
// RESOLVE the import with undefined, and React.lazy then read
// ".default" off undefined (the Dec 3, 2026 Sentry events on
// /app/decisions, /app/risks, /app/projects). These tests pin the
// guard: while the handler's reload is on its way the load never
// settles (Suspense keeps its fallback); with no reload coming, the
// failure surfaces as a real error instead.
import { describe, it, expect, afterEach } from "vitest";

// @ts-ignore node types are not in the app tsconfig
const readText = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;

import { guardPageLoad, chunkReloadPending } from "../lib/lazyPage";

const Page = () => null;

function setReloadFlag(on: boolean) {
  if (on) (window as any).__tasketraChunkReload = true;
  else delete (window as any).__tasketraChunkReload;
}

async function settlesWithin(p: Promise<unknown>, ms: number): Promise<"settled" | "pending"> {
  return Promise.race([
    p.then(() => "settled" as const, () => "settled" as const),
    new Promise<"pending">((r) => setTimeout(() => r("pending"), ms)),
  ]);
}

afterEach(() => setReloadFlag(false));

describe("guardPageLoad (v196.1)", () => {
  it("passes a good module straight through", async () => {
    setReloadFlag(false);
    const m = await guardPageLoad(async () => ({ default: Page }));
    expect(m.default).toBe(Page);
    expect(chunkReloadPending()).toBe(false);
  });

  it("never settles when the import resolves undefined and a reload is on its way", async () => {
    setReloadFlag(true);
    expect(chunkReloadPending()).toBe(true);
    const p = guardPageLoad(async () => undefined as any);
    expect(await settlesWithin(p, 60)).toBe("pending");
  });

  it("never settles when the import rejects and a reload is on its way", async () => {
    setReloadFlag(true);
    const p = guardPageLoad(async () => { throw new Error("chunk 404"); });
    expect(await settlesWithin(p, 60)).toBe("pending");
  });

  it("turns a swallowed (undefined) load into a real error when no reload is coming", async () => {
    setReloadFlag(false);
    await expect(guardPageLoad(async () => undefined as any)).rejects.toThrow("That page failed to load. Please reload.");
  });

  it("turns a module with no default export into a real error when no reload is coming", async () => {
    setReloadFlag(false);
    await expect(guardPageLoad(async () => ({} as any))).rejects.toThrow("That page failed to load. Please reload.");
  });

  it("rethrows the original load error when no reload is coming", async () => {
    setReloadFlag(false);
    const boom = new Error("chunk 404");
    await expect(guardPageLoad(async () => { throw boom; })).rejects.toBe(boom);
  });

  it("every route in App.tsx loads through lazyPage, and main.tsx raises the reload flag", async () => {
    const app = await readText("src/App.tsx");
    expect(app).toContain('from "./lib/lazyPage"');
    expect(app).not.toMatch(/(?<!lazyPage\()\blazy\(/);
    // v253: the printable and shared documents load through docPage,
    // which wraps lazyPage with the new design's frame.
    expect(app).toMatch(/function docPage[^]*?return lazyPage\(/);
    const routes = app.match(/(?:lazyPage|docPage)\(\(\) => import\(/g) ?? [];
    // v244: seven classic pages now forward to the new design, so fewer routes load here.
    // v252: so does checkout. Cleanup 2: and the classic project page.
    // v255-256: every admin page moved to the new look.
    // v260: the app answers unknown addresses itself, so the classic
    // "page not found" no longer loads here.
    expect(routes.length).toBeGreaterThanOrEqual(19);
    const main = await readText("src/main.tsx");
    expect(main).toContain("__tasketraChunkReload = true");
    // The flag is raised before the reload is triggered.
    expect(main.indexOf("__tasketraChunkReload = true")).toBeLessThan(main.indexOf("window.location.reload()"));
  });
});
