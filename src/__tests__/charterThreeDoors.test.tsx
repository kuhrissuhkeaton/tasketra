// @vitest-environment jsdom
//
// v228 CharterTab three doors: an empty charter offers the template
// document, an upload, or the quick form — and every door lands on the
// same charter document (header block + headed sections + side panels).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

const m = vi.hoisted(() => ({
  getCharterApproval: vi.fn(),
  updateProject: vi.fn(),
  listDocuments: vi.fn(),
  uploadDocument: vi.fn(),
}));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, ...m } };
});

import { CharterTab } from "../components/CharterTab";
import { ConfirmProvider } from "../components/ConfirmDialog";
import type { Charter } from "../lib/charter";
import type { ProjectDocument } from "../lib/api";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  m.getCharterApproval.mockReset();
  m.updateProject.mockReset();
  m.listDocuments.mockReset();
  m.uploadDocument.mockReset();
  m.getCharterApproval.mockResolvedValue({ approval: null });
  m.updateProject.mockResolvedValue({ project: { charter: {} } });
  m.listDocuments.mockResolvedValue({ documents: [], storage: { usedBytes: 0, capBytes: 1 } });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const PDF_DOC: ProjectDocument = {
  id: "doc-pdf", filename: "Portal-Charter-signed.pdf", mime_type: "application/pdf",
  size_bytes: 1234, created_at: "2026-12-07T00:00:00Z", previewable: true,
};
const DOCX_DOC: ProjectDocument = {
  id: "doc-docx", filename: "Charter.docx", mime_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  size_bytes: 999, created_at: "2026-12-07T00:00:00Z", previewable: false,
};

