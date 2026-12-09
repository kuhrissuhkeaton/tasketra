// @vitest-environment jsdom
//
// Templates in Project settings (new design): save this project as a
// template, add a template to it with a preview first, and delete your own
// templates. Replaces the classic "Save as a template" and "Add from a
// template" drawers.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const auth = vi.hoisted(() => ({ user: { id: "u1", email: "me@example.com", plan: "active", emailVerified: true } as any }));
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, loading: false, refresh: async () => {}, logout: async () => {} }),
}));

const mocks = {
  getProject: vi.fn(), getExampleDataStatus: vi.fn(), listUserTemplates: vi.fn(), getWebhookSettings: vi.fn(), previewUserTemplate: vi.fn(),
  saveUserTemplate: vi.fn(), deleteUserTemplate: vi.fn(), applyTemplateToProject: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import ProjectSettings from "../next/pages/ProjectSettings";
import { planInWords, savedCountsInWords } from "../next/pages/ProjectTemplatesCard";
import { ToastProvider } from "../next/Toast";
import { PROJECT_TEMPLATES } from "../lib/projectTemplates";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

const owner = { id: "p1", name: "Intake Portal", can_manage: true, is_owner: true };
const COUNTS = { phases: 3, milestones: 0, tasks: 12, risks: 2, stakeholders: 0, assumptions: 1 };
const MINE = { id: "custom:t1", name: "Portal launch", description: null, summary: "3 phases, 12 tasks", counts: COUNTS, created_at: "2026-12-01" };
const cat = (add: string[], skip: string[] = []) => ({ add, skip });
const PLAN = {
  phases: cat(["Plan", "Build"]), milestones: cat([]), tasks: cat(["Kickoff", "Draft", "Review"], ["Launch"]),
  risks: cat([]), assumptions: cat([]), stakeholders: cat(["Sponsor"]), totalToAdd: 6,
};

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  auth.user = { id: "u1", email: "me@example.com", plan: "active", emailVerified: true };
  mocks.getProject.mockResolvedValue({ project: owner });
  mocks.getExampleDataStatus.mockResolvedValue({ hasExampleData: false, counts: { total: 0 } });
  mocks.getWebhookSettings.mockResolvedValue({ webhook_url: null });
  mocks.listUserTemplates.mockResolvedValue({ templates: [MINE] });
  mocks.previewUserTemplate.mockResolvedValue({ counts: COUNTS, summary: "", truncated: false, empty: false, suggestedName: "Intake Portal template" });
  mocks.saveUserTemplate.mockResolvedValue({ template: { ...MINE, id: "custom:t2", name: "Intake kit" }, truncated: false });
  mocks.deleteUserTemplate.mockResolvedValue({ ok: true });
  mocks.applyTemplateToProject.mockResolvedValue({ summary: PLAN, applied: false });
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
          <Routes><Route path="/next/projects/:id/settings" element={<ProjectSettings />} /></Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
  });
  await flush();
}
const button = (t: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === t) as HTMLButtonElement;
function setValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

