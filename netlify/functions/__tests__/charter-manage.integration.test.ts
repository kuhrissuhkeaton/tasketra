import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { setFlagForTests } from "../../lib/flags.ts";
import projectHandler from "../project.mts";

// The new Charter page shows Edit only to the people the server accepts a
// charter change from. GET /project says so in can_manage, using the same
// rule PATCH enforces (isProjectManager).

const getProject = async (user: { cookie: string }, id: string) =>
  (await jsonBody<{ project: any }>(await projectHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/project?id=${id}` })))).project;
const saveCharter = (user: { cookie: string }, id: string) =>
  projectHandler(asUser(user, { method: "PATCH", url: "https://tasketra.com/api/project", body: { id, charter: { purpose: "Why we are here" } } }));

async function addToProject(projectId: string, user: { id: string; email: string }, accessRole: string | null) {
  await db().sql`
    INSERT INTO project_members (project_id, user_id, invited_email, status, access_role)
    VALUES (${projectId}, ${user.id}, ${user.email}, 'active', ${accessRole})
  `;
}

describe("can_manage on the project", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("switched off: only the creator manages; a member reads but cannot save", async () => {
    const owner = await createTestUser("cm-owner@example.com");
    const member = await createTestUser("cm-member@example.com");
    const p = await createTestProject(owner.id, "Charter");
    await addToProject(p.id, member, null);
    expect((await getProject(owner, p.id)).can_manage).toBe(true);
    expect((await getProject(member, p.id)).can_manage).toBe(false);
    expect((await saveCharter(member, p.id)).status).toBe(404);
  });

  it("with production's switches, a Project manager here manages; Team members and Stakeholders read only", async () => {
    await setFlagForTests(db(), "access_mode", "v2");
    await setFlagForTests(db(), "roles_mode", "on");
    const owner = await createTestUser("cm2-owner@example.com");
    const pm = await createTestUser("cm2-pm@example.com");
    const tm = await createTestUser("cm2-tm@example.com");
    const sh = await createTestUser("cm2-sh@example.com");
    const p = await createTestProject(owner.id, "Charter");
    await addToProject(p.id, pm, "project_manager");
    await addToProject(p.id, tm, "team_member");
    await addToProject(p.id, sh, "stakeholder");
    for (const [u, can] of [[owner, true], [pm, true], [tm, false], [sh, false]] as const) {
      const project = await getProject(u, p.id);
      expect(project.can_manage).toBe(can);
      expect((await saveCharter(u, p.id)).status).toBe(can ? 200 : 404);
    }
  });
});