async function mount(charter: Charter, opts: { isOwner?: boolean; pmName?: string | null; originalId?: string | null } = {}) {
  const onOriginalChange = vi.fn();
  await act(async () => {
    root.render(
      <ConfirmProvider>
        <CharterTab
          projectId="p1"
          projectName="Portal Launch"
          charter={charter}
          isOwner={opts.isOwner ?? true}
          size="full"
          showAll
          okrsVisible={false}
          pmName={opts.pmName ?? "Karissa Keaton"}
          charterOriginalDocumentId={opts.originalId ?? null}
          onSaved={vi.fn()}
          onOriginalChange={onOriginalChange}
          onOpenTab={vi.fn()}
        />
      </ConfirmProvider>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
  return { onOriginalChange };
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement, v: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const buttonByText = (text: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement;
const buttonByLabel = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label) as HTMLButtonElement;

describe("CharterTab three doors (v228)", () => {
  it("an empty charter shows the three doors, copy as approved", async () => {
    await mount({});
    const text = container.textContent ?? "";
    expect(text).toContain("No charter yet");
    expect(text).toContain("Start from the template");
    expect(text).toContain("Upload your charter");
    expect(text).toContain("Quick form");
    expect(text).toContain("Whichever door you choose, you can switch later — the charter is one thing, not three.");
    expect(container.querySelector(".charter-doors")?.children.length).toBe(3);
    expect(container.querySelector(".charter-doc")).toBeNull();
  });

  it("non-owners see the doors described, not offered", async () => {
    await mount({}, { isOwner: false });
    expect(container.textContent).toContain("No charter yet");
    expect(buttonByText("Start the charter")).toBeUndefined();
    expect(buttonByText("Use the form")).toBeUndefined();
  });

  it("the template door opens the document: header block, sections, checklist", async () => {
    await mount({});
    await act(async () => buttonByText("Start the charter").click());
    expect(container.querySelector(".charter-doc")).not.toBeNull();
    expect(container.textContent).toContain("Project charter — Portal Launch");
    for (const label of ["Sponsor", "Approval", "Summary budget", "Summary timeline", "Project manager", "Success looks like"]) {
      expect(container.textContent).toContain(label);
    }
    for (const section of ["Purpose", "Objectives", "In scope", "Out of scope", "High-level risks", "Exit criteria"]) {
      expect([...container.querySelectorAll(".charter-section-head h3")].map((h) => h.textContent)).toContain(section);
    }
    const items = [...container.querySelectorAll(".charter-checklist li")];
    expect(items.map((li) => li.textContent)).toEqual([
      "Purpose and objectives", "Scope, in and out", "Sponsor and PM authority", "High-level risks", "Exit criteria",
    ]);
    expect(items.every((li) => li.classList.contains("charter-checklist-todo"))).toBe(true);
    expect(container.textContent).toContain("Guidance, never a gate.");
  });

  it("a fully populated charter renders losslessly: every field's content is on the page", async () => {
    const full: Charter = {
      purpose: "Give residents one place for routine requests.",
      objectives: "Launch by June\nMove ten request types online",
      scope_in: "Portal, staff queue, SSO",
      scope_out: "Permitting system replacement",
      sponsor: "Dana Whitfield, VP Digital Services",
      budget: "$467,500 + $42,500 reserve",
      timeline: "Dec 2026 – Jun 2027",
      success: "40% of routine requests handled without staff help",
      pm_authority: "Approve spend to $10,000",
      risks: "SSO approval timing sits with central IT",
      exit_criteria: "Portal live for all residents, old forms retired",
    };
    await mount(full);
    const text = container.textContent ?? "";
    for (const v of Object.values(full)) {
      for (const line of v.split("\n")) expect(text).toContain(line);
    }
    // The PM header pairs the owner's name with the authority text.
    expect(text).toContain("Karissa Keaton — Approve spend to $10,000");
    // Everything covered: no checklist item is left open.
    expect(container.querySelectorAll(".charter-checklist li.charter-checklist-todo").length).toBe(0);
  });

  it("a header field can be cleared back to empty", async () => {
    await mount({ purpose: "Why", sponsor: "Sam" });
    await act(async () => buttonByLabel("Edit Sponsor").click());
    const input = container.querySelector("#charter-sponsor") as HTMLInputElement;
    expect(input.value).toBe("Sam");
    await act(async () => setValue(input, ""));
    await act(async () => buttonByText("Save").click());
    expect(m.updateProject).toHaveBeenCalledWith("p1", { charter: { purpose: "Why" } });
  });

  it("the quick form door writes the same record, PMBOK fields included", async () => {
    await mount({});
    await act(async () => buttonByText("Use the form").click());
    expect(container.querySelector("#charter-purpose")).not.toBeNull();
    expect(container.querySelector("#charter-pm-authority")).not.toBeNull();
    expect(container.querySelector("#charter-risks")).not.toBeNull();
    expect(container.querySelector("#charter-exit-criteria")).not.toBeNull();
    const purpose = container.querySelector("#charter-purpose") as HTMLTextAreaElement;
    await act(async () => setValue(purpose, "Written through the form"));
    const authority = container.querySelector("#charter-pm-authority") as HTMLInputElement;
    await act(async () => setValue(authority, "Approve spend to $5,000"));
    await act(async () => buttonByText("Save charter").click());
    expect(m.updateProject).toHaveBeenCalledWith("p1", {
      charter: { purpose: "Written through the form", pm_authority: "Approve spend to $5,000" },
    });
    // Saving through the form lands on the document.
    expect(container.querySelector(".charter-doc")).not.toBeNull();
  });

  it("the upload door: a PDF becomes the copy of record and reads in place", async () => {
    m.uploadDocument.mockResolvedValue({ document: PDF_DOC });
    const { onOriginalChange } = await mount({});
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["%PDF"], "Portal-Charter-signed.pdf", { type: "application/pdf" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(m.uploadDocument).toHaveBeenCalledWith("p1", file);
    expect(m.updateProject).toHaveBeenCalledWith("p1", { charterOriginalDocumentId: "doc-pdf" });
    expect(onOriginalChange).toHaveBeenCalledWith("doc-pdf");
    expect(container.querySelector(".charter-doc")).not.toBeNull();
    expect(container.textContent).toContain("Original file kept:");
    expect(container.textContent).toContain("Portal-Charter-signed.pdf");
    const frame = container.querySelector(".charter-pdf iframe") as HTMLIFrameElement;
    expect(frame).not.toBeNull();
    expect(frame.getAttribute("src")).toContain("doc-pdf");
  });

  it("the upload door refuses other file types plainly and changes nothing", async () => {
    await mount({});
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["x"], "notes.txt", { type: "text/plain" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(m.uploadDocument).not.toHaveBeenCalled();
    expect(container.textContent).toContain("That file type can't be a charter original — bring a Word (.docx) or PDF file.");
    expect(container.querySelector(".charter-doors")).not.toBeNull();
  });

  it("a failed upload is reported plainly and the doors stay up", async () => {
    m.uploadDocument.mockRejectedValue(new Error("Files are limited to 5MB."));
    await mount({});
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["x"], "big.pdf", { type: "application/pdf" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(container.textContent).toContain("Files are limited to 5MB.");
    expect(container.querySelector(".charter-doors")).not.toBeNull();
    expect(container.querySelector(".charter-doc")).toBeNull();
  });

  it("a DOCX original shows as a download chip at the foot, no reader", async () => {
    m.listDocuments.mockResolvedValue({ documents: [DOCX_DOC], storage: { usedBytes: 0, capBytes: 1 } });
    await mount({ purpose: "Why" }, { originalId: "doc-docx" });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(container.textContent).toContain("Original file kept:");
    expect(container.textContent).toContain("Charter.docx");
    expect(container.textContent).toContain("Download");
    expect(container.querySelector(".charter-pdf iframe")).toBeNull();
  });
});
