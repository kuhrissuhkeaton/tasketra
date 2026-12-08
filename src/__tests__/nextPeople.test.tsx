// @vitest-environment jsdom
//
// The new app (src/next): People (mockup A2), with the server calls mocked.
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
  getWorkspaceSummary: vi.fn(), getPeople: vi.fn(), setWorkspaceMemberRole: vi.fn(), removeWorkspaceMember: vi.fn(),
  inviteToWorkspace: vi.fn(), resendWorkspaceInvite: vi.fn(), revokeWorkspaceInvite: vi.fn(), resolveSuspendedInvite: vi.fn(),
  renameWorkspace: vi.fn(), respondToWorkspaceInvite: vi.fn(), getOwnerMapping: vi.fn(), confirmOwnerMapping: vi.fn(), undoOwnerMapping: vi.fn(),
  transferWorkspaceOwnership: vi.fn(),
};
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import People from "../next/pages/People";
import { ToastProvider } from "../next/Toast";
import { MAIN_NAV } from "../next/nav";
import { FIVE_ROLES, initialsOf, inviteWords, kindMessage, parseEmails, roleLabel, sortByFiveRoles, sortMembers } from "../next/people";

const member = (o: any) => ({ email: null, role: "member", isCreator: false, joinedAt: "2026-11-02T10:00:00Z", ...o });
const MEMBERS = [
  member({ rowId: "m3", userId: "u3", name: "Lee Morgan", email: "lee@example.com" }),
  member({ rowId: "m1", userId: "u1", name: "Jordan Lee", email: "jordan@example.com", role: "admin", isCreator: true }),
  member({ rowId: "m2", userId: "u2", name: "Maria Santos", email: "maria@example.com", role: "admin" }),
];
const INVITED = [
  { rowId: "i1", email: "alex@vendor.com", userId: null, invitedAt: "2026-12-04T10:00:00Z", expiresAt: "2026-12-18T10:00:00Z", invitedByName: "Jordan Lee", suspended: false },
  { rowId: "i2", email: "sam@example.com", userId: null, invitedAt: "2026-11-20T10:00:00Z", expiresAt: "2026-12-20T10:00:00Z", invitedByName: "Pat", suspended: true },
];
const payload = (o: any = {}) => ({
  workspace: { id: "w1", name: "Case team", displayName: "Case team", createdBy: "u1", cap: 10, seatsUsed: 3 },
  myRole: "admin", isCreator: true, members: MEMBERS, invited: INVITED, mappingPending: 2, ...o,
});
const SUMMARY = { ownWorkspace: { workspaceId: "w1", displayName: "Case team", name: "Case team", role: "admin", isCreator: true }, memberships: [], invitations: [] };

