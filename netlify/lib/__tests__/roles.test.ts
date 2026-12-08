import { describe, it, expect } from "vitest";
import {
  ROLES, ROLE_LABELS, ROLE_SUMMARIES, asRole, canInviteAs, guestExpiry, roleCan, seesWholeWorkspace,
  strongest, workspaceRoleCan, workspaceRoleOf, type ProjectAction, type Role,
} from "../roles.ts";

// Five roles (plan approved Dec 8, 2026): the table of who can do what.
// If any cell here changes, the plan changes with it.

const ACTIONS: ProjectAction[] = ["view", "edit_plan", "update_own_task", "raise_risk", "approve", "manage_project", "invite"];
const TABLE: Record<Role, ProjectAction[]> = {
  admin: ACTIONS,
  project_manager: ACTIONS,
  team_member: ["view", "update_own_task", "raise_risk"],
  stakeholder: ["view", "approve"],
  guest: ["view"],
};

describe("five roles: the table", () => {
  it("each role can do exactly what the plan says, and nothing else", () => {
    for (const role of ROLES) {
      for (const action of ACTIONS) {
        expect(roleCan(role, action), `${role} ${action}`).toBe(TABLE[role].includes(action));
      }
    }
  });

  it("no role means no access at all", () => {
    for (const action of ACTIONS) expect(roleCan(null, action)).toBe(false);
    expect(workspaceRoleCan(null, "create_project")).toBe(false);
  });

  it("only Admins manage the workspace; Admins and Project managers create projects", () => {
    expect(ROLES.filter((r) => workspaceRoleCan(r, "manage_workspace"))).toEqual(["admin"]);
    expect(ROLES.filter((r) => workspaceRoleCan(r, "create_project"))).toEqual(["admin", "project_manager"]);
    expect(ROLES.filter((r) => workspaceRoleCan(r, "invite"))).toEqual(["admin", "project_manager"]);
  });

  it("Admins invite as anything; Project managers only as Team member, Stakeholder or Guest (decision 3)", () => {
    for (const target of ROLES) expect(canInviteAs("admin", target)).toBe(true);
    expect(ROLES.filter((t) => canInviteAs("project_manager", t))).toEqual(["team_member", "stakeholder", "guest"]);
    for (const r of ["team_member", "stakeholder", "guest", null] as const) {
      for (const target of ROLES) expect(canInviteAs(r, target)).toBe(false);
    }
  });

  it("an unrecognised role is read-only, never more", () => {
    expect(asRole("owner")).toBe("guest");
    expect(asRole("ADMIN")).toBe("guest");
    expect(asRole(undefined)).toBe("guest");
    expect(asRole("stakeholder")).toBe("stakeholder");
  });

  it("empty means today: Admin stays Admin, Member becomes Project manager (decision 1)", () => {
    expect(workspaceRoleOf({ role: "admin", access_role: null })).toBe("admin");
    expect(workspaceRoleOf({ role: "member", access_role: null })).toBe("project_manager");
    expect(workspaceRoleOf({ role: "admin", access_role: "team_member" })).toBe("team_member");
  });

  it("only Admins and Project managers see the whole workspace", () => {
    expect(ROLES.filter(seesWholeWorkspace)).toEqual(["admin", "project_manager"]);
  });

  it("the strongest of several grants wins", () => {
    expect(strongest([null, "guest", "team_member"])).toBe("team_member");
    expect(strongest(["project_manager", "admin", null])).toBe("admin");
    expect(strongest([null, null])).toBeNull();
  });

  it("guests get 30 days by default (decision 4)", () => {
    const from = new Date("2026-12-08T12:00:00Z");
    expect(guestExpiry(from).toISOString()).toBe("2027-01-07T12:00:00.000Z");
  });

  it("every role has a label and a plain-words summary", () => {
    for (const r of ROLES) {
      expect(ROLE_LABELS[r]).toBeTruthy();
      expect(ROLE_SUMMARIES[r].length).toBeGreaterThan(20);
    }
  });
});
