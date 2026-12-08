import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { setFlagForTests } from "../../lib/flags.ts";
import { INVITE_LIMIT_REFUSAL, ROLE_REFUSALS, parseRoleChoice, GUEST_DEFAULT_DAYS } from "../../lib/roles.ts";
import decisionsHandler from "../decisions.mts";
import changeRequestsHandler from "../change-requests.mts";
import membersHandler from "../members.mts";
import workspaceHandler from "../workspace.mts";

// Five roles, step 3 batch 3: approvals and invitations (draft migration
// 20261213120000_add_roles). Against the throwaway test Postgres only.

const API = "https://tasketra.com/api";
type U = { id: string; email: string; cookie: string };
const call = async (h: (r: Request) => Promise<Response>, u: U, method: string, path: string, body?: unknown) => {
  const res = await h(asUser(u, { method, url: `${API}${path}`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};

async function world() {
  const creator = await createTestUser("creator@example.com");
  const project = await createTestProject(creator.id, "Case system");
  const add = async (email: string, role: string | null) => {
    const u = await createTestUser(email);
    const [row] = await db().sql`
      INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at, access_role)
      VALUES (${project.id}, ${u.id}, ${u.email}, 'active', now(), ${role}) RETURNING id
    `;
    return { ...u, rowId: row.id as string };
  };
  const pm = await add("pat@example.com", "project_manager");
  const team = await add("lee@example.com", "team_member");
  const stake = await add("sam@example.com", "stakeholder");
  const guest = await add("alex@example.com", "guest");
  const [decision] = await db().sql`
    INSERT INTO decision_requests (project_id, title, options, public_token, status)
    VALUES (${project.id}, 'Which vendor?', ${JSON.stringify(["Acme", "Globex"])}, 'tok-roles-approvals', 'open') RETURNING id
  `;
  const [cr] = await db().sql`
    INSERT INTO change_requests (project_id, title, requested_by) VALUES (${project.id}, 'Add a phase', 'Pat') RETURNING id
  `;
  return { creator, project, pm, team, stake, guest, decisionId: decision.id as string, crId: cr.id as string };
}

describe("five roles: approvals and invitations", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("switched off, approvals and invitations work exactly as today", async () => {
    const w = await world();
    // Anyone on the project may decide a change request today.
    expect((await call(changeRequestsHandler, w.guest, "PATCH", "/change-requests", { id: w.crId, status: "rejected" })).status).toBe(200);
    // Only the creator invites, and no role is stored.
    expect((await call(membersHandler, w.pm, "POST", "/members", { projectId: w.project.id, email: "new@example.com" })).status).toBe(404);
    const made = await call(membersHandler, w.creator, "POST", "/members", { projectId: w.project.id, email: "new@example.com", accessRole: "guest" });
    expect(made.status).toBe(201);
    const [row] = await db().sql`SELECT access_role, access_expires_at FROM project_members WHERE invited_email = 'new@example.com'`;
    expect(row).toEqual({ access_role: null, access_expires_at: null });
    // The member list carries no role fields.
    const list = await call(membersHandler, w.creator, "GET", `/members?projectId=${w.project.id}`);
    expect(list.body.members[0]).not.toHaveProperty("access_role");
    // Nor does the team's People list.
    const admin = await createTestUser("solo-admin@example.com");
    const [ws] = await db().sql`INSERT INTO workspaces (created_by) VALUES (${admin.id}) RETURNING id`;
    await db().sql`INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at) VALUES (${ws.id}, ${admin.id}, ${admin.email}, 'admin', 'active', now())`;
    const people = await call(workspaceHandler, admin, "GET", `/workspace?action=people&workspaceId=${ws.id}`);
    expect(people.body.rolesOn).toBeUndefined();
    expect(people.body.members[0]).not.toHaveProperty("accessRole");
  });

  describe("switched on", () => {
    beforeEach(async () => { await setFlagForTests(db(), "roles_mode", "on"); });

    it("Stakeholders confirm a decision but cannot rewrite it", async () => {
      const w = await world();
      const confirm = await call(decisionsHandler, w.stake, "PATCH", "/decisions", { id: w.decisionId, action: "confirm", chosenOption: "Acme" });
      expect(confirm.status).toBe(200);
      const edit = await call(decisionsHandler, w.stake, "PATCH", "/decisions", { id: w.decisionId, title: "Renamed" });
      expect(edit).toEqual({ status: 403, body: { error: ROLE_REFUSALS.edit_plan } });
    });

    it("Team members and guests cannot approve a decision", async () => {
      const w = await world();
      for (const u of [w.team, w.guest]) {
        const res = await call(decisionsHandler, u, "PATCH", "/decisions", { id: w.decisionId, action: "confirm", chosenOption: "Acme" });
        expect(res.status).toBe(403);
      }
    });

    it("Stakeholders approve or reject a change request; they do not raise or edit one", async () => {
      const w = await world();
      expect((await call(changeRequestsHandler, w.stake, "PATCH", "/change-requests", { id: w.crId, status: "approved" })).status).toBe(200);
      const edit = await call(changeRequestsHandler, w.stake, "PATCH", "/change-requests", { id: w.crId, title: "Renamed" });
      expect(edit.status).toBe(403);
      const raise = await call(changeRequestsHandler, w.stake, "POST", "/change-requests", { projectId: w.project.id, title: "Another" });
      expect(raise.status).toBe(403);
    });

    it("A Stakeholder named as CCB reviewer signs off; a Team member cannot", async () => {
      const w = await world();
      await db().sql`UPDATE project_members SET is_ccb_reviewer = true WHERE id IN (${w.stake.rowId}, ${w.team.rowId})`;
      expect((await call(changeRequestsHandler, w.stake, "PATCH", "/change-requests", { id: w.crId, ccbSignOff: true })).status).toBe(200);
      expect((await call(changeRequestsHandler, w.team, "PATCH", "/change-requests", { id: w.crId, ccbSignOff: true })).status).toBe(403);
    });

    it("Team members cannot raise a change request; Project managers can", async () => {
      const w = await world();
      expect((await call(changeRequestsHandler, w.team, "POST", "/change-requests", { projectId: w.project.id, title: "More scope" })).status).toBe(403);
      expect((await call(changeRequestsHandler, w.pm, "POST", "/change-requests", { projectId: w.project.id, title: "More scope" })).status).toBe(201);
    });

    it("A Project manager on the project invites a Team member, Stakeholder or Guest", async () => {
      const w = await world();
      for (const [email, role] of [["t@example.com", "team_member"], ["s@example.com", "stakeholder"], ["g@example.com", "guest"]]) {
        const res = await call(membersHandler, w.pm, "POST", "/members", { projectId: w.project.id, email, accessRole: role });
        expect(res.status).toBe(201);
        expect(res.body.member.access_role).toBe(role);
      }
    });

    it("No role chosen means Team member; a guest gets 30 days unless a date is set", async () => {
      const w = await world();
      const plain = await call(membersHandler, w.pm, "POST", "/members", { projectId: w.project.id, email: "t@example.com" });
      expect(plain.body.member.access_role).toBe("team_member");
      const g = await call(membersHandler, w.pm, "POST", "/members", { projectId: w.project.id, email: "g@example.com", accessRole: "guest" });
      const days = (new Date(g.body.member.access_expires_at).getTime() - Date.now()) / 86_400_000;
      expect(Math.round(days)).toBe(GUEST_DEFAULT_DAYS);
      const past = await call(membersHandler, w.pm, "POST", "/members", { projectId: w.project.id, email: "p@example.com", accessRole: "guest", accessExpiresAt: "2020-01-01" });
      expect(past).toEqual({ status: 400, body: { error: "Choose an end date in the future for this guest." } });
      const odd = await call(membersHandler, w.pm, "POST", "/members", { projectId: w.project.id, email: "o@example.com", accessRole: "boss" });
      expect(odd.status).toBe(400);
    });

    it("A Project manager cannot make Admins or Project managers; the creator invites like a Project manager", async () => {
      const w = await world();
      for (const role of ["admin", "project_manager"]) {
        const res = await call(membersHandler, w.pm, "POST", "/members", { projectId: w.project.id, email: `${role}@example.com`, accessRole: role });
        expect(res).toEqual({ status: 403, body: { error: INVITE_LIMIT_REFUSAL } });
      }
      expect((await call(membersHandler, w.creator, "POST", "/members", { projectId: w.project.id, email: "c@example.com", accessRole: "stakeholder" })).status).toBe(201);
    });

    it("Team members, Stakeholders and Guests cannot invite", async () => {
      const w = await world();
      for (const u of [w.team, w.stake, w.guest]) {
        const res = await call(membersHandler, u, "POST", "/members", { projectId: w.project.id, email: "x@example.com" });
        expect(res).toEqual({ status: 403, body: { error: ROLE_REFUSALS.invite } });
      }
    });

    it("A Project manager changes a Team member to Guest, but not another Project manager", async () => {
      const w = await world();
      const ok = await call(membersHandler, w.pm, "PATCH", "/members", { id: w.team.rowId, projectId: w.project.id, accessRole: "guest" });
      expect(ok.status).toBe(200);
      expect(ok.body.member.access_role).toBe("guest");
      expect(ok.body.member.access_expires_at).not.toBeNull();
      const other = await createTestUser("pm2@example.com");
      const [row] = await db().sql`
        INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at, access_role)
        VALUES (${w.project.id}, ${other.id}, ${other.email}, 'active', now(), 'project_manager') RETURNING id
      `;
      const refused = await call(membersHandler, w.pm, "PATCH", "/members", { id: row.id, projectId: w.project.id, accessRole: "team_member" });
      expect(refused).toEqual({ status: 403, body: { error: INVITE_LIMIT_REFUSAL } });
    });

    it("Someone added before roles keeps full rights until the creator gives them a role", async () => {
      const w = await world();
      const old = await createTestUser("before@example.com");
      const [row] = await db().sql`
        INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at)
        VALUES (${w.project.id}, ${old.id}, ${old.email}, 'active', now()) RETURNING id
      `;
      const list = await call(membersHandler, w.creator, "GET", `/members?projectId=${w.project.id}`);
      const shown = list.body.members.find((m: any) => m.id === row.id);
      expect(shown).toMatchObject({ access_role: "project_manager", access_role_set: false });
      // A Team member cannot set it; the creator can.
      expect((await call(membersHandler, w.team, "PATCH", "/members", { id: row.id, projectId: w.project.id, accessRole: "stakeholder" })).status).toBe(403);
      const set = await call(membersHandler, w.creator, "PATCH", "/members", { id: row.id, projectId: w.project.id, accessRole: "team_member" });
      expect(set.status).toBe(200);
      const again = await call(membersHandler, w.creator, "GET", `/members?projectId=${w.project.id}`);
      expect(again.body.members.find((m: any) => m.id === row.id)).toMatchObject({ access_role: "team_member", access_role_set: true });
    });

    it("The member list says which roles the viewer can give here", async () => {
      const w = await world();
      const give = async (u: U) => (await call(membersHandler, u, "GET", `/members?projectId=${w.project.id}`)).body.rolesYouCanGive;
      expect(await give(w.pm)).toEqual(["team_member", "stakeholder", "guest"]);
      expect(await give(w.creator)).toEqual(["team_member", "stakeholder", "guest"]);
      expect(await give(w.team)).toEqual([]);
      expect(await give(w.guest)).toEqual([]);
    });

    it("An ended guest can be given access again with a new date", async () => {
      const w = await world();
      await db().sql`UPDATE project_members SET access_expires_at = now() - interval '1 day' WHERE id = ${w.guest.rowId}`;
      const later = new Date(Date.now() + 10 * 86_400_000).toISOString();
      const res = await call(membersHandler, w.pm, "PATCH", "/members", { id: w.guest.rowId, projectId: w.project.id, accessRole: "guest", accessExpiresAt: later });
      expect(res.status).toBe(200);
      expect(new Date(res.body.member.access_expires_at).toISOString()).toBe(later);
    });

    it("The member list shows each role, with old rows shown as Project manager", async () => {
      const w = await world();
      await db().sql`UPDATE project_members SET access_role = NULL WHERE id = ${w.pm.rowId}`;
      const list = await call(membersHandler, w.creator, "GET", `/members?projectId=${w.project.id}`);
      const byEmail = Object.fromEntries(list.body.members.map((m: any) => [m.email, m.access_role]));
      expect(byEmail).toMatchObject({
        "pat@example.com": "project_manager", "lee@example.com": "team_member",
        "sam@example.com": "stakeholder", "alex@example.com": "guest",
      });
    });

    describe("in a workspace", () => {
      async function workspace() {
        const admin = await createTestUser("admin@example.com");
        const other = await createTestUser("member@example.com");
        const [ws] = await db().sql`INSERT INTO workspaces (created_by) VALUES (${admin.id}) RETURNING id`;
        const rows = await db().sql`
          INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
          VALUES (${ws.id}, ${admin.id}, ${admin.email}, 'admin', 'active', now()),
                 (${ws.id}, ${other.id}, ${other.email}, 'member', 'active', now())
          RETURNING id, user_id
        `;
        const rowOf = (u: U) => (rows.find((r: any) => r.user_id === u.id) as any).id as string;
        return { admin, other, workspaceId: ws.id as string, adminRow: rowOf(admin), otherRow: rowOf(other) };
      }

      it("An Admin invites with a role; the old column stays in step", async () => {
        const s = await workspace();
        const res = await call(workspaceHandler, s.admin, "POST", "/workspace?action=invite", { workspaceId: s.workspaceId, email: "new@example.com", role: "stakeholder" });
        expect(res.status).toBe(201);
        const [row] = await db().sql`SELECT role, access_role FROM workspace_members WHERE invited_email = 'new@example.com'`;
        expect(row).toEqual({ role: "member", access_role: "stakeholder" });
        const bad = await call(workspaceHandler, s.admin, "POST", "/workspace?action=invite", { workspaceId: s.workspaceId, email: "b@example.com", role: "boss" });
        expect(bad.status).toBe(400);
      });

      it("Changing a role keeps the old column in step: admin only for Admins", async () => {
        const s = await workspace();
        const role = async (r: string) => {
          const res = await call(workspaceHandler, s.admin, "POST", "/workspace?action=role", { workspaceId: s.workspaceId, rowId: s.otherRow, role: r });
          const [row] = await db().sql`SELECT role, access_role FROM workspace_members WHERE id = ${s.otherRow}`;
          return { status: res.status, row };
        };
        expect(await role("admin")).toEqual({ status: 200, row: { role: "admin", access_role: "admin" } });
        expect(await role("guest")).toEqual({ status: 200, row: { role: "member", access_role: "guest" } });
        expect(await role("member")).toEqual({ status: 200, row: { role: "member", access_role: "project_manager" } });
      });

      it("The People list carries each role; rows with no role yet read as today", async () => {
        const s = await workspace();
        await db().sql`UPDATE workspace_members SET access_role = 'stakeholder' WHERE id = ${s.otherRow}`;
        const res = await call(workspaceHandler, s.admin, "GET", `/workspace?action=people&workspaceId=${s.workspaceId}`);
        expect(res.body.rolesOn).toBe(true);
        expect(Object.fromEntries(res.body.members.map((m: any) => [m.rowId, m.accessRole]))).toEqual({ [s.adminRow]: "admin", [s.otherRow]: "stakeholder" });
        await db().sql`UPDATE workspace_members SET access_role = NULL WHERE id = ${s.otherRow}`;
        const again = await call(workspaceHandler, s.admin, "GET", `/workspace?action=people&workspaceId=${s.workspaceId}`);
        expect(again.body.members.find((m: any) => m.rowId === s.otherRow).accessRole).toBe("project_manager");
      });

      it("The last Admin cannot become anything else", async () => {
        const s = await workspace();
        const res = await call(workspaceHandler, s.admin, "POST", "/workspace?action=role", { workspaceId: s.workspaceId, rowId: s.adminRow, role: "stakeholder" });
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/at least one Admin/);
      });
    });
  });
});

describe("parseRoleChoice", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  it("defaults to Team member and gives guests 30 days", () => {
    expect(parseRoleChoice({}, now)).toEqual({ role: "team_member", expiresAt: null });
    expect(parseRoleChoice({ accessRole: "guest" }, now)).toEqual({ role: "guest", expiresAt: new Date("2027-01-07T12:00:00Z") });
  });
  it("ignores an end date for anyone but a guest", () => {
    expect(parseRoleChoice({ accessRole: "stakeholder", accessExpiresAt: "2027-03-01" }, now)).toEqual({ role: "stakeholder", expiresAt: null });
  });
});
