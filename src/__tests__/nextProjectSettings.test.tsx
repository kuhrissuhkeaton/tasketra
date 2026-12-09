// @vitest-environment jsdom
//
// Project settings in the new design: rename, remove the example data,
// and delete the project (with Undo, and Recently deleted as the way back).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const auth = vi.hoisted(() => ({ user: { id: "u1", email: "me@example.com", plan: "active", emailVerified: true } as any }));
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, loading: false, refresh: async () => {}, logout: async () => {} }),
}));

const mocks = {
  getProject: vi.fn(), updateProject: vi.fn(), getExampleDataStatus: vi.fn(), clearExampleData: vi.fn(),
  deleteProject: vi.fn(), restoreProject: vi.fn(), getPortfolio: vi.fn(), listDeletedProjects: vi.fn(), listUserTemplates: vi.fn(), getWebhookSettings: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import ProjectSettings, { exampleSummary } from "../next/pages/ProjectSettings";
import Projects from "../next/pages/Projects";
import { ToastProvider } from "../next/Toast";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

const COUNTS = { tasks: 8, roadmapItems: 2, issues: 1, risks: 2, assumptions: 0, dependencies: 0, stakeholders: 1, total: 14 };
const owner = { id: "p1", name: "Intake Portal", can_manage: true, is_owner: true };

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  auth.user = { id: "u1", email: "me@example.com", plan: "active", emailVerified: true };
  mocks.getProject.mockResolvedValue({ project: owner });
  mocks.updateProject.mockResolvedValue({ project: owner });
  mocks.getExampleDataStatus.mockResolvedValue({ hasExampleData: true, counts: COUNTS });
  mocks.clearExampleData.mockResolvedValue({ cleared: COUNTS });
  mocks.deleteProject.mockResolvedValue({ ok: true });
  mocks.restoreProject.mockResolvedValue({ project: owner });
  mocks.getPortfolio.mockResolvedValue({ projects: [] });
  mocks.listDeletedProjects.mockResolvedValue({ projects: [] });
  mocks.getWebhookSettings.mockResolvedValue({ webhook_url: null });
  mocks.listUserTemplates.mockResolvedValue({ templates: [] });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function page() {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/next/projects/p1/settings"]}>
        <ToastProvider>
          <Routes>
            <Route path="/next/projects/:id/settings" element={<ProjectSettings />} />
            <Route path="/next/projects" element={<Projects />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
  });
  await flush();
}
const button = (t: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === t) as HTMLButtonElement;
const nameBox = () => container.querySelector("#nx-ps-name") as HTMLInputElement;
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Project settings", () => {
  it("counts the example data in words", () => {
    expect(exampleSummary(COUNTS)).toBe("14 example items");
    expect(exampleSummary({ ...COUNTS, total: 1 })).toBe("1 example item");
  });

  it("renames the project, and asks for a name when the box is empty", async () => {
    await page();
    expect(container.querySelector("label[for=nx-ps-name]")!.textContent).toBe("Project name");
    expect(button("Save name").disabled).toBe(true);
    await act(async () => { type(nameBox(), "  "); });
    await act(async () => { button("Save name").click(); });
    expect(container.querySelector("[role=alert]")!.textContent).toBe("Give the project a name.");
    expect(mocks.updateProject).not.toHaveBeenCalled();
    await act(async () => { type(nameBox(), "Resident Intake Portal "); });
    await act(async () => { button("Save name").click(); });
    await flush();
    expect(mocks.updateProject).toHaveBeenCalledWith("p1", { name: "Resident Intake Portal" });
    expect(container.querySelector(".nx-crumb")!.textContent).toBe("Resident Intake Portal");
    expect(container.textContent).toContain("Project renamed");
  });

  it("removes the example data after one plain question", async () => {
    await page();
    expect(container.textContent).toContain("This project still has 14 example items");
    await act(async () => { button("Remove example data").click(); });
    expect(container.querySelector(".nx-confirm")!.textContent).toContain("Remove 14 example items? They'll wait in Deleted items if you change your mind.");
    await act(async () => { container.querySelector<HTMLButtonElement>(".nx-confirm .nx-btn-primary")!.click(); });
    await flush();
    expect(mocks.clearExampleData).toHaveBeenCalledWith("p1");
    expect(container.textContent).not.toContain("This project still has");
    expect(container.textContent).toContain("Example data removed");
  });

  it("shows no example-data card once it's gone", async () => {
    mocks.getExampleDataStatus.mockResolvedValue({ hasExampleData: false, counts: { ...COUNTS, total: 0 } });
    await page();
    expect(container.textContent).not.toContain("Example data");
  });

  it("asks before deleting; Cancel changes nothing", async () => {
    await page();
    await act(async () => { button("Delete project").click(); });
    expect(container.querySelector(".nx-confirm")!.textContent).toContain("Delete “Intake Portal” for everyone?");
    await act(async () => { button("Cancel").click(); });
    expect(mocks.deleteProject).not.toHaveBeenCalled();
  });

  it("deletes, goes back to Projects, and Undo brings the project back", async () => {
    await page();
    await act(async () => { button("Delete project").click(); });
    await act(async () => { container.querySelector<HTMLButtonElement>(".nx-confirm .nx-btn-danger")!.click(); });
    await flush();
    expect(mocks.deleteProject).toHaveBeenCalledWith("p1");
    expect(container.querySelector("h1")!.textContent).toBe("Projects");
    expect(container.textContent).toContain("Project deleted");
    expect(mocks.getPortfolio).toHaveBeenCalledTimes(1);
    await act(async () => { button("Undo").click(); });
    await flush();
    expect(mocks.restoreProject).toHaveBeenCalledWith("p1");
    expect(mocks.getPortfolio).toHaveBeenCalledTimes(2);
    expect(mocks.listDeletedProjects).toHaveBeenCalledTimes(2);
  });

  it("keeps the project and says so kindly when a delete fails", async () => {
    mocks.deleteProject.mockRejectedValue(new Error(""));
    await page();
    await act(async () => { button("Delete project").click(); });
    await act(async () => { container.querySelector<HTMLButtonElement>(".nx-confirm .nx-btn-danger")!.click(); });
    await flush();
    expect(container.querySelector("h1")!.textContent).toBe("Project settings");
    expect(container.querySelector("[role=alert]")!.textContent).toBe("We couldn't delete it. Nothing was changed. Try again in a moment.");
  });

  it("a manager who didn't create the project can rename it but not delete it", async () => {
    mocks.getProject.mockResolvedValue({ project: { ...owner, is_owner: false } });
    await page();
    expect(nameBox()).toBeTruthy();
    expect(button("Delete project")).toBeUndefined();
    expect(button("Remove example data")).toBeUndefined();
    expect(container.textContent).toContain("Only the person who created this project can delete it.");
  });

  it("others see the name only, and a paused account changes nothing", async () => {
    mocks.getProject.mockResolvedValue({ project: { ...owner, can_manage: false, is_owner: false } });
    await page();
    expect(nameBox()).toBeNull();
    expect(container.textContent).toContain("The project's managers can rename it.");
    await act(async () => root.unmount());
    root = createRoot(container);
    mocks.getProject.mockResolvedValue({ project: owner });
    auth.user = { ...auth.user, plan: "paused" };
    await page();
    expect(nameBox()).toBeNull();
    expect(button("Delete project")).toBeUndefined();
  });
});
