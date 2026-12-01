// @vitest-environment jsdom
//
// v172 ProjectSidebarNav: grouped project sections in the sidebar, the
// decisions waiting badge, and the light project's grow row. v184.2:
// the project name lives only in the switcher -- the static name that
// used to sit above it is gone.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";

vi.mock("../lib/api", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../lib/api")>();
  return {
    ...orig,
    api: {
      ...orig.api,
      listProjects: async () => ({
        projects: [
          { id: "p1", name: "Clinic Construction" },
          { id: "p2", name: "Customer Self-Service Portal Launch" },
        ],
      }),
    },
  };
});

import { ProjectSidebarNav } from "../components/ProjectSidebarNav";
import { NAV_GROUPS } from "../lib/projectNav";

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

const groups = NAV_GROUPS.map((group) => ({
  group,
  sections: group.sections,
  opens: group.sections[0].id,
}));

function render(extra: Partial<React.ComponentProps<typeof ProjectSidebarNav>> = {}) {
  const props: React.ComponentProps<typeof ProjectSidebarNav> = {
    projectId: "p1",
    projectName: "Clinic Construction",
    stageLabel: "Plan",
    groups,
    activeTab: "risks",
    activeGroupId: "track",
    decisionsWaiting: 0,
    growPieces: [],
    onOpenTab: vi.fn(),
    onGrow: vi.fn(),
    ...extra,
  };
  act(() => {
    root?.render(
      <MemoryRouter>
        <ProjectSidebarNav {...props} />
      </MemoryRouter>,
    );
  });
  return props;
}

describe("ProjectSidebarNav", () => {
  it("renders the project name, stage, and every section", () => {
    render();
    expect(host?.textContent).toContain("Clinic Construction");
    expect(host?.textContent).toContain("Plan stage");
    const items = [...(host?.querySelectorAll(".side-tab[data-tour^='tab-']") ?? [])];
    // 26 tab sections plus the Client Snapshot link section.
    expect(items.length).toBe(27);
    expect(host?.querySelector(".side-tab.active")?.getAttribute("data-tour")).toBe("tab-risks");
  });

  it("shows the project name exactly once, in the switcher (v184.2)", async () => {
    render();
    // No static name element anywhere in the block.
    expect(host?.querySelector(".side-project-name")).toBeNull();
    const select = host?.querySelector<HTMLSelectElement>("#side-project-switch")!;
    expect(select).not.toBeNull();
    expect(select.value).toBe("p1");
    expect(select.title).toBe("Clinic Construction");
    const occurrences = () => (host?.textContent ?? "").split("Clinic Construction").length - 1;
    expect(occurrences()).toBe(1);
    // Once the full project list lands, the name still appears exactly
    // once -- as the switcher's selected option.
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(host?.querySelector(".side-project-name")).toBeNull();
    expect(occurrences()).toBe(1);
    const options = [...select.querySelectorAll("option")].map((o) => o.textContent);
    expect(options).toEqual(["Clinic Construction", "Customer Self-Service Portal Launch"]);
  });

  it("switching in the switcher navigates to the chosen project (v184.2)", async () => {
    let seenPath = "";
    function Probe() { seenPath = useLocation().pathname; return null; }
    const props: React.ComponentProps<typeof ProjectSidebarNav> = {
      projectId: "p1",
      projectName: "Clinic Construction",
      stageLabel: "Plan",
      groups,
      activeTab: "risks",
      activeGroupId: "track",
      decisionsWaiting: 0,
      growPieces: [],
      onOpenTab: vi.fn(),
      onGrow: vi.fn(),
    };
    act(() => {
      root?.render(
        <MemoryRouter>
          <ProjectSidebarNav {...props} />
          <Probe />
        </MemoryRouter>,
      );
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const select = host?.querySelector<HTMLSelectElement>("#side-project-switch")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    await act(async () => {
      setValue.call(select, "p2");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(seenPath).toBe("/app/projects/p2");
  });

  it("renders Client Snapshot as a link to the snapshot route, not a tab button", () => {
    render();
    const snap = host?.querySelector("[data-tour='tab-snapshot']") as HTMLAnchorElement;
    expect(snap).toBeTruthy();
    expect(snap.tagName).toBe("A");
    expect(snap.getAttribute("href")).toBe("/app/projects/p1/print/snapshot");
  });

  it("lists Trash as a regular section that opens the trash tab", () => {
    const props = render();
    const trash = host?.querySelector("[data-tour='tab-trash']") as HTMLButtonElement;
    expect(trash).toBeTruthy();
    act(() => trash.click());
    expect(props.onOpenTab).toHaveBeenCalledWith("trash");
  });

  it("shows the decisions badge only when decisions are waiting", () => {
    render({ decisionsWaiting: 3 });
    // v184: the badge is the shared red CountBadge (token sheet §5).
    expect(host?.querySelector(".count-badge")?.textContent).toBe("3");
    expect(host?.querySelector(".count-badge")?.getAttribute("aria-label")).toBe("3 waiting");
    act(() => root?.unmount());
    root = createRoot(host!);
    render({ decisionsWaiting: 0 });
    expect(host?.querySelector(".count-badge")).toBeNull();
  });

  it("opens a tab when an item is clicked", () => {
    const props = render();
    const btn = host?.querySelector("[data-tour='tab-budget']") as HTMLButtonElement;
    act(() => btn.click());
    expect(props.onOpenTab).toHaveBeenCalledWith("budget");
  });

  it("grow row appears only with grow pieces and grows in place", () => {
    const props = render({ growPieces: [{ id: "budget", label: "Budget" }] });
    const growBtn = [...(host?.querySelectorAll("button") ?? [])].find((b) =>
      b.textContent?.includes("More sections"),
    ) as HTMLButtonElement;
    expect(growBtn).toBeTruthy();
    act(() => growBtn.click());
    // Grow pieces are the side-tabs without a data-tour id (the regular
    // Budget section item has one and opens the tab instead).
    const piece = [...(host?.querySelectorAll(".side-tab:not([data-tour])") ?? [])].find((b) =>
      b.textContent?.includes("Budget"),
    ) as HTMLButtonElement;
    act(() => piece.click());
    expect(props.onGrow).toHaveBeenCalledWith("budget");
  });
});
