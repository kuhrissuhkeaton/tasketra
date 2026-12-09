// @vitest-environment jsdom
//
// Webhooks in the new design: the account's address (with Send a test) in
// Settings, and each project's on/off in Project settings. Replaces the
// classic Connections tab.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

const mocks = { getWebhookSettings: vi.fn(), setWebhookSettings: vi.fn(), testWebhook: vi.fn(), setProjectWebhookEnabled: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import { ProjectWebhookCard, WebhookCard } from "../next/pages/SettingsWebhook";
import { ToastProvider } from "../next/Toast";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
const HOOK = "https://hooks.zapier.com/abc";

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.getWebhookSettings.mockResolvedValue({ webhook_url: null });
  mocks.setWebhookSettings.mockImplementation(async (u: string) => ({ webhook_url: u || null }));
  mocks.testWebhook.mockResolvedValue({ delivered: true });
  mocks.setProjectWebhookEnabled.mockResolvedValue({ project: {} });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function show(el: React.ReactNode) {
  await act(async () => { root.render(<MemoryRouter><ToastProvider>{el}</ToastProvider></MemoryRouter>); });
  await flush();
}
const button = (t: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === t) as HTMLButtonElement | undefined;
const box = () => container.querySelector("#nx-webhook-url") as HTMLInputElement;
function type(value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(), value);
  box().dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Webhook in Settings", () => {
  it("explains itself honestly, with a labeled address box", async () => {
    await show(<WebhookCard />);
    expect(container.querySelector("label[for=nx-webhook-url]")!.textContent).toBe("Webhook address");
    expect(container.textContent).toContain("Zapier, Make or a Slack channel");
    expect(container.textContent).toContain("create an Incoming Webhook in Slack");
    expect(button("Send a test")).toBeUndefined();
  });

  it("asks for an address, saves it, then offers a test that reports back", async () => {
    await show(<WebhookCard />);
    await act(async () => { type("  "); });
    await act(async () => { (container.querySelector("form") as HTMLFormElement).requestSubmit(); });
    expect(container.querySelector("[role=alert]")!.textContent).toBe("Paste the address your other tool gave you.");
    expect(mocks.setWebhookSettings).not.toHaveBeenCalled();

    await act(async () => { type(` ${HOOK} `); });
    await act(async () => { button("Save address")!.click(); });
    await flush();
    expect(mocks.setWebhookSettings).toHaveBeenCalledWith(HOOK);
    expect(container.textContent).toContain("Webhook saved");

    await act(async () => { button("Send a test")!.click(); });
    await flush();
    expect(mocks.testWebhook).toHaveBeenCalled();
    expect(container.querySelector("[role=status] .nx-webhook-ok")!.textContent).toContain("Tasketra test: your webhook is working.");
  });

  it("passes on the server's kind message when a test doesn't arrive", async () => {
    mocks.getWebhookSettings.mockResolvedValue({ webhook_url: HOOK });
    mocks.testWebhook.mockResolvedValue({ delivered: false, error: "We couldn't reach that address within a few seconds. Check the address and try again." });
    await show(<WebhookCard />);
    expect(box().value).toBe(HOOK);
    await act(async () => { button("Send a test")!.click(); });
    await flush();
    expect(container.querySelector("[role=status] .nx-error")!.textContent).toBe("We couldn't reach that address within a few seconds. Check the address and try again.");
  });

  it("shows the server's reason when an address is refused", async () => {
    mocks.setWebhookSettings.mockRejectedValue(new Error("That doesn't look like a valid URL."));
    await show(<WebhookCard />);
    await act(async () => { type("not a url"); });
    await act(async () => { button("Save address")!.click(); });
    await flush();
    expect(container.querySelector("[role=alert]")!.textContent).toBe("That doesn't look like a valid URL.");
  });

  it("won't test an unsaved edit, and can remove the address", async () => {
    mocks.getWebhookSettings.mockResolvedValue({ webhook_url: HOOK });
    await show(<WebhookCard />);
    await act(async () => { type("https://hooks.zapier.com/other"); });
    expect(button("Send a test")!.disabled).toBe(true);
    expect(container.textContent).toContain("Save the new address before sending a test.");
    await act(async () => { button("Remove address")!.click(); });
    await flush();
    expect(mocks.setWebhookSettings).toHaveBeenCalledWith("");
    expect(button("Send a test")).toBeUndefined();
    expect(container.textContent).toContain("Webhook removed");
  });
});

describe("Webhook in Project settings", () => {
  const project = { id: "p1", name: "Intake Portal", webhook_enabled: false } as any;

  it("points the creator to Settings when there's no address yet", async () => {
    await show(<ProjectWebhookCard project={project} canSwitch onChanged={() => {}} />);
    expect(container.textContent).toContain("Off: nothing is being sent.");
    expect(container.querySelector("a")!.getAttribute("href")).toBe("/next/settings#nx-set-webhook-card");
    expect(button("Start sending")).toBeUndefined();
  });

  it("lets the creator start and stop sending", async () => {
    mocks.getWebhookSettings.mockResolvedValue({ webhook_url: HOOK });
    const onChanged = vi.fn();
    await show(<ProjectWebhookCard project={project} canSwitch onChanged={onChanged} />);
    await act(async () => { button("Start sending")!.click(); });
    await flush();
    expect(mocks.setProjectWebhookEnabled).toHaveBeenCalledWith("p1", true);
    expect(onChanged).toHaveBeenCalledWith(true);
    expect(container.textContent).toContain("Webhook on");
  });

  it("says so kindly when switching fails", async () => {
    mocks.getWebhookSettings.mockResolvedValue({ webhook_url: HOOK });
    mocks.setProjectWebhookEnabled.mockRejectedValue(new Error("x"));
    await show(<ProjectWebhookCard project={{ ...project, webhook_enabled: true }} canSwitch onChanged={() => {}} />);
    await act(async () => { button("Stop sending")!.click(); });
    await flush();
    expect(container.querySelector("[role=alert]")!.textContent).toBe("We couldn't change that. Nothing was changed. Try again in a moment.");
  });

  it("others see whether it's on, in words, and who can change it", async () => {
    await show(<ProjectWebhookCard project={{ ...project, webhook_enabled: true }} canSwitch={false} onChanged={() => {}} />);
    expect(container.textContent).toContain("On: changes are being sent.");
    expect(container.textContent).toContain("Only the person who created this project can change this.");
    expect(container.querySelector("button")).toBeNull();
    expect(mocks.getWebhookSettings).not.toHaveBeenCalled();
  });
});
