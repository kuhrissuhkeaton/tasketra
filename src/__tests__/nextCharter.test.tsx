// @vitest-environment jsdom
//
// The new app (src/next): a project's Charter (phase 1 of retiring the
// classic design), with the server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let currentUser: any;
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = {
  getProject: vi.fn(), getCharterApproval: vi.fn(), listDocuments: vi.fn(), updateProject: vi.fn(),
  requestCharterApproval: vi.fn(), deleteCharter: vi.fn(), uploadDocument: vi.fn(), documentDownloadUrl: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Charter from "../next/pages/Charter";
import { ToastProvider } from "../next/Toast";
import { approvalView, visibleSections, CHARTER_SECTIONS } from "../next/charter";
import { projectHref } from "../next/project";

const WRITTEN = { purpose: "Replace the paper intake forms.", objectives: "Cut wait times\nGo paperless", scope_in: "Intake and triage" };
const project = (o: any = {}) => ({ id: "p1", name: "Case system", size: "standard", owner_name: "Jordan Lee", can_manage: true, charter: WRITTEN, charter_original_document_id: null, ...o });
const approval = (o: any = {}) => ({ decisionId: "d1", status: "pending", publicToken: "tok", requestedAt: "2026-12-04T15:00:00Z", responderName: null, respondedAt: null, outdated: false, ...o });

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  currentUser = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
  mocks.getProject.mockResolvedValue({ project: project() });
  mocks.getCharterApproval.mockResolvedValue({ approval: null });
  mocks.listDocuments.mockResolvedValue({ documents: [], storage: {} });
  mocks.updateProject.mockImplementation(async (_id: string, patch: any) => ({ project: project({ charter: patch.charter ?? WRITTEN }) }));
  mocks.requestCharterApproval.mockResolvedValue({ approval: approval() });
  mocks.deleteCharter.mockResolvedValue({ ok: true });
  mocks.documentDownloadUrl.mockImplementation((id: string) => `/api/documents?id=${id}`);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function settle() { for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); }
async function render() {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/next/projects/p1/charter"]}><ToastProvider><Routes><Route path="/next/projects/:id/charter" element={<Charter />} /></Routes></ToastProvider></MemoryRouter>);
  });
  await settle();
}
const text = () => container.textContent ?? "";
const button = (match: string) => [...container.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").includes(match)) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await settle(); }
async function type(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}
async function submit(form: HTMLFormElement) { await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); await settle(); }

describe("charter helpers", () => {
  it("says where approval stands in words", () => {
    expect(approvalView(null)).toMatchObject({ label: "Not sent for approval", canSend: true });
    expect(approvalView(approval() as any)).toMatchObject({ label: "Waiting for your sponsor", canSend: false });
    expect(approvalView(approval({ outdated: true }) as any).detail).toContain("changed since you sent it");
    expect(approvalView(approval({ status: "approved", responderName: "Dana Reyes", respondedAt: "2026-12-06T15:00:00Z" }) as any))
      .toMatchObject({ label: "Approved by Dana Reyes", detail: "On Dec 6, 2026.", tone: "ok", canSend: false });
    expect(approvalView(approval({ status: "changes_requested", responderName: "Dana Reyes", respondedAt: "2026-12-06T15:00:00Z" }) as any))
      .toMatchObject({ label: "Dana Reyes asked for changes", canSend: true });
  });

  it("shows Light projects the five essentials plus anything already written", () => {
    expect(visibleSections("standard", {}, false)).toHaveLength(CHARTER_SECTIONS.length);
    expect(visibleSections("light", {}, false).map((s) => s.key)).toEqual(["purpose", "objectives", "scope_in", "scope_out", "sponsor"]);
    expect(visibleSections("light", { budget: "$40k" }, false).map((s) => s.key)).toContain("budget");
  });

  it("sends the Overview's charter step to the new page", () => {
    expect(projectHref("p1", "charter")).toBe("/next/projects/p1/charter");
  });
});

