import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { getRolesMode, setFlagForTests } from "../../lib/flags.ts";
import { getVisibility, hasProjectAccess, hasProjectAccessToday, isProjectManager, projectAccessCondition } from "../../lib/ownership.ts";
import { asUser, jsonBody } from "./fixtures.ts";
import projectsHandler from "../projects.mts";
import { checkProject, projectRole, type ProjectAction } from "../../lib/roles.ts";

// Five roles, step 2 (draft migration 20261213120000_add_roles): the
// central "what can this person do here?" check, against the throwaway
// test Postgres. Step 3, batch 1: the shared access helpers ask it too.

type U = { id: string; email: string };
const can = (u: U, projectId: string, action: ProjectAction) =>
  checkProject(db(), u.id, projectId, action, () =>
    action === "manage_project" ? isProjectManager(u.id, projectId) : hasProjectAccess(u.id, projectId));
const what = async (u: U, projectId: string) => {
  const out: Record<string, boolean> = {};
  for (const a of ["view", "edit_plan", "update_own_task", "raise_risk", "approve", "manage_project", "invite"] as ProjectAction[]) {
    out[a] = await can(u, projectId, a);
  }
  return out;
};
const ALL = { view: true, edit_plan: true, update_own_task: true, raise_risk: true, approve: true, manage_project: true, invite: true };
const NONE = { view: false, edit_plan: false, update_own_task: false, raise_risk: false, approve: false, manage_project: false, invite: false };

