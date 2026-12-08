// @vitest-environment jsdom
//
// The new app (src/next): Meetings (mockup R30), with the server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let currentUser: any = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = {
  getProject: vi.fn(), listMeetings: vi.fn(), getProjectPeople: vi.fn(), createMeeting: vi.fn(), updateMeeting: vi.fn(),
  deleteMeeting: vi.fn(), restoreMeeting: vi.fn(), createTask: vi.fn(), deleteTask: vi.fn(),
  listDecisions: vi.fn(), recordMeetingDecision: vi.fn(), confirmDecision: vi.fn(), deleteDecision: vi.fn(), reopenDecision: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Meetings from "../next/pages/Meetings";
import { ToastProvider } from "../next/Toast";
import { actionsInNotes, actionsToSend, actionsWord, decisionWords, decisionsInNotes, meetingAsText, meetingLabel, meetingSub, meetingsHeadline } from "../next/meetings";
import { projectHref } from "../next/project";
import { MORE_NAV } from "../next/nav";

const meeting = (o: any) => ({ meeting_type: "status", meeting_date: null, attendees: null, notes: null, action_items: [], created_by: null, created_at: "", updated_at: "", ...o });
const STEERING = meeting({
  id: "m1", title: "Steering committee", meeting_type: "steering", meeting_date: "2026-12-08", attendees: "Jordan Lee, Dana Reyes",
  notes: "Budget looks fine.\nAction: Add budget approval to the Gate 1 checklist\n- [ ] Send contract award timeline to the sponsor\nTODO: Book steering committee for Jan",
  action_items: [],
});
const KICKOFF = meeting({
  id: "m2", title: "Kickoff", meeting_type: "kickoff", meeting_date: "2026-11-02",
  action_items: [{ id: "a1", text: "Share the charter", done: true }, { id: "a2", text: "Pick a meeting day", done: false, taskId: "t9" }],
});

