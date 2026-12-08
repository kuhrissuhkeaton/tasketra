import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { setFlagForTests } from "../../lib/flags.ts";
import programsHandler from "../programs.mts";

// Redesign (Programs, mockup R28; draft, migration 20261209120000):
// programs are shared with a whole workspace, only Admins change them, and
// each person sees only the projects they could already open. Runs against
// the throwaway test Postgres only.

const API = "https://tasketra.com/api";
type U = { id: string; email: string; cookie: string };
const call = async (user: U, method: string, path: string, body?: unknown) => {
  const res = await programsHandler(asUser(user, { method, url: `${API}${path}`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};

async function workspace(admin: U, name = "Digital Services") {
  const database = db();
  const [ws] = await database.sql<{ id: string }>`INSERT INTO workspaces (created_by, name) VALUES (${admin.id}, ${name}) RETURNING id`;
  await join(ws.id, admin, "admin");
  return ws.id;
}
async function join(workspaceId: string, user: U, role: "admin" | "member") {
  await db().sql`
    INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
    VALUES (${workspaceId}, ${user.id}, ${role}, 'active', now())
  `;
}
async function project(owner: U, workspaceId: string | null, name: string) {
  const [p] = await db().sql<{ id: string }>`
    INSERT INTO projects (owner_id, name, workspace_id) VALUES (${owner.id}, ${name}, ${workspaceId}) RETURNING id
  `;
  return p.id;
}
async function shareProject(projectId: string, user: U) {
  await db().sql`INSERT INTO project_members (project_id, user_id, invited_email, status) VALUES (${projectId}, ${user.id}, ${user.email}, 'active')`;
}
const setMode = (v: "legacy" | "v2") => setFlagForTests(db(), "access_mode", v);

describe("programs (draft)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("an Admin makes a program, names a lead and adds projects; everyone in the workspace sees it", async () => {
    const admin = await createTestUser("prog-admin@example.com");
    const member = await createTestUser("prog-member@example.com");
    const ws = await workspace(admin);
    await join(ws, member, "member");
    const a = await project(admin, ws, "Intake Portal");
    const b = await project(admin, ws, "Data Warehouse Move");
    await shareProject(a, member);

    const made = await call(admin, "POST", "/programs", { workspaceId: ws, name: "  Digital   Services Program ", leadUserId: member.id, description: "Four projects, one view." });
    expect(made.status).toBe(201);
    expect(made.body.program).toMatchObject({ name: "Digital Services Program", leadUserId: member.id, leadName: "prog-member@example.com", canManage: true, projects: [] });
    const id = made.body.program.id;

    const added = await call(admin, "PATCH", `/programs?id=${id}`, { addProjectIds: [a, b] });
    expect(added.status).toBe(200);
    expect(added.body.program.projects.map((p: any) => p.name)).toEqual(["Data Warehouse Move", "Intake Portal"]);

    // The member sees the program, but only the project shared with them.
    const seen = await call(member, "GET", "/programs");
    expect(seen.status).toBe(200);
    expect(seen.body.programs).toHaveLength(1);
    expect(seen.body.programs[0]).toMatchObject({ name: "Digital Services Program", canManage: false, workspaceName: "Digital Services" });
    expect(seen.body.programs[0].projects.map((p: any) => p.name)).toEqual(["Intake Portal"]);
    expect(seen.body.teams).toEqual([{ id: ws, name: "Digital Services", canManage: false }]);
  });

  it("under the V2 access rule, members see every project in their workspace's programs", async () => {
    const admin = await createTestUser("prog-v2-admin@example.com");
    const member = await createTestUser("prog-v2-member@example.com");
    const ws = await workspace(admin);
    await join(ws, member, "member");
    const a = await project(admin, ws, "Intake Portal");
    const b = await project(admin, ws, "Data Warehouse Move");
    const { body } = await call(admin, "POST", "/programs", { workspaceId: ws, name: "Digital" });
    await call(admin, "PATCH", `/programs?id=${body.program.id}`, { addProjectIds: [a, b] });
    expect((await call(member, "GET", "/programs")).body.programs[0].projects).toHaveLength(0);
    await setMode("v2");
    expect((await call(member, "GET", "/programs")).body.programs[0].projects).toHaveLength(2);
  });

  it("only Admins create or change programs, and kindly say so", async () => {
    const admin = await createTestUser("prog-only-admin@example.com");
    const member = await createTestUser("prog-only-member@example.com");
    const ws = await workspace(admin);
    await join(ws, member, "member");
    const denied = await call(member, "POST", "/programs", { workspaceId: ws, name: "Mine" });
    expect(denied.status).toBe(403);
    expect(denied.body.error).toContain("Only workspace Admins");
    const { body } = await call(admin, "POST", "/programs", { workspaceId: ws, name: "Theirs" });
    expect((await call(member, "PATCH", `/programs?id=${body.program.id}`, { name: "Renamed" })).status).toBe(403);
    expect((await call(member, "DELETE", `/programs?id=${body.program.id}`)).status).toBe(403);
  });

  it("people outside the workspace never see or touch its programs", async () => {
    const admin = await createTestUser("prog-in@example.com");
    const outsider = await createTestUser("prog-out@example.com");
    const ws = await workspace(admin);
    await workspace(outsider, "Elsewhere");
    const { body } = await call(admin, "POST", "/programs", { workspaceId: ws, name: "Private" });
    expect((await call(outsider, "GET", "/programs")).body.programs).toEqual([]);
    expect((await call(outsider, "PATCH", `/programs?id=${body.program.id}`, { name: "Taken" })).status).toBe(404);
    expect((await call(outsider, "POST", "/programs", { workspaceId: ws, name: "Sneaky" })).status).toBe(403);
  });

  it("refuses projects from another workspace, and leads from outside it, changing nothing", async () => {
    const admin = await createTestUser("prog-guard@example.com");
    const other = await createTestUser("prog-guard-other@example.com");
    const ws = await workspace(admin);
    const otherWs = await workspace(other, "Other");
    const mine = await project(admin, ws, "Mine");
    const theirs = await project(other, otherWs, "Theirs");
    await shareProject(theirs, admin); // Admin can open it, but it is not in this workspace.
    const { body } = await call(admin, "POST", "/programs", { workspaceId: ws, name: "Guarded" });
    const id = body.program.id;
    const bad = await call(admin, "PATCH", `/programs?id=${id}`, { addProjectIds: [mine, theirs] });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain("Nothing was changed");
    expect((await call(admin, "GET", "/programs")).body.programs[0].projects).toEqual([]);
    expect((await call(admin, "PATCH", `/programs?id=${id}`, { leadUserId: other.id })).status).toBe(400);
    expect((await call(admin, "POST", "/programs", { workspaceId: ws, name: "   " })).status).toBe(400);
    expect((await call(admin, "PATCH", `/programs?id=${id}`, { addProjectIds: "nope" })).status).toBe(400);
  });

  it("moves a project between programs, removes it, and leaves the project itself alone", async () => {
    const admin = await createTestUser("prog-move@example.com");
    const ws = await workspace(admin);
    const p = await project(admin, ws, "Case system");
    const one = (await call(admin, "POST", "/programs", { workspaceId: ws, name: "One" })).body.program.id;
    const two = (await call(admin, "POST", "/programs", { workspaceId: ws, name: "Two" })).body.program.id;
    await call(admin, "PATCH", `/programs?id=${one}`, { addProjectIds: [p] });
    await call(admin, "PATCH", `/programs?id=${two}`, { addProjectIds: [p] });
    let list = (await call(admin, "GET", "/programs")).body.programs;
    expect(list.map((g: any) => [g.name, g.projects.length])).toEqual([["One", 0], ["Two", 1]]);
    await call(admin, "PATCH", `/programs?id=${two}`, { removeProjectIds: [p] });
    list = (await call(admin, "GET", "/programs")).body.programs;
    expect(list.every((g: any) => g.projects.length === 0)).toBe(true);
    const [still] = await db().sql`SELECT name FROM projects WHERE id = ${p}`;
    expect(still.name).toBe("Case system");
  });

  it("deletes a program and Undo brings it back with its projects", async () => {
    const admin = await createTestUser("prog-undo@example.com");
    const ws = await workspace(admin);
    const p = await project(admin, ws, "Case system");
    const id = (await call(admin, "POST", "/programs", { workspaceId: ws, name: "Keep me" })).body.program.id;
    await call(admin, "PATCH", `/programs?id=${id}`, { addProjectIds: [p] });
    expect((await call(admin, "DELETE", `/programs?id=${id}`)).status).toBe(200);
    expect((await call(admin, "GET", "/programs")).body.programs).toEqual([]);
    expect((await call(admin, "PATCH", `/programs?id=${id}`, { name: "Sneak" })).status).toBe(404);
    const back = await call(admin, "PATCH", `/programs?id=${id}`, { restore: true });
    expect(back.status).toBe(200);
    expect(back.body.program).toMatchObject({ name: "Keep me", projects: [{ id: p, name: "Case system" }] });
  });

  it("reads while paused, but does not change anything", async () => {
    const admin = await createTestUser("prog-paused@example.com");
    const ws = await workspace(admin);
    const id = (await call(admin, "POST", "/programs", { workspaceId: ws, name: "Before pause" })).body.program.id;
    await db().sql`INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) VALUES (${admin.id}, 'cus_prog', 'sub_prog', 'canceled')`;
    expect((await call(admin, "GET", "/programs")).body.programs).toHaveLength(1);
    const blocked = await call(admin, "PATCH", `/programs?id=${id}`, { name: "During pause" });
    expect(blocked.status).toBe(403);
    expect((await call(admin, "GET", "/programs")).body.programs[0].name).toBe("Before pause");
  });

  it("asks you to sign in", async () => {
    const res = await programsHandler(new Request(`${API}/programs`));
    expect(res.status).toBe(401);
  });
});
