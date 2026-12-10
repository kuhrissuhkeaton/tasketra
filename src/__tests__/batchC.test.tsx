// @vitest-environment jsdom
//
// Batch C: labelled confirm button, email-friendly wrapping, modal scroll lock,
// and the row-action pattern (a visible first action plus a "..." menu for Delete).
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { ConfirmProvider, useConfirm } from "../components/ConfirmDialog";
import { Modal } from "../components/Modal";
import { breakable } from "../lib/breakable";

let host: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.removeAttribute("style"); });
function mount(node: React.ReactNode) {
  host = document.createElement("div"); document.body.appendChild(host);
  root = createRoot(host); act(() => root.render(node));
}

function Asker({ label }: { label?: string }) {
  const confirm = useConfirm();
  return <button id="ask" onClick={() => { void confirm("Sure?", label); }}>ask</button>;
}

describe("ConfirmDialog button label", () => {
  it("defaults to Confirm and takes a specific label", () => {
    mount(<ConfirmProvider><Asker /></ConfirmProvider>);
    act(() => host.querySelector<HTMLButtonElement>("#ask")!.click());
    expect(document.querySelector(".confirm-actions .btn-danger")!.textContent).toBe("Confirm");
    act(() => root.unmount()); host.remove();
    mount(<ConfirmProvider><Asker label="Delete" /></ConfirmProvider>);
    act(() => host.querySelector<HTMLButtonElement>("#ask")!.click());
    expect(document.querySelector(".confirm-actions .btn-danger")!.textContent).toBe("Delete");
    expect(document.querySelector(".confirm-actions .btn-ghost")!.textContent).toBe("Cancel");
  });
});

describe("breakable()", () => {
  const render = (s: string) => { mount(<span>{breakable(s)}</span>); return host.querySelector("span")!; };
  it("keeps the text identical and adds break hints to emails and dotted names", () => {
    const e = render("first.last@example-company.com");
    expect(e.textContent).toBe("first.last@example-company.com");
    expect(e.querySelectorAll("wbr").length).toBeGreaterThan(2);
  });
  it("leaves names with spaces and plain words alone", () => {
    expect(render("Alex Rivera").querySelectorAll("wbr").length).toBe(0);
    act(() => root.unmount()); host.remove();
    expect(render("Maya").querySelectorAll("wbr").length).toBe(0);
  });
});

describe("Modal scroll lock", () => {
  it("locks page scroll while open and restores it on close", () => {
    document.body.style.overflow = "auto";
    mount(<Modal title="New project" onClose={() => {}}><p>hi</p></Modal>);
    expect(document.body.style.overflow).toBe("hidden");
    act(() => root.unmount());
    expect(document.body.style.overflow).toBe("auto");
    host.remove();
    root = createRoot(document.createElement("div"));
  });
});
