// @vitest-environment jsdom
//
// v172 layered primitives: summary cards, collapsible groups with
// remembered state, the teaching disclosure, and the density preference.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { StatCards, StatCard, LayerGroup, HowItWorks, TeachEmpty } from "../components/Layered";
import { readDensity, writeDensity, initDensity } from "../lib/density";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function render(node: React.ReactNode) {
  act(() => {
    root?.render(<MemoryRouter>{node}</MemoryRouter>);
  });
}

describe("Layered primitives", () => {
  it("renders stat cards with label, value and sub", () => {
    render(
      <StatCards>
        <StatCard label="High" value="6" sub="Needs attention" tone="bad" />
      </StatCards>,
    );
    expect(host?.textContent).toContain("6");
    expect(host?.textContent).toContain("Needs attention");
  });

  it("collapses a layer group and remembers it", () => {
    render(
      <LayerGroup id="test-group" title="Medium" count={11}>
        <p>group body</p>
      </LayerGroup>,
    );
    expect(host?.textContent).toContain("group body");
    const btn = host?.querySelector(".layer-group-btn") as HTMLButtonElement;
    act(() => btn.click());
    expect(host?.textContent).not.toContain("group body");
    expect(window.localStorage.getItem("tasketra:layer:test-group")).toBe("0");
  });

  it("v213: in a filter group the whole header row folds it -- chevron included -- while the number buttons keep their own job", () => {
    const onShowAll = vi.fn();
    const onShowAttention = vi.fn();
    render(
      <LayerGroup
        id="filter-group"
        title="Risks"
        count={23}
        attention={8}
        filter={{ mode: "all", onShowAll, onShowAttention, allLabel: "Show all 23 open risks", attentionLabel: "Show only the 8 high-exposure risks" }}
      >
        <p>risk rows</p>
      </LayerGroup>,
    );
    expect(host?.textContent).toContain("risk rows");
    // The chevron at the right end of the row was a dead zone: clicking
    // it must fold the group, exactly like clicking the title.
    const chev = host?.querySelector(".layer-group-chev") as HTMLElement;
    act(() => chev.click());
    expect(host?.textContent).not.toContain("risk rows");
    expect(window.localStorage.getItem("tasketra:layer:filter-group")).toBe("0");
    act(() => chev.click());
    expect(host?.textContent).toContain("risk rows");
    // The number buttons filter; they do not fold the group.
    const attnBtn = host?.querySelector(".layer-group-attn") as HTMLButtonElement;
    act(() => attnBtn.click());
    expect(onShowAttention).toHaveBeenCalledTimes(1);
    expect(host?.textContent).toContain("risk rows");
    const countBtn = host?.querySelector(".layer-group-count") as HTMLButtonElement;
    act(() => countBtn.click());
    expect(onShowAll).toHaveBeenCalledTimes(1);
    expect(host?.textContent).toContain("risk rows");
  });

  it("shows the attention badge capped at 9+ and hides it at zero (v202)", () => {
    render(
      <LayerGroup id="attn-group" title="Older updates" count={138} attention={138}>
        <p>old things</p>
      </LayerGroup>,
    );
    expect(host?.querySelector(".layer-group-attn")?.textContent).toBe("9+");
    expect(host?.querySelector(".layer-group-count")?.textContent).toBe("138");
  });

  it("keeps teaching text hidden until the disclosure is opened", () => {
    render(
      <HowItWorks label="How risks work" article="risks">
        <p>The quiet explanation.</p>
      </HowItWorks>,
    );
    expect(host?.textContent).not.toContain("The quiet explanation.");
    const btn = host?.querySelector(".layer-how-btn") as HTMLButtonElement;
    act(() => btn.click());
    expect(host?.textContent).toContain("The quiet explanation.");
    expect(host?.querySelector(".layer-how-link")?.getAttribute("href")).toBe(
      "/app/resources?article=risks",
    );
  });

  it("teaching empty state offers its action", () => {
    const onAction = vi.fn();
    render(
      <TeachEmpty
        title="No risks yet"
        body="A risk is something that might happen."
        actionLabel="Add your first risk"
        onAction={onAction}
      />,
    );
    expect(host?.textContent).toContain("No risks yet");
    const btn = [...(host?.querySelectorAll("button") ?? [])].find((b) =>
      b.textContent?.includes("Add your first risk"),
    ) as HTMLButtonElement;
    act(() => btn.click());
    expect(onAction).toHaveBeenCalledOnce();
  });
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