async function joinWorkspace(wsId: string, u: U, role: "admin" | "member", accessRole: string | null = null) {
  await db().sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, access_role, status, joined_at)
    VALUES (${wsId}, ${u.id}, ${u.email}, ${role}, ${accessRole}, 'active', now())
  `;
}
async function addToProject(projectId: string, u: U, accessRole: string | null = null, expires: string | null = null) {
  await db().sql`
    INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at, access_role, access_expires_at)
    VALUES (${projectId}, ${u.id}, ${u.email}, 'active', now(), ${accessRole}, ${expires})
  `;
}

async function world() {
  const admin = await createTestUser("admin@example.com");
  const member = await createTestUser("member@example.com");
  const [ws] = await db().sql`INSERT INTO workspaces (created_by) VALUES (${admin.id}) RETURNING id`;
  await joinWorkspace(ws.id, admin, "admin");
  await joinWorkspace(ws.id, member, "member");
  const project = await createTestProject(admin.id, "Case system");
  await db().sql`UPDATE projects SET workspace_id = ${ws.id} WHERE id = ${project.id}`;
  await setFlagForTests(db(), "access_mode", "v2");
  return { admin, member, wsId: ws.id as string, project };
}

describe("five roles: the central check", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("the switch is off unless it says exactly 'on'", async () => {
    expect(await getRolesMode(db())).toBe("off"); // no row at all
    await setFlagForTests(db(), "roles_mode", "ON");
    expect(await getRolesMode(db())).toBe("off");
    await setFlagForTests(db(), "roles_mode", "on");
    expect(await getRolesMode(db())).toBe("on");
  });

  it("switched off, every answer is exactly today's, whatever roles are stored", async () => {
    const { member, project, wsId } = await world();
    await db().sql`UPDATE workspace_members SET access_role = 'guest' WHERE workspace_id = ${wsId} AND user_id = ${member.id}`;
    await setFlagForTests(db(), "roles_mode", "off");
    // Today a workspace Member can do everything but project settings.
    expect(await what(member, project.id)).toEqual({ ...ALL, manage_project: false });
  });

  describe("switched on", () => {
    const on = () => setFlagForTests(db(), "roles_mode", "on");

    it("Admins can do everything; today's Members become Project managers but cannot change others' project settings", async () => {
      const { admin, member, project } = await world();
      await on();
      expect(await what(admin, project.id)).toEqual(ALL);
      expect(await projectRole(db(), member.id, project.id)).toBe("project_manager");
      expect(await what(member, project.id)).toEqual({ ...ALL, manage_project: false });
    });

    it("a Project manager on that one project can change its settings", async () => {
      const { member, project } = await world();
      await addToProject(project.id, member, "project_manager");
      await on();
      expect((await what(member, project.id)).manage_project).toBe(true);
    });

    it("Team members see only projects they are added to; there they update their tasks and raise risks", async () => {
      const { wsId, project } = await world();
      const lee = await createTestUser("lee@example.com");
      await joinWorkspace(wsId, lee, "member", "team_member");
      await on();
      expect(await what(lee, project.id)).toEqual(NONE);
      await addToProject(project.id, lee);
      expect(await what(lee, project.id)).toEqual({ ...NONE, view: true, update_own_task: true, raise_risk: true });
    });

    it("Stakeholders can view and approve, but not change the plan", async () => {
      const { project } = await world();
      const sam = await createTestUser("sam@example.com");
      await addToProject(project.id, sam, "stakeholder");
      await on();
      expect(await what(sam, project.id)).toEqual({ ...NONE, view: true, approve: true });
    });

    it("Guests can only view, and only until their access ends", async () => {
      const { project } = await world();
      const alex = await createTestUser("alex@example.com");
      await addToProject(project.id, alex, "guest", new Date(Date.now() + 86400000).toISOString());
      await on();
      expect(await what(alex, project.id)).toEqual({ ...NONE, view: true });
      await db().sql`UPDATE project_members SET access_expires_at = now() - interval '1 minute' WHERE user_id = ${alex.id}`;
      expect(await what(alex, project.id)).toEqual(NONE);
    });

    it("someone invited to one project before roles keeps full edit rights there (not its settings)", async () => {
      const { project } = await world();
      const outside = await createTestUser("outside@example.com");
      await addToProject(project.id, outside); // empty role, not in the workspace
      await on();
      expect(await what(outside, project.id)).toEqual({ ...ALL, manage_project: false });
    });

    it("the project's creator can always change its settings", async () => {
      const owner = await createTestUser("solo@example.com");
      const project = await createTestProject(owner.id, "Solo project");
      await on();
      expect(await what(owner, project.id)).toEqual(ALL);
    });

    it("roles never open a project today's rule hides", async () => {
      const { member, project } = await world();
      const stranger = await createTestUser("stranger@example.com");
      await on();
      expect(await what(stranger, project.id)).toEqual(NONE);
      // With workspace sharing off, a workspace Project manager does not see it either.
      await setFlagForTests(db(), "access_mode", "legacy");
      expect(await what(member, project.id)).toEqual(NONE);
    });
  });

  it("the database refuses a role that is not one of the five", async () => {
    const { project } = await world();
    const u = await createTestUser("odd@example.com");
    await expect(addToProject(project.id, u, "owner")).rejects.toThrow();
  });

  describe("step 3, batch 1: the shared access helpers follow the switch", () => {
    // A small workspace with every kind of person in it, and three projects.
    async function crowd() {
      const w = await world();
      const other = await createTestProject(w.admin.id, "Other project");
      await db().sql`UPDATE projects SET workspace_id = ${w.wsId} WHERE id = ${other.id}`;
      const outsiderOwned = await createTestUser("own@example.com");
      const mine = await createTestProject(outsiderOwned.id, "Not in the workspace");
      const lee = await createTestUser("lee@example.com");
      await joinWorkspace(w.wsId, lee, "member", "team_member");
      await addToProject(w.project.id, lee);
      const sam = await createTestUser("sam@example.com");
      await addToProject(w.project.id, sam, "stakeholder");
      const alex = await createTestUser("alex@example.com");
      await addToProject(w.project.id, alex, "guest", new Date(Date.now() + 86400000).toISOString());
      await addToProject(other.id, alex, "guest", new Date(Date.now() - 60000).toISOString()); // ended
      const demoted = await createTestUser("demoted@example.com");
      await joinWorkspace(w.wsId, demoted, "admin", "stakeholder"); // old Admin, now a Stakeholder
      const people = [w.admin, w.member, lee, sam, alex, demoted, outsiderOwned];
      return { ...w, other, mine, people, projects: [w.project.id, other.id, mine.id] };
    }
    const listed = async (u: U) => {
      const v = await getVisibility(db());
      const rows = await db().sql`SELECT p.id FROM projects p WHERE ${projectAccessCondition(db(), v, u.id)}`;
      return rows.map((r: any) => r.id as string).sort();
    };
    const opened = async (u: U, ids: string[]) => {
      const out: string[] = [];
      for (const id of ids) if (await hasProjectAccess(u.id, id)) out.push(id);
      return out.sort();
    };

    for (const mode of ["off", "on"]) {
      for (const access of ["legacy", "v2"]) {
        it(`lists and single-project checks always agree (roles ${mode}, workspace sharing ${access})`, async () => {
          const c = await crowd();
          await setFlagForTests(db(), "roles_mode", mode);
          await setFlagForTests(db(), "access_mode", access);
          for (const u of c.people) expect(await listed(u), u.email).toEqual(await opened(u, c.projects));
        });
      }
    }

    it("with roles on, nobody sees more than today, and limited roles see only their projects", async () => {
      const c = await crowd();
      await setFlagForTests(db(), "roles_mode", "on");
      for (const u of c.people) {
        for (const id of c.projects) {
          if (await hasProjectAccess(u.id, id)) expect(await hasProjectAccessToday(u.id, id), `${u.email} widened`).toBe(true);
        }
      }
      const [lee, sam, alex, demoted] = c.people.slice(2);
      expect(await opened(lee, c.projects)).toEqual([c.project.id]);
      expect(await opened(sam, c.projects)).toEqual([c.project.id]);
      expect(await opened(alex, c.projects)).toEqual([c.project.id]); // the ended one is gone
      expect(await opened(demoted, c.projects)).toEqual([]);         // a workspace Stakeholder sees only projects they are added to
      expect((await opened(c.member, c.projects)).sort()).toEqual([c.project.id, c.other.id].sort());
    });

    it("the projects list page follows the same rule", async () => {
      const c = await crowd();
      const names = async (u: U) => {
        const res = await projectsHandler(asUser(u as any, { method: "GET", url: "https://tasketra.com/api/projects" }));
        const body = await jsonBody<any>(res);
        return (body.projects as any[]).map((p) => p.name).sort();
      };
      const lee = c.people[2];
      expect(await names(lee)).toEqual(["Case system", "Other project"]); // today: the whole workspace
      await setFlagForTests(db(), "roles_mode", "on");
      expect(await names(lee)).toEqual(["Case system"]);
      await setFlagForTests(db(), "roles_mode", "off"); // switching off undoes it at once
      expect(await names(lee)).toEqual(["Case system", "Other project"]);
    });

    it("project settings: with roles on, only an Admin, the creator, or a Project manager on that project", async () => {
      const c = await crowd();
      const owner = c.people[6];
      // Today (switch off): the creator and workspace Admins.
      expect(await isProjectManager(c.member.id, c.project.id)).toBe(false);
      expect(await isProjectManager(c.admin.id, c.project.id)).toBe(true);
      await setFlagForTests(db(), "roles_mode", "on");
      expect(await isProjectManager(c.admin.id, c.project.id)).toBe(true);
      expect(await isProjectManager(c.member.id, c.project.id)).toBe(false);
      expect(await isProjectManager(owner.id, c.mine.id)).toBe(true);
      expect(await isProjectManager(c.people[5].id, c.project.id)).toBe(false); // the demoted old Admin
      await addToProject(c.project.id, c.member, "project_manager");
      expect(await isProjectManager(c.member.id, c.project.id)).toBe(true);
    });
  });
});
