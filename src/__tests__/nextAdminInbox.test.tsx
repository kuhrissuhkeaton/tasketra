// @vitest-environment jsdom
//
// v255: the feedback inbox and the waitlist in the new look. Same actions
// as the classic pages (status, note, notify; mark invited, remove), with
// labelled controls and kind messages when something fails.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

const calls = vi.hoisted(() => ({
  listFeedback: vi.fn(), updateFeedback: vi.fn(), notify: vi.fn(),
  listWaitlist: vi.fn(), markInvited: vi.fn(), del: vi.fn(),
}));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      listFeedback: () => calls.listFeedback(),
      updateFeedback: (id: string, patch: unknown) => calls.updateFeedback(id, patch),
      notifyFeedbackSubmitter: (id: string) => calls.notify(id),
      listWaitlist: () => calls.listWaitlist(),
      markWaitlistInvited: (id: string) => calls.markInvited(id),
      deleteWaitlistSignup: (id: string) => calls.del(id),
    },
  };
});

import { FeedbackInbox, Waitlist } from "../next/pages/AdminPeople";

const FEEDBACK = [
  { id: "f1", message: "Love the timeline.\nCan it print?", status: "new", submitter_email: "ann@example.com", page_path: "/next/timeline", created_at: "2026-12-01T00:00:00Z", admin_note: null, notified_at: null },
  { id: "f2", message: "Dark mode please", status: "shipped", submitter_email: "bo@example.com", page_path: null, created_at: "2026-11-01T00:00:00Z", admin_note: "done in v240", notified_at: "2026-11-20T00:00:00Z" },
];
const SIGNUPS = [
  { id: "w1", email: "cara@example.com", status: "pending", created_at: "2026-12-02T00:00:00Z" },
  { id: "w2", email: "dev@example.com", status: "invited", created_at: "2026-11-02T00:00:00Z" },
];

let host: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  Object.values(calls).forEach((c) => c.mockReset());
  calls.listFeedback.mockResolvedValue({ items: FEEDBACK });
  calls.updateFeedback.mockResolvedValue({});
  calls.notify.mockResolvedValue({});
  calls.listWaitlist.mockResolvedValue({ signups: SIGNUPS });
  calls.markInvited.mockResolvedValue({});
  calls.del.mockResolvedValue({});
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

async function show(node: React.ReactNode) {
  await act(async () => { root.render(<MemoryRouter>{node}</MemoryRouter>); });
  await act(async () => {});
}
const btn = (label: string) => Array.from(document.querySelectorAll("button")).find((b) => b.textContent === label || b.getAttribute("aria-label") === label) as HTMLButtonElement;

describe("feedback inbox", () => {
  it("lists feedback with counts, words on every status, and labelled controls", async () => {
    await show(<FeedbackInbox />);
    expect(host.querySelector("h1")?.textContent).toBe("Feedback");
    expect(host.textContent).toContain("1 new · 0 planned · 1 shipped");
    expect(host.textContent).toContain("Can it print?");
    expect(host.textContent).toContain("ann@example.com · /next/timeline");
    expect(Array.from(host.querySelectorAll(".nx-pill")).map((p) => p.textContent)).toEqual(["New", "Shipped"]);
    // Every control has a visible label.
    for (const c of Array.from(host.querySelectorAll("select, input"))) expect(c.closest("label")?.textContent).toBeTruthy();
    expect(host.textContent).toContain("Notified");
  });

  it("changes a status and saves a note on leaving the field", async () => {
    await show(<FeedbackInbox />);
    const select = host.querySelector("select") as HTMLSelectElement;
    await act(async () => { select.value = "planned"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(calls.updateFeedback).toHaveBeenCalledWith("f1", { status: "planned" });
    expect(host.textContent).toContain("0 new · 1 planned · 1 shipped");
    const note = host.querySelector('input[type="text"]') as HTMLInputElement;
    await act(async () => { note.value = "Print is on the list"; note.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    expect(calls.updateFeedback).toHaveBeenCalledWith("f1", { adminNote: "Print is on the list" });
  });

  it("notifies the submitter and reloads", async () => {
    await show(<FeedbackInbox />);
    await act(async () => { btn("Notify submitter: ann@example.com").click(); });
    await act(async () => {});
    expect(calls.notify).toHaveBeenCalledWith("f1");
    expect(calls.listFeedback).toHaveBeenCalledTimes(2);
  });

  it("says kindly when a status could not be saved", async () => {
    calls.updateFeedback.mockRejectedValue(new Error("500"));
    await show(<FeedbackInbox />);
    const select = host.querySelector("select") as HTMLSelectElement;
    await act(async () => { select.value = "dismissed"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => {});
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("We could not save that status. Check your connection and try again.");
  });

  it("says kindly when the inbox cannot load", async () => {
    calls.listFeedback.mockRejectedValue(new Error("Not authorized"));
    await show(<FeedbackInbox />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("We could not load the feedback inbox");
    expect(host.textContent).not.toContain("Not authorized");
  });
});

describe("waitlist", () => {
  it("lists signups with counts and words on each status", async () => {
    await show(<Waitlist />);
    expect(host.textContent).toContain("1 pending · 1 invited");
    expect(host.textContent).toContain("cara@example.com");
    expect(Array.from(host.querySelectorAll(".nx-pill")).map((p) => p.textContent)).toEqual(["Pending", "Invited"]);
    // Only the pending person can be marked invited.
    expect(btn("Mark invited: cara@example.com")).toBeTruthy();
    expect(btn("Mark invited: dev@example.com")).toBeUndefined();
  });

  it("marks someone invited and reloads", async () => {
    await show(<Waitlist />);
    await act(async () => { btn("Mark invited: cara@example.com").click(); });
    await act(async () => {});
    expect(calls.markInvited).toHaveBeenCalledWith("w1");
    expect(calls.listWaitlist).toHaveBeenCalledTimes(2);
  });

  it("asks before removing, and Cancel removes nothing", async () => {
    await show(<Waitlist />);
    await act(async () => { btn("Remove: cara@example.com").click(); });
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Remove from the waitlist?");
    expect(dialog.textContent).toContain("cara@example.com");
    expect(document.activeElement?.textContent).toBe("Cancel");
    await act(async () => { btn("Cancel").click(); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(calls.del).not.toHaveBeenCalled();
  });

  it("removes after confirming", async () => {
    await show(<Waitlist />);
    await act(async () => { btn("Remove: cara@example.com").click(); });
    const confirm = Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) => b.textContent === "Remove") as HTMLButtonElement;
    await act(async () => { confirm.click(); });
    await act(async () => {});
    expect(calls.del).toHaveBeenCalledWith("w1");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
