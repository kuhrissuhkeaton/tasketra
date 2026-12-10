// @vitest-environment jsdom
//
// v172 density preference: comfortable by default, compact remembered.
import { describe, it, expect, beforeEach } from "vitest";
import { readDensity, writeDensity, initDensity } from "../lib/density";

beforeEach(() => {
  window.localStorage.clear();
});

describe("density preference", () => {
  it("defaults to comfortable and persists compact", () => {
    expect(readDensity()).toBe("comfortable");
    writeDensity("compact");
    expect(readDensity()).toBe("compact");
    expect(document.documentElement.dataset.density).toBe("compact");
    expect(initDensity()).toBe("compact");
    writeDensity("comfortable");
    expect(document.documentElement.dataset.density).toBe("comfortable");
  });
});
