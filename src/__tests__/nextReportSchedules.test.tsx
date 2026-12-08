// @vitest-environment jsdom
//
// The new app (src/next): emailing reports from the Reports page (mockup R6:
// "How often? Once / Every Friday / Monthly"), with the server calls mocked.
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
  getPortfolio: vi.fn(), getStage: vi.fn(), listRisks: vi.fn(), listDecisions: vi.fn(), listTasks: vi.fn(),
  listReportSchedules: vi.fn(), createReportSchedule: vi.fn(), sendReportNow: vi.fn(), updateReportSchedule: vi.fn(), deleteReportSchedule: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Reports from "../next/pages/Reports";
import { ToastProvider } from "../next/Toast";
import { ordinal, readRecipients, sendLabel, statusWords, whenWords } from "../next/reportSchedules";

const summary = { id: "p1", name: "Case system modernization", stage: "plan", closed_at: null, health: "on_track", totalTasks: 62, doneTasks: 18, overdueTasks: 0, bac: null, ac: 0 };
const schedule = (o: any = {}) => ({
  id: "s1", projectId: "p1", createdBy: "u1", createdByName: "Jordan Lee", audience: "sponsor", sections: ["health", "progress"],
  frequency: "weekly", weekday: 5, monthDay: null, when: "Every Friday", note: null, lastSentOn: null, lastResult: null,
  paused: false, canManage: true, recipients: ["sponsor@example.com"], unsubscribed: [], ...o,
});