describe("Charter page", () => {
  it("reads as a document with approval, the four essentials and what is missing", async () => {
    await render();
    expect(text()).toContain("Replace the paper intake forms.");
    expect(text()).toContain("Sponsor: not named yet · Project manager: Jordan Lee");
    expect(text()).toContain("Not sent for approval");
    expect(text()).toContain("3 of 4 essentials written.");
    expect(text()).toContain("Sponsor: Missing");
    expect(text()).toContain("Purpose: Done");
  });

  it("edits one section at a time, with a label, help text and Cancel", async () => {
    await render();
    await click(button("Add sponsor"));
    const box = container.querySelector("#nx-charter-sponsor") as HTMLTextAreaElement;
    expect(container.querySelector('label[for="nx-charter-sponsor"]')!.textContent).toBe("Sponsor");
    expect(box.getAttribute("aria-describedby")).toBe("nx-charter-sponsor-help");
    // Other sections hide their Edit while one is open.
    expect(button("Edit purpose")).toBeUndefined();
    await type(box, "Dana Reyes");
    await submit(box.form!);
    expect(mocks.updateProject).toHaveBeenCalledWith("p1", { charter: { ...WRITTEN, sponsor: "Dana Reyes" } });
    expect(text()).toContain("Sponsor saved");
    expect(text()).toContain("Sponsor: Done");
  });

  it("sends the charter for approval, then shows it waiting with a link to copy", async () => {
    await render();
    await click(button("Send to sponsor for approval"));
    expect(mocks.requestCharterApproval).toHaveBeenCalledWith("p1");
    expect(text()).toContain("Waiting for your sponsor");
    expect(button("Copy the sponsor's link")).toBeDefined();
  });

  it("asks for the purpose before it can be sent", async () => {
    mocks.getProject.mockResolvedValue({ project: project({ charter: { sponsor: "Dana" } }) });
    await render();
    expect(button("Send to sponsor")).toBeUndefined();
    expect(text()).toContain("Write the purpose first");
  });

  it("offers three ways to start when there is no charter", async () => {
    mocks.getProject.mockResolvedValue({ project: project({ charter: {} }) });
    await render();
    expect(text()).toContain("No charter yet. Choose how to start");
    await click(button("Use the quick form"));
    const purpose = container.querySelector("#nx-quick-purpose") as HTMLTextAreaElement;
    expect(button("Save the charter").disabled).toBe(true);
    await type(purpose, "Why we are here");
    await submit(purpose.form!);
    expect(mocks.updateProject).toHaveBeenCalledWith("p1", { charter: { purpose: "Why we are here" } });
    expect(text()).toContain("Why we are here");
  });

  it("starting from the template opens the purpose for writing", async () => {
    mocks.getProject.mockResolvedValue({ project: project({ charter: {} }) });
    await render();
    await click(button("Start the charter"));
    expect(container.querySelector("#nx-charter-purpose")).not.toBeNull();
  });

  it("asks before deleting, and says a waiting request is withdrawn", async () => {
    mocks.getCharterApproval.mockResolvedValue({ approval: approval() });
    await render();
    await click(button("Delete the charter"));
    expect(text()).toContain("The approval request waiting with your sponsor is withdrawn.");
    expect(mocks.deleteCharter).not.toHaveBeenCalled();
    await click([...container.querySelectorAll(".nx-confirm button")].find((b) => b.textContent === "Delete the charter") as HTMLButtonElement);
    expect(mocks.deleteCharter).toHaveBeenCalledWith("p1");
    expect(text()).toContain("Charter moved to the Trash");
    expect(text()).toContain("Choose how to start");
  });

  it("shows the original file to download", async () => {
    mocks.getProject.mockResolvedValue({ project: project({ charter_original_document_id: "doc1" }) });
    mocks.listDocuments.mockResolvedValue({ documents: [{ id: "doc1", filename: "charter-signed.pdf" }], storage: {} });
    await render();
    expect(text()).toContain("charter-signed.pdf");
    expect(([...container.querySelectorAll("a")].find((a) => a.textContent === "Download") as HTMLAnchorElement).getAttribute("href")).toBe("/api/documents?id=doc1");
  });

  it("is read only for people who cannot manage the project, and while paused", async () => {
    mocks.getProject.mockResolvedValue({ project: project({ can_manage: false }) });
    await render();
    expect(text()).toContain("You can read the charter. The project's managers can change it.");
    expect(button("Edit purpose")).toBeUndefined();
    expect(button("Send to sponsor")).toBeUndefined();
    expect(button("Delete the charter")).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(container);
    mocks.getProject.mockResolvedValue({ project: project() });
    currentUser = { ...currentUser, plan: "paused" };
    await render();
    expect(button("Edit purpose")).toBeUndefined();
  });

  it("tells someone who cannot write it that none exists yet", async () => {
    mocks.getProject.mockResolvedValue({ project: project({ can_manage: false, charter: {} }) });
    await render();
    expect(text()).toContain("The project's managers write the charter.");
    expect(button("Start the charter")).toBeUndefined();
  });
});