describe("Templates in Project settings", () => {
  it("puts counts into plain words", () => {
    expect(savedCountsInWords(COUNTS)).toBe("3 phases, 12 tasks, 2 risks and 1 assumption");
    expect(savedCountsInWords({ ...COUNTS, phases: 0, risks: 0, assumptions: 0, tasks: 1 })).toBe("1 task");
    expect(planInWords(PLAN as any)).toEqual({ adds: "2 phases, 3 tasks and 1 stakeholder role", skips: 1 });
  });

  it("is where old links to the classic Templates tab now land", async () => {
    await page();
    expect(container.querySelector("#nx-ps-tpl-card")).not.toBeNull();
  });

  it("saves this project as a template, after showing what it keeps", async () => {
    await page();
    await act(async () => { button("Save as a template").click(); });
    await flush();
    expect(mocks.previewUserTemplate).toHaveBeenCalledWith("p1");
    expect(container.textContent).toContain("This saves 3 phases, 12 tasks, 2 risks and 1 assumption.");
    const nameBox = container.querySelector("#nx-ptpl-name") as HTMLInputElement;
    expect(container.querySelector("label[for=nx-ptpl-name]")!.textContent).toBe("Template name");
    expect(nameBox.value).toBe("Intake Portal template");
    await act(async () => { setValue(nameBox, "Intake kit "); });
    await act(async () => { button("Save template").click(); });
    await flush();
    expect(mocks.saveUserTemplate).toHaveBeenCalledWith("p1", "Intake kit", "");
    expect(container.textContent).toContain("Template saved");
    expect(container.textContent).toContain("Your templates (2)");
  });

  it("asks for a name and won't save an empty project", async () => {
    await page();
    await act(async () => { button("Save as a template").click(); });
    await flush();
    await act(async () => { setValue(container.querySelector("#nx-ptpl-name") as HTMLInputElement, "  "); });
    await act(async () => { button("Save template").click(); });
    expect(container.querySelector("[role=alert]")!.textContent).toBe("Give the template a name.");
    expect(mocks.saveUserTemplate).not.toHaveBeenCalled();

    await act(async () => root.unmount());
    root = createRoot(container);
    mocks.previewUserTemplate.mockResolvedValue({ counts: COUNTS, summary: "", truncated: false, empty: true, suggestedName: "x" });
    await page();
    await act(async () => { button("Save as a template").click(); });
    await flush();
    expect(container.textContent).toContain("There's nothing to save yet.");
    expect(button("Save template").disabled).toBe(true);
  });

  it("previews a template before adding it, then adds it", async () => {
    await page();
    const pick = container.querySelector("#nx-ptpl-pick") as HTMLSelectElement;
    expect(container.querySelector("label[for=nx-ptpl-pick]")!.textContent).toBe("Template");
    expect(pick.querySelector("optgroup")!.getAttribute("label")).toBe("Your templates");
    await act(async () => { setValue(pick, PROJECT_TEMPLATES[0].id); });
    await flush();
    expect(mocks.applyTemplateToProject).toHaveBeenCalledWith("p1", PROJECT_TEMPLATES[0].id, true);
    expect(container.textContent).toContain("This adds 2 phases, 3 tasks and 1 stakeholder role. 1 item already here will be skipped.");
    mocks.applyTemplateToProject.mockResolvedValue({ summary: PLAN, applied: true });
    await act(async () => { button("Add 6 items").click(); });
    await flush();
    expect(mocks.applyTemplateToProject).toHaveBeenLastCalledWith("p1", PROJECT_TEMPLATES[0].id, false);
    expect(container.textContent).toContain("Template added");
    expect(container.textContent).toContain("6 items added to this project.");
  });

  it("says so when there's nothing new to add", async () => {
    mocks.applyTemplateToProject.mockResolvedValue({ summary: { ...PLAN, totalToAdd: 0 }, applied: false });
    await page();
    await act(async () => { setValue(container.querySelector("#nx-ptpl-pick") as HTMLSelectElement, "custom:t1"); });
    await flush();
    expect(container.textContent).toContain("This project already has everything in that template");
    expect([...container.querySelectorAll("button")].some((b) => b.textContent?.startsWith("Add "))).toBe(false);
  });

  it("deletes one of your templates after asking", async () => {
    await page();
    await act(async () => { (container.querySelector("button[aria-label='Delete Portal launch']") as HTMLButtonElement).click(); });
    expect(container.querySelector(".nx-ptpl-list .nx-confirm")!.textContent).toContain("Delete your template “Portal launch”? Projects you already made from it stay as they are.");
    await act(async () => { button("Delete template").click(); });
    await flush();
    expect(mocks.deleteUserTemplate).toHaveBeenCalledWith("custom:t1");
    expect(container.textContent).not.toContain("Your templates (");
    expect(container.textContent).toContain("Template deleted");
  });

  it("only the project's managers see it, and not while paused", async () => {
    mocks.getProject.mockResolvedValue({ project: { ...owner, can_manage: false, is_owner: false } });
    await page();
    expect(container.textContent).not.toContain("Save as a template");
    await act(async () => root.unmount());
    root = createRoot(container);
    mocks.getProject.mockResolvedValue({ project: owner });
    auth.user = { ...auth.user, plan: "paused" };
    await page();
    expect(container.textContent).not.toContain("Save as a template");
  });
});
