// @vitest-environment jsdom
//
// v200 (Phase 6): help circles placed per the token sheet's rule --
// beside a label that needs a word of explanation, never beside a
// self-evident one. The batch is the build brief's five priority
// spots: Baseline (BaselineCard), RACI Accountable (the legend),
// stage gates (the stage rail label), charter approval (CharterTab),
// and due dates (the Tasks detail panel's Due date field). These
// tests pin the five placements in source and mount the BaselineCard
// to prove its circle opens the tip card with the copy.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "owner@example.com", tour_completed_at: "2026-01-01T00:00:00Z", display_name: "Owner" },
    loading: false,
    refresh: async () => {},
    logout: async () => {},
  }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

import { BaselineCard } from "../components/BaselineCard";
import { ConfirmProvider } from "../components/ConfirmDialog";
import { clearApiCache } from "../lib/api";

// Same lazy node:fs pattern as noonFrame.test.tsx (a static import of
// node:fs fails tsc -b in the app project).
// @ts-ignore node types are not in the app tsconfig
const read = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;

describe("the five Phase 6 placements exist in source", () => {
  it("Baseline: beside the Baseline card label", async () => {
    const src = await read("src/components/BaselineCard.tsx");
    expect(src).toContain('label="Help: Baseline"');
    expect(src).toContain("A locked snapshot of the plan as agreed");
  });

  it("RACI Accountable: in the legend's A entry", async () => {
    const src = await read("src/components/RaciTab.tsx");
    expect(src).toContain('label="Help: Accountable"');
    expect(src).toContain('l.role === "A"');
  });

  it("Stage gates: beside the Monitor and control band title", async () => {
    const src = await read("src/components/StageRail.tsx");
    expect(src).toContain('label="Help: Stage gates"');
    expect(src).toContain("That sign-off is the stage gate");
    // v200.1: NOT inside .stage-rail-label -- that label is visually
    // hidden on wide screens (the v186.3 rail rework), which clipped
    // the circle with it. The band title is visible at every width.
    expect(src).toContain('stage-band-title">Monitor and control <HelpCircle');
    expect(src).not.toContain('stage-rail-label">Where this project is <HelpCircle');
  });

  it("Charter approval: beside the Approval card label", async () => {
    const src = await read("src/components/CharterTab.tsx");
    expect(src).toContain('label="Help: Charter approval"');
    expect(src).toContain("no account needed");
  });

  it("Due dates: in the Tasks panel's Due date field label", async () => {
    const src = await read("src/pages/ProjectHome.tsx");
    expect(src).toContain('label="Help: Due dates"');
    expect(src).toContain("It drives the Today page");
    // The v195.1 placement survives alongside.
    expect(src).toContain('label="Help: Email"');
  });
});

describe("BaselineCard's circle opens its tip card", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearApiCache();
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).includes("/baseline")) {
        return {
          ok: true,
          json: async () => ({
            baseline: null,
            history: [],
            variance: null,
            current: { taskCount: 5, datedTaskCount: 3, budget: null, reserve: null },
          }),
        } as Response;
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    host.remove();
    vi.unstubAllGlobals();
  });

  it("shows the what and the quick tip on tap", async () => {
    await act(async () => {
      root.render(
        <ConfirmProvider>
          <BaselineCard projectId="p1" isOwner showBudget={false} />
        </ConfirmProvider>,
      );
    });
    const btn = host.querySelector('button[aria-label="Help: Baseline"]');
    expect(btn).toBeTruthy();
    expect(host.textContent).not.toContain("A locked snapshot of the plan as agreed");
    await act(async () => { (btn as HTMLButtonElement).click(); });
    expect(host.textContent).toContain("A locked snapshot of the plan as agreed");
    expect(host.textContent).toContain("Quick tip");
    expect(host.textContent).toContain("Lock it once the plan is agreed.");
  });
});