describe("meeting helpers", () => {
  it("finds actions written in the notes, once each, leaving out ones already listed", () => {
    expect(actionsInNotes(STEERING.notes)).toEqual([
      "Add budget approval to the Gate 1 checklist",
      "Send contract award timeline to the sponsor",
      "Book steering committee for Jan",
    ]);
    expect(actionsInNotes("Action item - Call Sam\naction: call sam\nAI: Send deck\nNot an action", [{ id: "x", text: "Send deck", done: false }])).toEqual(["Call Sam"]);
    expect(actionsInNotes(null)).toEqual([]);
  });

  it("describes a meeting and its actions in words", () => {
    expect(meetingSub(STEERING as any)).toBe("Steering committee · Dec 8");
    expect(meetingSub(meeting({ meeting_type: "retro" }) as any)).toBe("Look back (retro)");
    expect(actionsWord(KICKOFF as any)).toEqual({ text: "1 open action", kind: "neutral" });
    expect(actionsWord(meeting({ action_items: [{ id: "a", text: "x", done: true }] }) as any)).toEqual({ text: "Actions done", kind: "ok" });
    expect(actionsWord(STEERING as any)).toBeNull();
    expect(meetingsHeadline([STEERING, KICKOFF] as any)).toBe("2 meetings, 1 open action");
    expect(meetingsHeadline([] as any)).toBe("0 meetings");
  });

  it("only offers open actions that are not tasks yet", () => {
    const m = meeting({ action_items: [{ id: "a", text: "x", done: false }, { id: "b", text: "y", done: true }, { id: "c", text: "z", done: false, taskId: "t" }] });
    expect(actionsToSend(m as any).map((a) => a.id)).toEqual(["a"]);
  });

  it("writes the meeting out as plain text to send", () => {
    const out = meetingAsText(KICKOFF as any, "Case system");
    expect(out).toContain("Kickoff (Case system)");
    expect(out).toContain("Kickoff, Nov 2");
    expect(out).toContain("[done] Share the charter");
    expect(out).toContain("[ ] Pick a meeting day");
  });

  it("is in the menu and project links lead to it", () => {
    expect(MORE_NAV.find((n) => n.path === "meetings")?.ready).toBe(true);
    expect(projectHref("p1", "meetings")).toBe("/next/projects/p1/meetings");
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
  currentUser = { id: "u1", email: "j@example.com", display_name: "Jordan Lee", plan: "active", emailVerified: true };
  mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system" } });
  mocks.listMeetings.mockResolvedValue({ meetings: [STEERING, KICKOFF] });
  mocks.getProjectPeople.mockResolvedValue({ people: [{ key: "u:u1", userId: "u1", name: "Jordan Lee" }, { key: "u:u2", userId: "u2", name: "Dana Reyes" }, { key: "s:1", userId: null, name: "Sponsor" }] });
  mocks.updateMeeting.mockImplementation(async (id: string, patch: any) => ({ meeting: { ...(id === "m1" ? STEERING : KICKOFF), ...patch } }));
  let n = 0;
  mocks.createTask.mockImplementation(async () => ({ task: { id: `t${++n}` } }));
  mocks.deleteTask.mockResolvedValue({ ok: true });
  mocks.deleteMeeting.mockResolvedValue({ ok: true });
  mocks.restoreMeeting.mockResolvedValue({ ok: true });
  mocks.listDecisions.mockResolvedValue({ decisions: [] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render(url = "/next/projects/p1/meetings") {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <Routes>
            <Route path="/next/projects/:id/meetings" element={<Meetings />} />
            <Route path="/next/projects/:id/meetings/:meetingId" element={<Meetings />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
  });
  await flush();
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await flush(); }
async function choose(el: HTMLSelectElement, value: string) {
  await act(async () => { el.value = value; el.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
}
async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("Meetings page", () => {
  it("lists the meetings newest first with their open actions", async () => {
    await render();
    const titles = [...container.querySelectorAll(".nx-list .nx-row-title")].map((e) => e.textContent);
    expect(titles).toEqual(["Steering committee", "Kickoff"]);
    expect(text()).toContain("2 meetings, 1 open action");
    expect(text()).toContain("Steering committee · Dec 8");
    expect(text()).toContain("1 open action");
  });

  it("adds the actions it finds in the notes", async () => {
    await render("/next/projects/p1/meetings/m1");
    expect(text()).toContain("3 actions found in your notes.");
    await click(button("Add them"));
    const sent = mocks.updateMeeting.mock.calls[0][1].action_items;
    expect(sent.map((a: any) => a.text)).toEqual([
      "Add budget approval to the Gate 1 checklist",
      "Send contract award timeline to the sponsor",
      "Book steering committee for Jan",
    ]);
    expect(text()).not.toContain("found in your notes");
    expect(text()).toContain("Turn actions into tasks");
    expect(button("Create 3 tasks")).toBeDefined();
  });

  it("turns checked actions into tasks with one owner and one date, then links them", async () => {
    mocks.listMeetings.mockResolvedValue({
      meetings: [{ ...STEERING, notes: null, action_items: [{ id: "x1", text: "Add budget approval", done: false }, { id: "x2", text: "Book January", done: false }] }],
    });
    await render("/next/projects/p1/meetings/m1");
    const owner = container.querySelector<HTMLSelectElement>('select[aria-label="Owner for: Add budget approval"]')!;
    expect([...owner.options].map((o) => o.textContent)).toEqual(["No owner yet", "Jordan Lee", "Dana Reyes"]);
    await choose(owner, "u:u2");
    await type(container.querySelector<HTMLInputElement>('input[aria-label="Due date for: Add budget approval"]')!, "2026-12-14");
    // Leave the second one out.
    const second = [...container.querySelectorAll<HTMLInputElement>(".nx-meet-send input[type=checkbox]")][1];
    await click(second);
    await click(button("Create 1 task"));

    expect(mocks.createTask).toHaveBeenCalledTimes(1);
    const [projectId, title, ownerName, due, , , , , , , ownerUserId] = mocks.createTask.mock.calls[0];
    expect([projectId, title, ownerName, due, ownerUserId]).toEqual(["p1", "Add budget approval", "Dana Reyes", "2026-12-14", "u2"]);
    const saved = mocks.updateMeeting.mock.calls[0][1].action_items;
    expect(saved).toEqual([{ id: "x1", text: "Add budget approval", done: false, taskId: "t1" }, { id: "x2", text: "Book January", done: false }]);
    expect(text()).toContain("1 task created");
    expect(container.querySelector('a[href="/next/projects/p1/tasks/t1"]')).not.toBeNull();

    // Undo removes the task and the link.
    await click(button("Undo"));
    expect(mocks.deleteTask).toHaveBeenCalledWith("t1");
    expect(mocks.updateMeeting.mock.calls.at(-1)![1].action_items[0].taskId).toBeUndefined();
  });

  it("says plainly when some tasks did not save", async () => {
    mocks.listMeetings.mockResolvedValue({
      meetings: [{ ...STEERING, notes: null, action_items: [{ id: "x1", text: "One", done: false }, { id: "x2", text: "Two", done: false }] }],
    });
    mocks.createTask.mockReset();
    mocks.createTask.mockResolvedValueOnce({ task: { id: "t1" } }).mockRejectedValueOnce(new Error("HTTP 500 boom"));
    await render("/next/projects/p1/meetings/m1");
    await click(button("Create 2 tasks"));
    expect(text()).toContain("1 of 2 tasks created");
    expect(text()).toContain("The rest did not save.");
    expect(text()).not.toContain("500");
  });

  it("marks an action done with Undo, and puts it back if the save fails", async () => {
    await render("/next/projects/p1/meetings/m2");
    const box = [...container.querySelectorAll<HTMLInputElement>(".nx-meet-actions input[type=checkbox]")][1];
    await click(box);
    expect(mocks.updateMeeting.mock.calls[0][1].action_items[1].done).toBe(true);
    expect(text()).toContain("Marked done");

    mocks.updateMeeting.mockRejectedValueOnce(new Error("nope"));
    const first = [...container.querySelectorAll<HTMLInputElement>(".nx-meet-actions input[type=checkbox]")][0];
    await click(first);
    expect(text()).toContain("That change did not save");
    expect([...container.querySelectorAll<HTMLInputElement>(".nx-meet-actions input[type=checkbox]")][0].checked).toBe(true);
  });

  it("logs a new meeting and opens it", async () => {
    mocks.createMeeting.mockResolvedValue({ meeting: meeting({ id: "m3", title: "Weekly check-in", meeting_date: "2026-12-09", action_items: null }) });
    await render();
    await click(button("Add meeting"));
    expect(text()).toContain("Name the meeting first.");
    expect(mocks.createMeeting).not.toHaveBeenCalled();
    await type(container.querySelector<HTMLInputElement>('.nx-meet-log input[placeholder="Steering committee"]')!, "Weekly check-in");
    await click(button("Add meeting"));
    expect(mocks.createMeeting.mock.calls[0].slice(0, 3)).toEqual(["p1", "Weekly check-in", "status"]);
    expect(container.querySelector("#nx-meet-title")?.textContent).toBe("Weekly check-in");
    expect(text()).toContain("No actions yet.");
  });

  it("saves notes and details only when something changed", async () => {
    await render("/next/projects/p1/meetings/m2");
    expect(button("Saved").disabled).toBe(true);
    await type(container.querySelector<HTMLTextAreaElement>(".nx-detail textarea")!, "We agreed on Tuesdays.");
    await click(button("Save changes"));
    expect(mocks.updateMeeting.mock.calls[0][1]).toMatchObject({ title: "Kickoff", meeting_type: "kickoff", meeting_date: "2026-11-02", notes: "We agreed on Tuesdays." });
    expect(text()).toContain("Meeting saved");
  });

  it("deletes a meeting after asking, with Undo", async () => {
    await render("/next/projects/p1/meetings/m2");
    await click(button("Delete meeting"));
    expect(text()).toContain("Delete this meeting? Its tasks stay.");
    await click(button("Delete"));
    expect(mocks.deleteMeeting).toHaveBeenCalledWith("m2");
    expect(container.querySelector("#nx-meet-title")).toBeNull();
    await click(button("Undo"));
    expect(mocks.restoreMeeting).toHaveBeenCalledWith("m2");
  });

  it("is view-only while the account is paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    await render("/next/projects/p1/meetings/m1");
    expect(container.querySelector(".nx-meet-log")).toBeNull();
    expect(text()).not.toContain("Turn actions into tasks");
    expect(text()).not.toContain("found in your notes");
    expect(button("Delete meeting")).toBeUndefined();
    expect(button("Copy notes to send")).toBeDefined();
  });

  it("shows a kind message when the meetings cannot load", async () => {
    mocks.listMeetings.mockRejectedValue(new Error("HTTP 500"));
    await render();
    expect(text()).not.toContain("500");
    expect(button("Try again")).toBeDefined();
  });
});

const decision = (o: any) => ({
  id: "d1", title: "Approve acquisition strategy", context: null, options: ["Approve", "Revise"], deadline: "2027-01-08", public_token: "x",
  status: "open", created_at: "2026-12-01T10:00:00Z", chosen_option: null, responder_name: null, responded_at: null, outcome_confirmed_at: null,
  records: [], recipients: [], meeting: null, ...o,
});

describe("decisions made in meetings (mockup R30)", () => {
  it("finds decisions written in the notes, and words them plainly", () => {
    expect(decisionsInNotes("Decision: Meet on Thursdays\n- decided - Keep the vendor\nDecided: meet on thursdays\nAction: not this", [{ title: "Keep the vendor" }])).toEqual(["Meet on Thursdays"]);
    expect(decisionWords({ title: "Meet on Thursdays", chosen_option: "Meet on Thursdays" })).toBe("Meet on Thursdays");
    expect(decisionWords({ title: "Approve acquisition strategy", chosen_option: "Approve" })).toBe("Approve acquisition strategy: Approve");
    expect(meetingLabel({ title: "Steering committee", date: "2026-12-08" })).toBe("Steering committee, Dec 8");
    const out = meetingAsText(STEERING as any, "Case system", [decision({ id: "d2", status: "resolved", title: "Meet on Thursdays", chosen_option: "Meet on Thursdays", meeting: { id: "m1", title: "Steering committee", date: "2026-12-08" } })] as any);
    expect(out).toContain("Decisions\n- Meet on Thursdays");
  });

  it("records a decision in one sentence, says where it went, and can undo it", async () => {
    mocks.recordMeetingDecision.mockResolvedValue({ decision: { id: "d9", title: "Steering committee will meet on Thursdays" } });
    mocks.deleteDecision.mockResolvedValue({ ok: true });
    await render("/next/projects/p1/meetings/m1");
    expect(text()).toContain("No decisions recorded yet.");
    await click(button("Record"));
    expect(container.querySelector('.nx-meet-section [role="alert"]')?.textContent).toBe("Write what was decided, in one sentence.");
    expect(mocks.recordMeetingDecision).not.toHaveBeenCalled();

    mocks.listDecisions.mockResolvedValue({ decisions: [decision({ id: "d9", status: "resolved", title: "Steering committee will meet on Thursdays", chosen_option: "Steering committee will meet on Thursdays", meeting: { id: "m1", title: "Steering committee", date: "2026-12-08" } })] });
    await type(container.querySelector("#nx-meet-new-decision") as HTMLInputElement, "Steering committee will meet on Thursdays");
    await click(button("Record"));
    expect(mocks.recordMeetingDecision).toHaveBeenCalledWith("p1", "m1", "Steering committee will meet on Thursdays");
    expect(text()).toContain("Decision recorded");
    expect(text()).toContain("It is added to Decisions and linked to this meeting.");
    expect(container.querySelector(".nx-meet-decision")?.textContent).toBe("DecidedSteering committee will meet on Thursdays");
    expect((container.querySelector("#nx-meet-new-decision") as HTMLInputElement).value).toBe("");

    await click(button("Undo"));
    expect(mocks.deleteDecision).toHaveBeenCalledWith("d9");
  });

  it("records the decisions it finds in the notes in one click", async () => {
    mocks.listMeetings.mockResolvedValue({ meetings: [{ ...STEERING, notes: "Decision: Meet on Thursdays\nDecided: Keep the vendor" }, KICKOFF] });
    let n = 0;
    mocks.recordMeetingDecision.mockImplementation(async () => ({ decision: { id: `d${++n}` } }));
    await render("/next/projects/p1/meetings/m1");
    expect(text()).toContain("2 decisions found in your notes.");
    await click(button("Record them"));
    expect(mocks.recordMeetingDecision.mock.calls.map((c) => c[2])).toEqual(["Meet on Thursdays", "Keep the vendor"]);
    expect(text()).toContain("2 decisions recorded");
  });

  it("settles a decision that was waiting, linked to this meeting, with Undo", async () => {
    mocks.listDecisions.mockResolvedValue({ decisions: [decision({})] });
    mocks.confirmDecision.mockResolvedValue({ ok: true });
    mocks.reopenDecision.mockResolvedValue({ ok: true });
    await render("/next/projects/p1/meetings/m1");
    const selects = container.querySelectorAll<HTMLSelectElement>(".nx-meet-settle select");
    expect(selects[1].disabled).toBe(true);
    await click(button("Mark as decided here"));
    expect(text()).toContain("Choose the decision that was waiting.");
    await choose(selects[0], "d1");
    await choose(container.querySelectorAll<HTMLSelectElement>(".nx-meet-settle select")[1], "Approve");
    await click(button("Mark as decided here"));
    expect(mocks.confirmDecision).toHaveBeenCalledWith("d1", { chosenOption: "Approve", meetingId: "m1" });
    expect(text()).toContain("Decision settled");
    await click(button("Undo"));
    expect(mocks.reopenDecision).toHaveBeenCalledWith("d1");
  });

  it("explains in plain words when recording does not save", async () => {
    mocks.recordMeetingDecision.mockRejectedValue(new Error("That meeting was not found. It may have been deleted."));
    await render("/next/projects/p1/meetings/m1");
    await type(container.querySelector("#nx-meet-new-decision") as HTMLInputElement, "Meet on Thursdays");
    await click(button("Record"));
    expect(container.querySelector('.nx-meet-section [role="alert"]')?.textContent).toBeTruthy();
    expect((container.querySelector("#nx-meet-new-decision") as HTMLInputElement).value).toBe("Meet on Thursdays");
  });

  it("a paused account sees the decisions but cannot record any", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    mocks.listDecisions.mockResolvedValue({ decisions: [decision({ id: "d2", status: "resolved", title: "Meet on Thursdays", chosen_option: "Meet on Thursdays", meeting: { id: "m1", title: "Steering committee", date: "2026-12-08" } }), decision({})] });
    await render("/next/projects/p1/meetings/m1");
    expect(container.querySelector(".nx-meet-decision")?.textContent).toContain("Meet on Thursdays");
    expect(container.querySelector("#nx-meet-new-decision")).toBeNull();
    expect(container.querySelector(".nx-meet-settle")).toBeNull();
  });
});