describe("people helpers", () => {
  it("puts the owner first, then Admins, then Members", () => {
    expect(sortMembers(MEMBERS as any).map((m) => m.name)).toEqual(["Jordan Lee", "Maria Santos", "Lee Morgan"]);
    expect(roleLabel(MEMBERS[1] as any)).toBe("Owner");
    expect(roleLabel(MEMBERS[2] as any)).toBe("Admin");
  });

  it("reads emails typed or pasted any way, and flags the ones that are not emails", () => {
    expect(parseEmails("a@x.com, b@y.org\nnot-an-email; <c@z.io> A@x.com")).toEqual({ valid: ["a@x.com", "b@y.org", "c@z.io"], invalid: ["not-an-email"] });
  });

  it("describes invitations and initials in plain words", () => {
    expect(inviteWords(INVITED[0] as any)).toBe("Invited by Jordan Lee on Dec 4. The link works until Dec 18.");
    expect(inviteWords(INVITED[1] as any)).toContain("who has left");
    expect(initialsOf("Maria Santos")).toBe("MS");
    expect(initialsOf("alex@vendor.com")).toBe("A");
  });

  it("passes on the server's plain messages and hides technical ones", () => {
    expect(kindMessage(new Error("This workspace needs at least one Admin. Promote someone else first."), "x")).toContain("at least one Admin");
    expect(kindMessage(new Error("workspaceId and rowId are required."), "Try again.")).toBe("Try again.");
  });

  it("is a ready page in the main nav", () => {
    expect(MAIN_NAV.find((n) => n.label === "People")!.ready).toBe(true);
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
  mocks.getWorkspaceSummary.mockResolvedValue(SUMMARY);
  mocks.getPeople.mockResolvedValue(payload());
  mocks.setWorkspaceMemberRole.mockResolvedValue({ ok: true });
  mocks.removeWorkspaceMember.mockResolvedValue({ ok: true, unassignedOpenTasks: 3 });
  mocks.inviteToWorkspace.mockResolvedValue({ ok: true, toast: "" });
  mocks.revokeWorkspaceInvite.mockResolvedValue({ ok: true });
  mocks.getOwnerMapping.mockResolvedValue({
    preview: [{ ownerText: "Maria", taskCount: 4, projectNames: ["Case system"], kind: "candidate", candidate: { userId: "u2", name: "Maria Santos", rule: "first", ruleLabel: "Same first name as Maria Santos." }, stakeholderName: null }],
    sorted: [],
  });
  mocks.confirmOwnerMapping.mockResolvedValue({ ok: true, batchId: "b1", tasksWritten: 4 });
  mocks.undoOwnerMapping.mockResolvedValue({ ok: true, reverted: 4 });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function render() {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/next/people"]}><ToastProvider><Routes><Route path="/next/people" element={<People />} /><Route path="/next" element={<p>home</p>} /></Routes></ToastProvider></MemoryRouter>);
  });
  for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const text = () => container.textContent ?? "";
const button = (match: string) => [...container.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").includes(match)) as HTMLButtonElement;
async function settle() { for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); }
async function click(el: HTMLElement) { await act(async () => { el.click(); }); await settle(); }
async function choose(el: HTMLSelectElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await settle();
}

async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

describe("People page", () => {
  it("lists the team with roles, invites, and what each role can do", async () => {
    await render();
    expect(text()).toContain("Case team");
    expect(text()).toContain("3 of 10 member spots used");
    expect(text()).toContain("Jordan Lee (you)");
    expect(text()).toContain("Owner");
    expect(text()).toContain("alex@vendor.com");
    expect(text()).toContain("What each role can do");
    expect(container.querySelector('select[aria-label="Role for Maria Santos"]')).not.toBeNull();
    // You cannot change your own role, or remove yourself as the owner.
    expect(container.querySelector('select[aria-label="Role for Jordan Lee"]')).toBeNull();
    expect(button("Leave")).toBeUndefined();
  });

  it("changes a role in one step, with Undo", async () => {
    await render();
    await choose(container.querySelector('select[aria-label="Role for Lee Morgan"]') as HTMLSelectElement, "admin");
    expect(mocks.setWorkspaceMemberRole).toHaveBeenCalledWith("w1", "m3", "admin");
    expect(text()).toContain("Lee Morgan is now an Admin");
    await click(button("Undo"));
    expect(mocks.setWorkspaceMemberRole).toHaveBeenLastCalledWith("w1", "m3", "member");
  });

  it("puts the role back and says why when the server says no", async () => {
    mocks.setWorkspaceMemberRole.mockRejectedValue(new Error("This workspace needs at least one Admin. Promote someone else first."));
    await render();
    const select = container.querySelector('select[aria-label="Role for Maria Santos"]') as HTMLSelectElement;
    await choose(select, "member");
    expect(select.value).toBe("admin");
    expect(text()).toContain("needs at least one Admin");
  });

  it("asks before removing someone, and says what happened to their tasks", async () => {
    await render();
    await click(button("Remove Lee Morgan"));
    expect(text()).toContain("They lose access to its projects right away");
    expect(mocks.removeWorkspaceMember).not.toHaveBeenCalled();
    await click([...container.querySelectorAll("button")].find((b) => b.textContent === "Remove Lee Morgan")!);
    expect(mocks.removeWorkspaceMember).toHaveBeenCalledWith("w1", "m3");
    expect(text()).toContain("3 open tasks now have no owner.");
  });

  it("can cancel a removal", async () => {
    await render();
    await click(button("Remove Lee Morgan"));
    await click(button("Cancel"));
    expect(text()).not.toContain("They lose access");
    expect(mocks.removeWorkspaceMember).not.toHaveBeenCalled();
  });

  it("invites several people at once and points out a bad address", async () => {
    await render();
    await choose(container.querySelector("#nx-invite-emails") as HTMLTextAreaElement, "a@x.com, b@y.org, oops");
    expect(button("Send 2 invitations")).toBeDefined();
    await click(button("Send 2 invitations"));
    expect(mocks.inviteToWorkspace).toHaveBeenCalledTimes(2);
    expect(mocks.inviteToWorkspace).toHaveBeenCalledWith("w1", "b@y.org");
    expect(text()).toContain("2 invitations sent");
    expect(text()).toContain("oops: this does not look like an email address.");
  });

  it("withdraws an invitation, and offers to resend one from a former member as yours", async () => {
    await render();
    expect(button("Resend as mine")).toBeDefined();
    await click([...container.querySelectorAll("button")].find((b) => b.textContent === "Withdraw")!);
    expect(mocks.revokeWorkspaceInvite).toHaveBeenCalledWith("w1", "i1");
    expect(text()).toContain("Invitation withdrawn");
  });

  it("matches a typed owner name to a person, with Undo", async () => {
    await render();
    await click(button("Review 2 names"));
    expect(text()).toContain('"Maria"');
    await click(button("Yes, that is Maria Santos"));
    expect(mocks.confirmOwnerMapping).toHaveBeenCalledWith("w1", "Maria", "member", "u2");
    expect(text()).toContain('"Maria" is now Maria Santos');
    await click(button("Undo"));
    expect(mocks.undoOwnerMapping).toHaveBeenCalledWith("b1");
  });

  it("hands the team to another Admin: password, then one plain confirmation", async () => {
    mocks.transferWorkspaceOwnership.mockResolvedValue({ ok: true });
    await render();
    expect(text()).not.toContain("classic People page");
    const to = container.querySelector("#nx-handover-to") as HTMLSelectElement;
    // Only other Admins can take the team; Members are not offered.
    expect([...to.options].map((o) => o.textContent)).toEqual(["Choose an Admin", "Maria Santos"]);
    expect((container.querySelector('label[for="nx-handover-password"]') as HTMLElement).textContent).toBe("Your password");
    expect(button("Hand over the team").disabled).toBe(true);
    await choose(to, "u2");
    await type(container.querySelector("#nx-handover-password") as HTMLInputElement, "secret");
    await click(button("Hand over the team"));
    expect(mocks.transferWorkspaceOwnership).not.toHaveBeenCalled();
    expect(text()).toContain("Make Maria Santos the owner of Case team? You will stay on as an Admin.");
    await click(button("Yes, make Maria Santos the owner"));
    expect(mocks.transferWorkspaceOwnership).toHaveBeenCalledWith("w1", "u2", "secret");
    expect(text()).toContain("Maria Santos now owns Case team");
  });

  it("can cancel a hand-over, and says so plainly when the password is wrong", async () => {
    mocks.transferWorkspaceOwnership.mockRejectedValue(new Error("That password isn't right."));
    await render();
    await choose(container.querySelector("#nx-handover-to") as HTMLSelectElement, "u2");
    await type(container.querySelector("#nx-handover-password") as HTMLInputElement, "wrong");
    await click(button("Hand over the team"));
    await click(button("Cancel"));
    expect(text()).not.toContain("Make Maria Santos the owner");
    await click(button("Hand over the team"));
    await click(button("Yes, make Maria Santos the owner"));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("That password isn't right.");
    expect(button("Hand over the team")).toBeDefined();
  });

  it("explains what to do first when there is no other Admin", async () => {
    mocks.getPeople.mockResolvedValue(payload({ members: [MEMBERS[0], MEMBERS[1]] }));
    await render();
    expect(text()).toContain("Make someone an Admin first");
    expect(container.querySelector("#nx-handover-to")).toBeNull();
  });

  it("shows the hand-over only to the owner, and not while paused", async () => {
    mocks.getPeople.mockResolvedValue(payload({ isCreator: false }));
    currentUser = { ...currentUser, id: "u2" };
    await render();
    expect(text()).not.toContain("Hand over the team");
    act(() => root.unmount());
    root = createRoot(container);
    mocks.getPeople.mockResolvedValue(payload());
    currentUser = { ...currentUser, id: "u1", plan: "paused" };
    await render();
    expect(text()).not.toContain("Hand over the team");
  });

  it("is view only for Members", async () => {
    mocks.getPeople.mockResolvedValue(payload({ myRole: "member", isCreator: false }));
    currentUser = { ...currentUser, id: "u3" };
    await render();
    expect(container.querySelector("select[aria-label^='Role for']")).toBeNull();
    expect(container.querySelector("#nx-invite-emails")).toBeNull();
    expect(text()).not.toContain("Task owners to match");
    expect(button("Leave")).toBeDefined();
  });

  it("is view only while paused", async () => {
    currentUser = { ...currentUser, plan: "paused" };
    await render();
    expect(container.querySelector("select[aria-label^='Role for']")).toBeNull();
    expect(container.querySelector("#nx-invite-emails")).toBeNull();
  });

  it("shows invitations for you when you are not on a team yet", async () => {
    mocks.getWorkspaceSummary.mockResolvedValue({ ownWorkspace: null, memberships: [], invitations: [{ workspaceId: "w9", displayName: "Pilot team", inviterName: "Dana", invitedAt: "2026-12-01" }] });
    mocks.respondToWorkspaceInvite.mockResolvedValue({ ok: true });
    await render();
    expect(text()).toContain("You are not on a team yet");
    expect(text()).toContain("Dana invited you to join Pilot team.");
    await click(button("Join Pilot team"));
    expect(mocks.respondToWorkspaceInvite).toHaveBeenCalledWith("w9", true);
  });

  describe("with the five roles switched on", () => {
    const FIVE = [
      member({ rowId: "m3", userId: "u3", name: "Lee Morgan", email: "lee@example.com", accessRole: "team_member" }),
      member({ rowId: "m1", userId: "u1", name: "Jordan Lee", email: "jordan@example.com", role: "admin", isCreator: true, accessRole: "admin" }),
      member({ rowId: "m2", userId: "u2", name: "Maria Santos", email: "maria@example.com", accessRole: "project_manager" }),
      member({ rowId: "m4", userId: "u4", name: "Samira Okafor", email: "samira@example.com", accessRole: "stakeholder" }),
    ];
    const on = () => payload({ rolesOn: true, members: FIVE, invited: [{ ...INVITED[0], accessRole: "guest" }] });

    it("shows each person's role and all five roles in plain words", async () => {
      mocks.getPeople.mockResolvedValue(on());
      await render();
      expect(sortByFiveRoles(FIVE as any).map((m) => m.name)).toEqual(["Jordan Lee", "Maria Santos", "Lee Morgan", "Samira Okafor"]);
      const select = container.querySelector('select[aria-label="Role for Samira Okafor"]') as HTMLSelectElement;
      expect(select.value).toBe("stakeholder");
      expect([...select.options].map((o) => o.textContent)).toEqual(["Admin", "Project manager", "Team member", "Stakeholder", "Guest"]);
      for (const r of FIVE_ROLES) expect(text()).toContain(r.can);
      expect(text()).toContain("Joins as Guest.");
    });

    it("changes a role to any of the five, with Undo", async () => {
      mocks.getPeople.mockResolvedValue(on());
      await render();
      await choose(container.querySelector('select[aria-label="Role for Lee Morgan"]') as HTMLSelectElement, "stakeholder");
      expect(mocks.setWorkspaceMemberRole).toHaveBeenCalledWith("w1", "m3", "stakeholder");
      expect(text()).toContain("Lee Morgan is now Stakeholder");
      await click(button("Undo"));
      expect(mocks.setWorkspaceMemberRole).toHaveBeenLastCalledWith("w1", "m3", "team_member");
    });

    it("invites with a chosen role, Team member unless changed, and explains it", async () => {
      mocks.getPeople.mockResolvedValue(on());
      await render();
      const role = container.querySelector("#nx-invite-role") as HTMLSelectElement;
      expect(role.value).toBe("team_member");
      expect(role.getAttribute("aria-describedby")).toBe("nx-invite-role-help");
      await choose(role, "guest");
      expect(container.querySelector("#nx-invite-role-help")!.textContent).toContain("ends after 30 days");
      await choose(container.querySelector("#nx-invite-emails") as HTMLTextAreaElement, "v@vendor.com");
      await click(button("Send invitation"));
      expect(mocks.inviteToWorkspace).toHaveBeenCalledWith("w1", "v@vendor.com", "guest");
    });

    it("switched off, there is no role choice when inviting", async () => {
      await render();
      expect(container.querySelector("#nx-invite-role")).toBeNull();
      expect(text()).toContain("Everyone joins as a Member");
    });
  });

  it("shows a kind message when it will not load", async () => {
    mocks.getPeople.mockRejectedValue(new Error("down"));
    await render();
    expect(button("Try again")).toBeDefined();
  });
});
