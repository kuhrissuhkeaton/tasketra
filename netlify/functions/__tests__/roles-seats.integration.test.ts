import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { setFlagForTests } from "../../lib/flags.ts";
import { FREE_VIEWER_LIMIT, MEMBER_LIMIT_PER_PROJECT, MEMBER_LIMIT_PER_WORKSPACE } from "../../lib/billing.ts";
import membersHandler from "../members.mts";
import workspaceHandler from "../workspace.mts";

// Karissa, Dec 8, 2026: Stakeholders and Guests are free. They see only the
// projects they are added to and do not use one of the 25 member spots; a
// ceiling of their own (FREE_VIEWER_LIMIT) guards against runaway cost.

const API = "https://tasketra.com/api";
type U = { id: string; email: string; cookie: string };
const call = async (h: (r: Request) => Promise<Response>, u: U, method: string, path: string, body?: unknown) => {
  const res = await h(asUser(u, { method, url: `${API}${path}`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};

async function fillProject(projectId: string, n: number, role: string | null, prefix: string) {
  for (let i = 0; i < n; i++) {
    await db().sql`
      INSERT INTO project_members (project_id, invited_email, status, access_role)
      VALUES (${projectId}, ${`${prefix}${i}@example.com`}, 'invited', ${role})
    `;
  }
}

async function team() {
  const admin = await createTestUser("seat-admin@example.com");
  const [ws] = await db().sql`INSERT INTO workspaces (created_by) VALUES (${admin.id}) RETURNING id`;
  await db().sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at, access_role)
    VALUES (${ws.id}, ${admin.id}, ${admin.email}, 'admin', 'active', now(), 'admin')
  `;
  const fill = async (n: number, role: string | null, prefix: string) => {
    for (let i = 0; i < n; i++) {
      await db().sql`
        INSERT INTO workspace_members (workspace_id, invited_email, role, status, joined_at, access_role)
        VALUES (${ws.id}, ${`${prefix}${i}@example.com`}, 'member', 'active', now(), ${role})
      `;
    }
  };
  return { admin, workspaceId: ws.id as string, fill };
}

describe("member spots: Stakeholders and Guests are free", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("switched off, everyone still counts, with today's words", async () => {
    const owner = await createTestUser("seat-off@example.com");
    const project = await createTestProject(owner.id, "Full");
    await fillProject(project.id, MEMBER_LIMIT_PER_PROJECT, "stakeholder", "s");
    const res = await call(membersHandler, owner, "POST", "/members", { projectId: project.id, email: "one-more@example.com" });
    expect(res).toEqual({ status: 402, body: { error: `This project is at the ${MEMBER_LIMIT_PER_PROJECT}-member limit. Contact us for larger teams.` } });
  });

  describe("switched on", () => {
    beforeEach(async () => { await setFlagForTests(db(), "roles_mode", "on"); });

    it("a full project still takes Stakeholders and Guests, but no more members", async () => {
      const owner = await createTestUser("seat-on@example.com");
      const project = await createTestProject(owner.id, "Full");
      await fillProject(project.id, MEMBER_LIMIT_PER_PROJECT - 1, "team_member", "t");
      await fillProject(project.id, 1, null, "legacy"); // added before roles: uses a spot
      await fillProject(project.id, 10, "stakeholder", "s");
      const member = await call(membersHandler, owner, "POST", "/members", { projectId: project.id, email: "m@example.com", accessRole: "team_member" });
      expect(member.status).toBe(402);
      expect(member.body.error).toContain("Stakeholders and guests do not count");
      expect((await call(membersHandler, owner, "POST", "/members", { projectId: project.id, email: "sponsor@example.com", accessRole: "stakeholder" })).status).toBe(201);
      expect((await call(membersHandler, owner, "POST", "/members", { projectId: project.id, email: "vendor@example.com", accessRole: "guest" })).status).toBe(201);
    });

    it("Stakeholders and Guests have their own ceiling on a project", async () => {
      const owner = await createTestUser("seat-ceiling@example.com");
      const project = await createTestProject(owner.id, "Busy");
      await fillProject(project.id, FREE_VIEWER_LIMIT, "guest", "g");
      const res = await call(membersHandler, owner, "POST", "/members", { projectId: project.id, email: "late@example.com", accessRole: "stakeholder" });
      expect(res).toEqual({ status: 402, body: { error: `This project can have up to ${FREE_VIEWER_LIMIT} stakeholders and guests. Contact us if you need more.` } });
      expect((await call(membersHandler, owner, "POST", "/members", { projectId: project.id, email: "worker@example.com", accessRole: "team_member" })).status).toBe(201);
    });

    it("a Guest becomes a Team member only if a spot is free; the other way always works", async () => {
      const owner = await createTestUser("seat-change@example.com");
      const project = await createTestProject(owner.id, "Full");
      await fillProject(project.id, MEMBER_LIMIT_PER_PROJECT, "team_member", "t");
      const [guest] = await db().sql`
        INSERT INTO project_members (project_id, invited_email, status, access_role) VALUES (${project.id}, 'vendor@example.com', 'invited', 'guest') RETURNING id
      `;
      const up = await call(membersHandler, owner, "PATCH", "/members", { id: guest.id, projectId: project.id, accessRole: "team_member" });
      expect(up.status).toBe(402);
      const [someone] = await db().sql`SELECT id FROM project_members WHERE project_id = ${project.id} AND invited_email = 't0@example.com'`;
      expect((await call(membersHandler, owner, "PATCH", "/members", { id: someone.id, projectId: project.id, accessRole: "stakeholder" })).status).toBe(200);
      // That freed a spot.
      expect((await call(membersHandler, owner, "PATCH", "/members", { id: guest.id, projectId: project.id, accessRole: "team_member" })).status).toBe(200);
    });

    it("a full team still takes Stakeholders and Guests, and People counts them apart", async () => {
      const t = await team();
      await t.fill(MEMBER_LIMIT_PER_WORKSPACE - 1, "team_member", "t");
      await t.fill(3, "guest", "g");
      const people = await call(workspaceHandler, t.admin, "GET", `/workspace?action=people&workspaceId=${t.workspaceId}`);
      expect(people.body.workspace.seatsUsed).toBe(MEMBER_LIMIT_PER_WORKSPACE);
      expect(people.body).toMatchObject({ freeUsed: 3, freeCap: FREE_VIEWER_LIMIT });
      const member = await call(workspaceHandler, t.admin, "POST", "/workspace?action=invite", { workspaceId: t.workspaceId, email: "m@example.com", role: "team_member" });
      expect(member.status).toBe(402);
      const guest = await call(workspaceHandler, t.admin, "POST", "/workspace?action=invite", { workspaceId: t.workspaceId, email: "v@example.com", role: "guest" });
      expect(guest.status).toBe(201);
    });

    it("on a full team, a Guest cannot be made a member until a spot frees up", async () => {
      const t = await team();
      await t.fill(MEMBER_LIMIT_PER_WORKSPACE - 1, "team_member", "t");
      await t.fill(1, "guest", "g");
      const [guestRow] = await db().sql`SELECT id FROM workspace_members WHERE invited_email = 'g0@example.com'`;
      const [memberRow] = await db().sql`SELECT id FROM workspace_members WHERE invited_email = 't0@example.com'`;
      const role = (rowId: string, r: string) => call(workspaceHandler, t.admin, "POST", "/workspace?action=role", { workspaceId: t.workspaceId, rowId, role: r });
      expect((await role(guestRow.id, "team_member")).status).toBe(402);
      expect((await role(memberRow.id, "stakeholder")).status).toBe(200);
      expect((await role(guestRow.id, "team_member")).status).toBe(200);
    });

    it("Stakeholders and Guests have their own ceiling on a team", async () => {
      const t = await team();
      await t.fill(FREE_VIEWER_LIMIT, "stakeholder", "s");
      const res = await call(workspaceHandler, t.admin, "POST", "/workspace?action=invite", { workspaceId: t.workspaceId, email: "late@example.com", role: "guest" });
      expect(res).toEqual({ status: 402, body: { error: `Your team can have up to ${FREE_VIEWER_LIMIT} stakeholders and guests. Contact us if you need more.` } });
    });
  });
});
