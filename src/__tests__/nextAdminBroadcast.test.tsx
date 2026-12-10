// @vitest-environment jsdom
//
// The "Email founding members" admin page (new look v256): test send, confirm,
// batched send with progress, the repeat check, and retry.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "a", email: "admin@example.com", isAdmin: true }, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const calls = { overview: vi.fn(), test: vi.fn(), send: vi.fn(), cont: vi.fn() };
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      adminBroadcastOverview: () => calls.overview(),
      adminBroadcastTest: (s: string, b: string) => calls.test(s, b),
      adminBroadcastSend: (s: string, b: string, h: boolean, f: boolean) => calls.send(s, b, h, f),
      adminBroadcastContinue: (id: string, r: boolean) => calls.cont(id, r),
    },
  };
});

import AdminBroadcast from "../next/pages/AdminBroadcast";
import { ApiError } from "../lib/api";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  Object.values(calls).forEach((c) => c.mockReset());
  calls.overview.mockResolvedValue({ audience: 12, recent: [] });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const button = (t: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(t)) as HTMLButtonElement;
const dialogButton = (t: string) => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === t) as HTMLButtonElement;
const render = async () => { await act(async () => { root.render(<MemoryRouter><AdminBroadcast /></MemoryRouter>); }); await flush(); };
const prog = (o: Partial<{ id: string; subject: string; sent: number; pending: number; failed: number }>) => ({ id: "b1", subject: "S", created_at: "2026-10-05T00:00:00Z", total: 12, sent: 0, failed: 0, pending: 12, ...o });

describe("AdminBroadcast page", () => {
  it("shows the audience size and the drafted message", async () => {
    await render();
    expect(container.textContent).toContain("12");
    expect((container.querySelector("#broadcast-subject") as HTMLInputElement).value).toContain("first 100");
    expect((container.querySelector("#broadcast-body") as HTMLTextAreaElement).value).toContain("{first_name}");
  });

  it("sends a test to the admin", async () => {
    calls.test.mockResolvedValue({ ok: true, sentTo: "admin@example.com" });
    await render();
    await act(async () => { button("Send a test").click(); });
    await flush();
    expect(calls.test).toHaveBeenCalled();
    expect(container.textContent).toContain("Test sent to admin@example.com");
  });

  it("asks first, names the subject and count, and Not yet sends nothing", async () => {
    await render();
    await act(async () => { button("Send to 12").click(); });
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Send "Thank you for being one of the first 100" to 12 founding members now?');
    expect(dialog.textContent).toContain("This can't be undone.");
    expect(document.activeElement?.textContent).toBe("Not yet"); // the safe choice has focus
    await act(async () => { dialogButton("Not yet").click(); });
    await flush();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(calls.send).not.toHaveBeenCalled();
  });

  it("keeps sending batches until none are pending and reports the result", async () => {
    calls.send.mockResolvedValue({ progress: prog({ sent: 8, pending: 4 }), rateLimited: false });
    calls.cont.mockResolvedValue({ progress: prog({ sent: 12, pending: 0 }), rateLimited: false });
    await render();
    await act(async () => { button("Send to 12").click(); });
    await act(async () => { dialogButton("Send").click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
    await flush();
    expect(calls.send).toHaveBeenCalledWith(expect.any(String), expect.any(String), true, false);
    expect(calls.cont).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Sent to 12 founding members");
  });

  it("a repeat of the same message within a day asks again before sending", async () => {
    calls.send.mockRejectedValueOnce(new ApiError("This exact message was already sent in the last 24 hours.", 409));
    calls.send.mockResolvedValueOnce({ progress: prog({ sent: 12, pending: 0 }), rateLimited: false });
    await render();
    await act(async () => { button("Send to 12").click(); });
    await act(async () => { dialogButton("Send").click(); });
    await flush();
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("already sent in the last 24 hours. Send it again anyway?");
    await act(async () => { dialogButton("Send again").click(); });
    await flush();
    expect(calls.send).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), true, true);
    expect(container.textContent).toContain("Sent to 12 founding members");
  });

  it("lists past sends and retries the failed ones", async () => {
    calls.overview.mockResolvedValue({ audience: 12, recent: [prog({ id: "b9", subject: "Hello", sent: 10, failed: 2, pending: 0 })] });
    calls.cont.mockResolvedValue({ progress: prog({ id: "b9", sent: 12, failed: 0, pending: 0 }), rateLimited: false });
    await render();
    expect(container.textContent).toContain("10 of 12 sent, 2 failed");
    await act(async () => { button("Retry failed").click(); });
    await flush();
    expect(calls.cont).toHaveBeenCalledWith("b9", true);
    expect(container.textContent).toContain("Everyone has it now.");
  });

  it("uses the new look with labelled fields", async () => {
    await render();
    expect(container.querySelector("h1.nx-h1")?.textContent).toBe("Email founding members");
    expect(container.querySelector("#broadcast-subject")?.closest("label")?.textContent).toContain("Subject");
    expect(container.querySelector("#broadcast-body")?.closest("label")?.textContent).toContain("Message");
    expect(container.textContent).toContain("Unsubscribe link");
  });
});
