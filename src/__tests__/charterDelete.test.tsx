// @vitest-environment jsdom
//
// v228.1 CharterTab delete: a written charter can be deleted from the
// danger zone at the foot of the tab. It goes to the project's Trash
// (restorable), the confirm says so plainly, and a pending sponsor
// request is called out as withdrawn before it happens.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

const m = vi.hoisted(() => ({
  getCharterApproval: vi.fn(),
  updateProject: vi.fn(),
  listDocuments: vi.fn(),
  uploadDocument: vi.fn(),
  deleteCharter: vi.fn(),
}));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, ...m } };
});

import { CharterTab } from "../components/CharterTab";
import { ConfirmProvider } from "../components/ConfirmDialog";
import type { Charter } from "../lib/charter";
import { useState } from "react";

// Mirrors ProjectHome's wiring: the saved charter feeds back in as the
// prop, so a delete that saves {} really does bring the doors back.
const h = vi.hoisted(() => ({ onSaved: vi.fn() }));

function Harness({ initial, isOwner }: { initial: Charter; isOwner: boolean }) {
  const [charter, setCharter] = useState<Charter>(initial);
  const [originalId, setOriginalId] = useState<string | null>(null);
  return (
    <ConfirmProvider>
      <CharterTab
        projectId="p1"
        projectName="Portal Launch"
        charter={charter}
        isOwner={isOwner}
        size="full"
        showAll
        okrsVisible={false}
        pmName="Karissa Keaton"
        charterOriginalDocumentId={originalId}
        onSaved={(c) => {
          h.onSaved(c);
          setCharter(c);
        }}
        onOriginalChange={setOriginalId}
        onOpenTab={vi.fn()}
      />
    </ConfirmProvider>
  );
}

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
  m.deleteCharter.mockReset();
  h.onSaved.mockReset();
  m.getCharterApproval.mockResolvedValue({ approval: null });
  m.updateProject.mockResolvedValue({ project: { charter: {} } });
  m.listDocuments.mockResolvedValue({ documents: [], storage: { usedBytes: 0, capBytes: 1 } });
  m.deleteCharter.mockResolvedValue({ ok: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(charter: Charter, opts: { isOwner?: boolean } = {}) {
  await act(async () => {
    root.render(<Harness initial={charter} isOwner={opts.isOwner ?? true} />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
  return { onSaved: h.onSaved };
}

const buttonByText = (text: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement;
const confirmButton = () =>
  container.querySelector(".confirm-actions .btn-danger") as HTMLButtonElement;
const cancelButton = () =>
  [...container.querySelectorAll(".confirm-actions button")].find((b) => b.textContent === "Cancel") as HTMLButtonElement;

describe("CharterTab delete charter (v228.1)", () => {
  it("the owner of a written charter sees the danger zone", async () => {
    await mount({ purpose: "Why" });
    const zone = container.querySelector(".danger-zone");
    expect(zone).not.toBeNull();
    expect(zone!.textContent).toContain("Danger zone");
    expect(zone!.textContent).toContain("Trash");
    expect(zone!.textContent).toContain("restore it from the Trash tab");
    expect(buttonByText("Delete charter")).not.toBeUndefined();
  });

  it("non-owners have no delete", async () => {
    await mount({ purpose: "Why" }, { isOwner: false });
    expect(container.querySelector(".danger-zone")).toBeNull();
  });

  it("the empty doors state has no delete", async () => {
    await mount({});
    expect(container.querySelector(".danger-zone")).toBeNull();
  });

  it("cancelling the confirm deletes nothing", async () => {
    await mount({ purpose: "Why" });
    await act(async () => buttonByText("Delete charter").click());
    expect(container.querySelector(".confirm-card")?.textContent).toContain("goes to the Trash");
    await act(async () => cancelButton().click());
    expect(m.deleteCharter).not.toHaveBeenCalled();
    expect(container.querySelector(".charter-doc")).not.toBeNull();
  });

  it("confirming deletes the charter and returns to the three doors", async () => {
    const { onSaved } = await mount({ purpose: "Why", sponsor: "Dana" });
    await act(async () => buttonByText("Delete charter").click());
    await act(async () => confirmButton().click());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(m.deleteCharter).toHaveBeenCalledWith("p1");
    expect(onSaved).toHaveBeenCalledWith({});
    expect(container.textContent).toContain("No charter yet");
    expect(container.querySelector(".charter-doors")).not.toBeNull();
  });

  it("a pending sponsor request is called out as withdrawn, in the zone and the confirm", async () => {
    m.getCharterApproval.mockResolvedValue({
      approval: {
        decisionId: "d1", status: "pending", publicToken: "tok", requestedAt: "2026-12-07T00:00:00Z",
        responderName: null, respondedAt: null, outdated: false,
      },
    });
    await mount({ purpose: "Why" });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(container.querySelector(".danger-zone")!.textContent).toContain("pending approval request is withdrawn");
    await act(async () => buttonByText("Delete charter").click());
    expect(container.querySelector(".confirm-card")?.textContent).toContain("withdrawn");
    expect(container.querySelector(".confirm-card")?.textContent).toContain("you'll need to ask again");
  });

  it("a failed delete is reported and the document stays", async () => {
    m.deleteCharter.mockRejectedValue(new Error("There's no charter to delete."));
    await mount({ purpose: "Why" });
    await act(async () => buttonByText("Delete charter").click());
    await act(async () => confirmButton().click());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(container.querySelector(".danger-zone")!.textContent).toContain("There's no charter to delete.");
    expect(container.querySelector(".charter-doc")).not.toBeNull();
  });
});
