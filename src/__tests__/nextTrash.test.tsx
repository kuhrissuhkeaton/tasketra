// @vitest-environment jsdom
//
// Deleted items in the new design: a project's trash (restore one, empty
// all after one plain question) and Recently deleted projects on Projects.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const auth = vi.hoisted(() => ({ user: { id: "u1", email: "me@example.com", plan: "active", emailVerified: true } as any }));
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, loading: false, refresh: async () => {}, logout: async () => {} }),
}));

const mocks = {
  getProject: vi.fn(), getTrash: vi.fn(), restoreItem: vi.fn(), emptyTrash: vi.fn(),
  getPortfolio: vi.fn(), listDeletedProjects: vi.fn(), restoreProject: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Trash, { sortTrash, trashKind } from "../next/pages/Trash";
import Projects from "../next/pages/Projects";
import { ToastProvider } from "../next/Toast";
import { projectHref } from "../next/project";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

const ITEMS = [
  { entity_type: "risk", id: "r1", title: "Vendor delay", deleted_at: "2026-12-01T10:00:00Z" },
  { entity_type: "task", id: "t1", title: "Draft survey", deleted_at: "2026-12-08T10:00:00Z" },
  { entity_type: "status_update", id: "s1", title: "", deleted_at: "2026-12-05T10:00:00Z" },
];

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  auth.user = { id: "u1", email: "me@example.com", plan: "active", emailVerified: true };
  mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Intake Portal", can_manage: true } });
  mocks.getTrash.mockResolvedValue({ items: ITEMS });
  mocks.restoreItem.mockResolvedValue({ ok: true });
  mocks.emptyTrash.mockResolvedValue({ ok: true, deleted: 3 });
  mocks.getPortfolio.mockResolvedValue({ projects: [] });
  mocks.listDeletedProjects.mockResolvedValue({ projects: [] });
  mocks.restoreProject.mockResolvedValue({ project: {} });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function render(path: string, route: string, el: React.ReactNode) {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[path]}><ToastProvider><Routes><Route path={route} element={el} /></Routes></ToastProvider></MemoryRouter>);
  });
  await flush();
}
const button = (t: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === t) as HTMLButtonElement;
const titles = () => [...container.querySelectorAll(".nx-trash-title")].map((e) => e.textContent);

describe("trash helpers", () => {
  it("name each kind in words and put the newest first", () => {
    expect(trashKind({ entity_type: "status_update" })).toBe("Status check-in");
    expect(trashKind({ entity_type: "document" })).toBe("File");
    expect(sortTrash(ITEMS as any).map((i) => i.id)).toEqual(["t1", "s1", "r1"]);
    expect(projectHref("p1", "trash")).toBe("/next/projects/p1/trash");
  });
});

describe("Deleted items in a project", () => {
  const page = () => render("/next/projects/p1/trash", "/next/projects/:id/trash", <Trash />);

  it("lists what was deleted, newest first, with a labeled Restore for each", async () => {
    await page();
    expect(titles()).toEqual(["Draft survey", "Untitled", "Vendor delay"]);
    expect(container.textContent).toContain("Task · Deleted Dec 8, 2026");
    const restores = [...container.querySelectorAll("button")].filter((b) => b.textContent === "Restore");
    expect(restores.map((b) => b.getAttribute("aria-label"))).toEqual(["Restore task Draft survey", "Restore status check-in Untitled", "Restore risk Vendor delay"]);
  });

  it("restores one item and takes it off the list", async () => {
    await page();
    await act(async () => { (container.querySelector('[aria-label="Restore risk Vendor delay"]') as HTMLButtonElement).click(); });
    await flush();
    expect(mocks.restoreItem).toHaveBeenCalledWith("risk", "r1");
    expect(titles()).toEqual(["Draft survey", "Untitled"]);
  });

  it("asks once before emptying, and Cancel leaves everything", async () => {
    await page();
    await act(async () => { button("Empty trash").click(); });
    expect(container.querySelector(".nx-confirm")!.textContent).toContain("Remove all 3 items for good? This can't be undone.");
    await act(async () => { button("Cancel").click(); });
    expect(mocks.emptyTrash).not.toHaveBeenCalled();
    await act(async () => { button("Empty trash").click(); });
    await act(async () => { button("Remove 3 for good").click(); });
    await flush();
    expect(mocks.emptyTrash).toHaveBeenCalledWith("p1");
    expect(container.textContent).toContain("Nothing here");
  });

  it("says kindly when a restore fails, and keeps the item", async () => {
    mocks.restoreItem.mockRejectedValue(new Error(""));
    await page();
    await act(async () => { (container.querySelector('[aria-label="Restore task Draft survey"]') as HTMLButtonElement).click(); });
    await flush();
    expect(container.querySelector("[role=alert]")!.textContent).toBe("We couldn't restore that. Try again in a moment.");
    expect(titles()).toContain("Draft survey");
  });

  it("only the project's managers can empty the trash", async () => {
    mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Intake Portal", can_manage: false } });
    await page();
    expect(button("Empty trash")).toBeUndefined();
    expect(button("Restore")).toBeTruthy();
  });
});

describe("Recently deleted projects", () => {
  it("appear only when there are some, and restore with one click", async () => {
    mocks.listDeletedProjects.mockResolvedValue({ projects: [{ id: "p9", name: "Old pilot", deleted_at: "2026-12-02T10:00:00Z" }] });
    await render("/next/projects", "/next/projects", <Projects />);
    expect(container.textContent).toContain("Recently deleted");
    expect(container.textContent).toContain("Deleted Dec 2, 2026");
    await act(async () => { (container.querySelector('[aria-label="Restore project Old pilot"]') as HTMLButtonElement).click(); });
    await flush();
    expect(mocks.restoreProject).toHaveBeenCalledWith("p9");
    expect(container.querySelector('[aria-label="Restore project Old pilot"]')).toBeNull();
    expect(mocks.getPortfolio).toHaveBeenCalledTimes(2);
  });

  it("stay out of sight when nothing was deleted or the list can't load", async () => {
    mocks.listDeletedProjects.mockRejectedValue(new Error("down"));
    await render("/next/projects", "/next/projects", <Projects />);
    expect(container.textContent).not.toContain("Recently deleted");
  });
});
