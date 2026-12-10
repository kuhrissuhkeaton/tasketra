// @vitest-environment jsdom
//
// Keyboard behaviour of the confirm dialog: Escape closes it, focus goes back
// to the button that opened it, and it is announced as an alert dialog with
// Cancel (not the destructive button) focused first.
import { describe, it, expect, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { ConfirmProvider, useConfirm } from "../components/ConfirmDialog";

let root: Root | null = null;
let host: HTMLElement | null = null;

function mount(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function press(key: string) {
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

describe("ConfirmDialog", () => {
  function Demo({ onResult }: { onResult: (v: boolean) => void }) {
    const confirm = useConfirm();
    return (
      <button id="opener" type="button" onClick={async () => onResult(await confirm("Delete it?"))}>
        open
      </button>
    );
  }

  it("is an alertdialog, focuses Cancel, and Escape cancels and returns focus", async () => {
    let result: boolean | null = null;
    mount(
      <ConfirmProvider>
        <Demo onResult={(v) => (result = v)} />
      </ConfirmProvider>,
    );
    const opener = document.getElementById("opener") as HTMLButtonElement;
    opener.focus();
    await act(async () => opener.click());
    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement?.textContent).toBe("Cancel");
    await act(async () => press("Escape"));
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(result).toBe(false);
    expect(document.activeElement).toBe(opener);
  });
});