describe("scheduled report wording", () => {
  it("reads addresses and says plainly what is wrong", () => {
    expect(readRecipients("A@Example.com, b@example.org\nA@example.com")).toEqual({ ok: ["a@example.com", "b@example.org"] });
    expect(readRecipients("")).toEqual({ error: "Add at least one email address." });
    expect(readRecipients("sponsor@example")).toEqual({ error: "sponsor@example does not look like an email address. Check it and try again." });
    expect(readRecipients(Array.from({ length: 12 }, (_, i) => `p${i}@example.com`).join(","))).toEqual({ error: "A report can go to up to 10 people. Remove 2 to continue." });
  });

  it("says when it goes and how the last one went", () => {
    expect(whenWords({ frequency: "weekly", weekday: 1, monthDay: null })).toBe("Every Monday at 8am");
    expect(whenWords({ frequency: "monthly", weekday: null, monthDay: 2 })).toBe("Monthly on the 2nd at 8am");
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd"]);
    expect(statusWords({ paused: false, lastSentOn: null, lastResult: null })).toBe("Not sent yet.");
    expect(statusWords({ paused: false, lastSentOn: "2026-12-11", lastResult: "sent to 2 of 2" })).toBe("Last sent Dec 11: sent to 2 of 2.");
    expect(statusWords({ paused: true, lastSentOn: null, lastResult: "paused: the person who set it up can no longer open this project" })).toBe("Paused. Paused: the person who set it up can no longer open this project.");
    expect(sendLabel("once", false)).toBe("Send now");
    expect(sendLabel("weekly", false)).toBe("Schedule report");
    expect(sendLabel("monthly", true)).toBe("Save changes");
  });
});

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.values(mocks).forEach((m) => m.mockReset());
  currentUser = { id: "u1", email: "jordan@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
  mocks.getPortfolio.mockResolvedValue({ projects: [summary] });
  mocks.getStage.mockResolvedValue({ stage: "plan", checklist: { title: "", items: [], done: 7, total: 11, optionalNote: null } });
  mocks.listRisks.mockResolvedValue({ risks: [] });
  mocks.listDecisions.mockResolvedValue({ decisions: [] });
  mocks.listTasks.mockResolvedValue({ tasks: [] });
  mocks.listReportSchedules.mockResolvedValue({ schedules: [] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render() {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/next/reports"]}><ToastProvider><Routes><Route path="/next/reports" element={<Reports />} /></Routes></ToastProvider></MemoryRouter>);
  });
  await flush();
}
const flush = async () => { for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;
const radio = (label: string) => [...container.querySelectorAll('[role="radio"]')].find((b) => b.textContent === label) as HTMLButtonElement;
const field = (label: string) => [...container.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label))!.querySelector("textarea, select, input") as HTMLTextAreaElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }
async function type(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function choose(el: HTMLSelectElement, value: string) {
  await act(async () => { el.value = value; el.dispatchEvent(new Event("change", { bubbles: true })); });
}

describe("emailing a report", () => {
  it("sends once now to the addresses given, with the chosen detail", async () => {
    mocks.sendReportNow.mockResolvedValue({ sent: 2, total: 2 });
    await render();
    expect(radio("Once").getAttribute("aria-checked")).toBe("true");
    await click(button("Send now"));
    expect(text()).toContain("Add at least one email address.");
    expect(mocks.sendReportNow).not.toHaveBeenCalled();
    await type(field("4. Send to"), "Sponsor@Example.com, board@example.org");
    await type(field("A note at the top"), "Quick update before Friday.");
    await click(button("Send now"));
    expect(mocks.sendReportNow).toHaveBeenCalledWith("p1", {
      audience: "sponsor", sections: ["health", "progress", "budget", "risks", "decisions"],
      recipients: ["sponsor@example.com", "board@example.org"], note: "Quick update before Friday.",
    });
    expect(text()).toContain("Report sent");
    expect(field("4. Send to").value).toBe("");
  });

  it("schedules it every Monday and lists it", async () => {
    mocks.createReportSchedule.mockResolvedValue({ schedule: schedule({ weekday: 1, when: "Every Monday", recipients: ["sponsor@example.com"] }) });
    await render();
    expect(text()).toContain("None yet.");
    await click(radio("Every week"));
    expect(button("Schedule report")).toBeTruthy();
    expect(text()).toContain("It goes out at 8am your time");
    await choose(field("On") as unknown as HTMLSelectElement, "1");
    await type(field("4. Send to"), "sponsor@example.com");
    await click(button("Schedule report"));
    expect(mocks.createReportSchedule).toHaveBeenCalledWith("p1", expect.objectContaining({ frequency: "weekly", weekday: 1, recipients: ["sponsor@example.com"], note: null }));
    expect(text()).toContain("Report scheduled");
    expect(text()).toContain("The first one goes out on the next Monday.");
    expect(container.querySelector(".nx-rb-sched-item")?.textContent).toContain("Every Monday at 8am · Executive sponsor");
  });

  it("monthly asks for the day of the month", async () => {
    mocks.createReportSchedule.mockResolvedValue({ schedule: schedule({ frequency: "monthly", weekday: null, monthDay: 15 }) });
    await render();
    await click(radio("Monthly"));
    await choose(field("On the") as unknown as HTMLSelectElement, "15");
    await type(field("4. Send to"), "sponsor@example.com");
    await click(button("Schedule report"));
    expect(mocks.createReportSchedule).toHaveBeenCalledWith("p1", expect.objectContaining({ frequency: "monthly", monthDay: 15 }));
  });

  it("keeps what you typed and explains when the server says no", async () => {
    mocks.sendReportNow.mockRejectedValue(new Error("You can send up to 5 reports an hour. Try again a little later."));
    await render();
    await type(field("4. Send to"), "sponsor@example.com");
    await click(button("Send now"));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("You can send up to 5 reports an hour. Try again a little later.");
    expect(field("4. Send to").value).toBe("sponsor@example.com");
    expect(field("4. Send to").getAttribute("aria-invalid")).toBe("true");
  });
});

describe("the project's scheduled reports", () => {
  it("shows each one with when it goes, to whom, and how the last one went", async () => {
    mocks.listReportSchedules.mockResolvedValue({ schedules: [
      schedule({ lastSentOn: "2026-12-04", lastResult: "sent to 1 of 1" }),
      schedule({ id: "s2", audience: "team", createdBy: "u9", createdByName: "Dana Reyes", canManage: false, paused: true, recipients: ["team@example.com"] }),
    ] });
    await render();
    const items = [...container.querySelectorAll(".nx-rb-sched-item")].map((li) => li.textContent);
    expect(items[0]).toContain("Every Friday at 8am · Executive sponsor");
    expect(items[0]).toContain("To sponsor@example.com");
    expect(items[0]).toContain("Last sent Dec 4: sent to 1 of 1.");
    expect(items[1]).toContain("Paused");
    expect(items[1]).toContain("Set up by Dana Reyes.");
    expect(container.querySelectorAll(".nx-rb-sched-item")[1].querySelector("button")).toBeNull();
  });

  it("pauses, turns back on, and deletes with Undo", async () => {
    mocks.listReportSchedules.mockResolvedValue({ schedules: [schedule()] });
    mocks.updateReportSchedule.mockImplementation(async (_id: string, p: any) => ({ schedule: schedule({ paused: Boolean(p.paused) }) }));
    mocks.deleteReportSchedule.mockResolvedValue({ ok: true });
    await render();
    await click(button("Pause"));
    expect(mocks.updateReportSchedule).toHaveBeenCalledWith("s1", { paused: true });
    expect(text()).toContain("Report paused");
    await click(button("Turn back on"));
    expect(mocks.updateReportSchedule).toHaveBeenLastCalledWith("s1", { paused: false });
    await click(button("Delete"));
    expect(text()).toContain("Stop sending and delete it?");
    await click([...container.querySelectorAll(".nx-confirm button")].find((b) => b.textContent === "Delete") as HTMLButtonElement);
    expect(mocks.deleteReportSchedule).toHaveBeenCalledWith("s1");
    expect(container.querySelector(".nx-rb-sched-item")).toBeNull();
    await click(button("Undo"));
    expect(mocks.updateReportSchedule).toHaveBeenLastCalledWith("s1", { restore: true });
    expect(mocks.listReportSchedules).toHaveBeenCalledTimes(2);
  });

  it("edits one in the form, and says who unsubscribed", async () => {
    mocks.listReportSchedules.mockResolvedValue({ schedules: [schedule({ audience: "team", sections: ["progress", "workload"], unsubscribed: ["left@example.com"] })] });
    mocks.updateReportSchedule.mockResolvedValue({ schedule: schedule({ recipients: ["sponsor@example.com", "new@example.com"] }) });
    await render();
    await click(button("Edit"));
    expect(text()).toContain("Change this scheduled report");
    expect(radio("Once")).toBeUndefined();
    expect(radio("Every week").getAttribute("aria-checked")).toBe("true");
    expect(radio("Team").getAttribute("aria-checked")).toBe("true");
    expect(field("Send to").value).toBe("sponsor@example.com");
    expect(text()).toContain("left@example.com unsubscribed and will not get it, even if added again.");
    await type(field("Send to"), "sponsor@example.com, new@example.com");
    await click(button("Save changes"));
    expect(mocks.updateReportSchedule).toHaveBeenCalledWith("s1", expect.objectContaining({ audience: "team", sections: ["progress", "workload"], recipients: ["sponsor@example.com", "new@example.com"], frequency: "weekly", weekday: 5 }));
    expect(text()).toContain("Report updated");
    expect(text()).toContain("3. How often?");
  });

  it("a paused account can still read, download and copy, but not email", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    mocks.listReportSchedules.mockResolvedValue({ schedules: [schedule()] });
    await render();
    expect(text()).toContain("Your account is paused, so reports cannot be emailed until you subscribe.");
    expect(button("Send now")).toBeUndefined();
    expect(button("Pause")).toBeUndefined();
    expect(button("Download as PDF")).toBeTruthy();
  });
});
