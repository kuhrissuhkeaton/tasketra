// @vitest-environment jsdom
//
// Smoke test for the stakeholder grid the stakeholder print page uses:
// mount the real thing and check people land in the right boxes.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";

let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  host.remove();
});

describe("StakeholderGrid", () => {
  it("shows people in the right boxes and lists the unplaced", async () => {
    const { StakeholderGrid } = await import("../components/StakeholderGrid");
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <StakeholderGrid
          stakeholders={[
            { id: "1", name: "Sponsor Sam", role: "Sponsor", power_level: "high", interest_level: "high" },
            { id: "2", name: "Casey", role: null, power_level: "low", interest_level: "low" },
            { id: "3", name: "Unset Una", role: null, power_level: null, interest_level: "high" },
          ]}
        />,
      );
    });
    expect(host.querySelector(".sh-quad-manage_closely")!.textContent).toContain("Sponsor Sam");
    expect(host.querySelector(".sh-quad-monitor")!.textContent).toContain("Casey");
    expect(host.querySelector(".sh-unplaced")!.textContent).toContain("Unset Una");
    await act(async () => root.unmount());
  });
});
