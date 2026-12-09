// @vitest-environment jsdom
//
// The new app (src/next): a project's Team (five roles, step 4b), with the
// server calls mocked.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let currentUser: any;
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: currentUser, loading: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { getProject: vi.fn(), listMembers: vi.fn(), inviteMember: vi.fn(), setMemberAccess: vi.fn(), removeMember: vi.fn(),
  listStakeholders: vi.fn(), createStakeholder: vi.fn(), updateStakeholder: vi.fn(), deleteStakeholder: vi.fn(), restoreStakeholder: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import Team from "../next/pages/Team";
import { ToastProvider } from "../next/Toast";
import { accessWords, dateInputValue, decisionWords, endOfDay, engageWords, hasEnded, memberSub, outsideSub } from "../next/team";

const NOW = new Date("2026-12-08T12:00:00");
const member = (o: any) => ({ status: "active", invited_at: "2026-11-01T10:00:00Z", joined_at: "2026-11-02T10:00:00Z", is_ccb_reviewer: false, ...o });
const ON_MEMBERS = [
  member({ id: "a", email: "lee@example.com", access_role: "team_member", access_expires_at: null }),
  member({ id: "b", email: "sam@example.com", access_role: "stakeholder", access_expires_at: null }),
  member({ id: "c", email: "alex@vendor.com", access_role: "guest", access_expires_at: "2027-01-08T04:59:59Z" }),
  member({ id: "d", email: "old@vendor.com", access_role: "guest", access_expires_at: "2026-12-01T04:59:59Z" }),
  member({ id: "e", email: "pat@example.com", access_role: "project_manager", access_expires_at: null }),
];
const OWNER = { id: "u1", email: "jordan@example.com" };
const on = (canGive = ["team_member", "stakeholder", "guest"]) => ({ owner: OWNER, members: ON_MEMBERS, rolesOn: true, rolesYouCanGive: canGive });

describe("team helpers", () => {
  it("says when a guest's access ends, or ended, in the reader's own day", () => {
    expect(accessWords({ access_role: "guest", access_expires_at: new Date("2027-01-07T23:59:59").toISOString() }, NOW)).toBe("Access ends Jan 7, 2027");
    expect(accessWords({ access_role: "guest", access_expires_at: new Date("2026-12-01T23:59:59").toISOString() }, NOW)).toBe("Access ended Dec 1, 2026");
    expect(accessWords({ access_role: "team_member", access_expires_at: null }, NOW)).toBeNull();
    expect(hasEnded({ access_role: "guest", access_expires_at: "2026-12-01T00:00:00Z" }, NOW)).toBe(true);
  });
  it("keeps access through the whole chosen day", () => {
    expect(new Date(endOfDay("2027-01-07")).getHours()).toBe(23);
    expect(dateInputValue(new Date(endOfDay("2027-01-07")))).toBe("2027-01-07");
  });
  it("describes joining in plain words", () => {
    expect(memberSub(member({ email: "x" }) as any)).toBe("Joined Nov 2, 2026");
    expect(memberSub(member({ email: "x", status: "invited", joined_at: null }) as any)).toContain("not joined yet");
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
  currentUser = { id: "u9", email: "pat@example.com", display_name: "Pat", plan: "active", emailVerified: true };
  mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system" } });
  mocks.listMembers.mockResolvedValue(on());
  mocks.inviteMember.mockResolvedValue({ member: {} });
  mocks.setMemberAccess.mockResolvedValue({ member: {} });
  mocks.removeMember.mockResolvedValue({ ok: true });
  mocks.listStakeholders.mockResolvedValue({ stakeholders: [] });
  mocks.createStakeholder.mockResolvedValue({ stakeholder: { id: "s9", name: "New" } });
  mocks.updateStakeholder.mockResolvedValue({ stakeholder: {} });
  mocks.deleteStakeholder.mockResolvedValue({ ok: true });
  mocks.restoreStakeholder.mockResolvedValue({ ok: true });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function settle() { for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); }
async function render() {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/next/projects/p1/team"]}><ToastProvider><Routes><Route path="/next/projects/:id/team" element={<Team />} /></Routes></ToastProvider></MemoryRouter>);
  });
  await settle();
}
const text = () => container.textContent ?? "";
const q = <T extends Element>(sel: string) => container.querySelector(sel) as T;
const button = (match: string) => [...container.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").includes(match)) as HTMLButtonElement;
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await settle(); }
async function choose(el: HTMLSelectElement | HTMLInputElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await settle();
}
async function submit(form: HTMLFormElement) { await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); await settle(); }

describe("Team page", () => {
  it("lists who is on the project, each role, and when a guest's access ends", async () => {
    await render();
    expect(text()).toContain("Case system");
    expect(text()).toContain("jordan@example.com");
    expect(text()).toContain("Created this project");
    expect(text()).toContain("Access ends Jan");
    expect(text()).toContain("Access ended");
    expect(text()).toContain("What each role can do here");
  });

  it("a Project manager changes roles only among the ones they can give", async () => {
    await render();
    const lee = q<HTMLSelectElement>("#nx-team-role-a");
    expect([...lee.options].map((o) => o.textContent)).toEqual(["Team member", "Stakeholder", "Guest"]);
    // Another Project manager's role is shown, not changeable.
    expect(q("#nx-team-role-e")).toBeNull();
    expect(q('label[for="nx-team-role-a"]')!.textContent).toBe("Role for lee@example.com on this project");
    await choose(lee, "stakeholder");
    expect(mocks.setMemberAccess).toHaveBeenCalledWith("p1", "a", "stakeholder", null);
    expect(text()).toContain("lee@example.com is now Stakeholder here");
    await click(button("Undo"));
    expect(mocks.setMemberAccess).toHaveBeenLastCalledWith("p1", "a", "team_member", null);
  });

  it("someone added before roles can be given a role, and says so", async () => {
    mocks.listMembers.mockResolvedValue({ ...on(), members: [member({ id: "z", email: "before@example.com", access_role: "project_manager", access_expires_at: null, access_role_set: false })] });
    await render();
    const select = q<HTMLSelectElement>("#nx-team-role-z");
    expect(select.value).toBe("project_manager");
    expect([...select.options].map((o) => [o.textContent, o.disabled])).toEqual([
      ["Project manager (from before roles)", true], ["Team member", false], ["Stakeholder", false], ["Guest", false],
    ]);
    expect(text()).toContain("Added before roles. Choose a role when you are ready");
    await choose(select, "team_member");
    expect(mocks.setMemberAccess).toHaveBeenCalledWith("p1", "z", "team_member", null);
    expect(button("Undo")).toBeUndefined();
  });

  it("making someone a Guest says their access ends in 30 days", async () => {
    await render();
    await choose(q<HTMLSelectElement>("#nx-team-role-b"), "guest");
    expect(mocks.setMemberAccess).toHaveBeenCalledWith("p1", "b", "guest", undefined);
    expect(text()).toContain("Their access ends in 30 days");
  });

  it("keeps a guest's role and links together, so on a phone they wrap as one group under the name", async () => {
    await render();
    const link = button("Change when access ends for alex@vendor.com")!;
    const group = link.closest(".nx-person-controls")!;
    expect(group).not.toBeNull();
    expect(group.querySelector("select")).not.toBeNull();
    expect(group.contains(button("Remove alex@vendor.com")!)).toBe(true);
  });

  it("changes a guest's end date, and gives an ended guest access again", async () => {
    await render();
    await click(button("Change when access ends for alex@vendor.com"));
    const input = q<HTMLInputElement>('input[type="date"]');
    expect(container.querySelector(`label[for="${input.id}"]`)!.textContent).toBe("Access for alex@vendor.com ends on");
    await choose(input, "2027-03-31");
    await submit(input.form!);
    expect(mocks.setMemberAccess).toHaveBeenCalledWith("p1", "c", "guest", endOfDay("2027-03-31"));
    expect(button("Change when access ends for old@vendor.com")!.textContent).toBe("Give access again");
  });

  it("adds someone with a role; a guest gets an end date 30 days out unless changed", async () => {
    await render();
    const role = q<HTMLSelectElement>("#nx-team-role");
    expect(role.value).toBe("team_member");
    await choose(role, "guest");
    const ends = q<HTMLInputElement>("#nx-team-ends");
    expect(ends.value).toBe(dateInputValue(new Date(Date.now() + 30 * 86_400_000)));
    await choose(q<HTMLInputElement>("#nx-team-email"), "v@vendor.com");
    await choose(ends, "2027-02-01");
    await submit(q<HTMLFormElement>("#nx-team-email").closest("form")!);
    expect(mocks.inviteMember).toHaveBeenCalledWith("p1", "v@vendor.com", { accessRole: "guest", accessExpiresAt: endOfDay("2027-02-01") });
    expect(text()).toContain("v@vendor.com was added");
  });

  it("shows the server's plain reason when an add is refused", async () => {
    mocks.inviteMember.mockRejectedValue(new Error("Project managers can invite team members, stakeholders and guests. Ask an admin to add an admin or project manager."));
    await render();
    await choose(q<HTMLInputElement>("#nx-team-email"), "x@example.com");
    await submit(q<HTMLFormElement>("#nx-team-email").closest("form")!);
    expect(q('[role="alert"]')!.textContent).toContain("Ask an admin");
  });

  it("asks before removing someone", async () => {
    await render();
    await click(button("Remove lee@example.com"));
    expect(text()).toContain("Their access ends right away");
    expect(mocks.removeMember).not.toHaveBeenCalled();
    await click([...container.querySelectorAll("button")].find((b) => b.textContent === "Remove lee@example.com")!);
    expect(mocks.removeMember).toHaveBeenCalledWith("p1", "a");
  });

  it("is view only for a Team member, who can still leave", async () => {
    currentUser = { ...currentUser, email: "lee@example.com" };
    mocks.listMembers.mockResolvedValue(on([]));
    await render();
    expect(q("#nx-team-email")).toBeNull();
    expect(container.querySelectorAll("select").length).toBe(0);
    expect(button("Leave this project")).toBeDefined();
    expect(button("Remove sam@example.com")).toBeUndefined();
    // Without the right to change roles, an ended guest's role says so in words.
    expect(text()).toContain("Guest · access ended");
  });

  it("switched off, shows the team as today: no roles, and only the creator adds people", async () => {
    mocks.listMembers.mockResolvedValue({ owner: OWNER, members: [member({ id: "a", email: "lee@example.com" })] });
    currentUser = { id: "u1", email: "jordan@example.com", plan: "active" };
    await render();
    expect(q("#nx-team-role")).toBeNull();
    expect(text()).not.toContain("What each role can do");
    await choose(q<HTMLInputElement>("#nx-team-email"), "x@example.com");
    await submit(q<HTMLFormElement>("#nx-team-email").closest("form")!);
    expect(mocks.inviteMember).toHaveBeenCalledWith("p1", "x@example.com");
  });
});

describe("people outside the team helpers", () => {
  it("suggests how to work with someone, in words, only when both levels are known", () => {
    expect(engageWords("high", "high")).toBe("Work closely");
    expect(engageWords("medium", "low")).toBe("Keep satisfied");
    expect(engageWords("low", "high")).toBe("Keep informed");
    expect(engageWords("low", "low")).toBe("Check in now and then");
    expect(engageWords("high", null)).toBeNull();
  });
  it("describes a person and their decisions plainly", () => {
    expect(outsideSub({ role: "Sponsor", email: "dana@county.gov", phone: null, preferred_contact: "in_person" })).toBe("Sponsor · dana@county.gov · prefers in person");
    expect(outsideSub({ role: null, email: null, phone: null, preferred_contact: null })).toBe("");
    expect(decisionWords({ decisions_sent: 3, decisions_resolved: 2 })).toBe("Answered 2 of 3 decisions");
    expect(decisionWords({ decisions_sent: 1, decisions_resolved: 0 })).toBe("Answered 0 of 1 decision");
    expect(decisionWords({ decisions_sent: 0 })).toBeNull();
  });
});

describe("Team page: outside the team", () => {
  const DANA = { id: "s1", name: "Dana Reyes", role: "Sponsor", email: "dana@county.gov", phone: null, power_level: "high", interest_level: "high", preferred_contact: "email", notes: "Wants a short update every Friday.", decisions_sent: 2, decisions_resolved: 1 };
  const manager = () => mocks.getProject.mockResolvedValue({ project: { id: "p1", name: "Case system", can_manage: true } });

  it("lists people outside the team with their approach in words", async () => {
    mocks.listStakeholders.mockResolvedValue({ stakeholders: [DANA] });
    await render();
    expect(mocks.listStakeholders).toHaveBeenCalledWith("p1");
    expect(text()).toContain("Outside the team");
    expect(text()).toContain("Dana Reyes");
    expect(text()).toContain("Sponsor · dana@county.gov · prefers email");
    expect(text()).toContain("Answered 1 of 2 decisions");
    expect(text()).toContain("Work closely");
    expect(text()).toContain("Wants a short update every Friday.");
  });

  it("is view only for someone who can't manage the project", async () => {
    mocks.listStakeholders.mockResolvedValue({ stakeholders: [DANA] });
    await render();
    expect(button("Edit Dana Reyes")).toBeUndefined();
    expect(button("Add a person")).toBeUndefined();
    expect(text()).toContain("Dana Reyes");
  });

  it("adds a person; every field has a label; contact and notes are saved too", async () => {
    manager();
    await render();
    expect(text()).toContain("Add your sponsor first");
    await click(button("Add a person"));
    const form = q<HTMLFormElement>("form[aria-label='Add a person outside the team']");
    form.querySelectorAll("input, select, textarea").forEach((el) => {
      expect(form.querySelector(`label[for="${el.id}"]`)).not.toBeNull();
    });
    await choose(q<HTMLInputElement>("#nx-out-name-new"), "Dana Reyes");
    await choose(q<HTMLInputElement>("#nx-out-role-new"), "Sponsor");
    await choose(q<HTMLSelectElement>("#nx-out-power-new"), "high");
    await choose(q<HTMLSelectElement>("#nx-out-interest-new"), "low");
    expect(text()).toContain("Suggested approach: keep satisfied.");
    await choose(q<HTMLSelectElement>("#nx-out-contact-new"), "phone");
    await submit(form);
    expect(mocks.createStakeholder).toHaveBeenCalledWith("p1", "Dana Reyes", undefined, "Sponsor", undefined, "high", "low");
    expect(mocks.updateStakeholder).toHaveBeenCalledWith("s9", { preferred_contact: "phone", notes: null });
    expect(document.body.textContent).toContain("Dana Reyes was added");
  });

  it("edits a person and can clear a field", async () => {
    manager();
    mocks.listStakeholders.mockResolvedValue({ stakeholders: [DANA] });
    await render();
    await click(button("Edit Dana Reyes"));
    await choose(q<HTMLInputElement>("#nx-out-email-s1"), "");
    await submit(q<HTMLFormElement>("form[aria-label='Edit Dana Reyes']"));
    expect(mocks.updateStakeholder).toHaveBeenCalledWith("s1", expect.objectContaining({ name: "Dana Reyes", email: null, power_level: "high" }));
  });

  it("asks before removing, then offers Undo", async () => {
    manager();
    mocks.listStakeholders.mockResolvedValue({ stakeholders: [DANA] });
    await render();
    await click(button("Remove Dana Reyes"));
    expect(text()).toContain("Remove Dana Reyes from this project?");
    expect(mocks.deleteStakeholder).not.toHaveBeenCalled();
    const confirm = [...container.querySelectorAll(".nx-confirm button")].find((b) => b.textContent === "Remove Dana Reyes") as HTMLButtonElement;
    await click(confirm);
    expect(mocks.deleteStakeholder).toHaveBeenCalledWith("s1");
    expect(document.body.textContent).toContain("They are in the Trash");
  });

  it("shows a kind message with a retry when the list doesn't load", async () => {
    mocks.listStakeholders.mockRejectedValueOnce(new Error("x"));
    await render();
    expect(text()).toContain("This list didn't load.");
    await click(button("Try again"));
    expect(mocks.listStakeholders).toHaveBeenCalledTimes(2);
  });
});
