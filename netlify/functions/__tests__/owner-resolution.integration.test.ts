import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { setFlagForTests } from "../../lib/flags.ts";
import { db } from "../../lib/db.ts";
import tasksHandler from "../tasks.mts";
import myTodayHandler from "../my-today.mts";
import workloadHandler from "../workload.mts";

// R6 T5 (R6-PACKAGE §2.5/§2.8): the picker dual-write and the owner
// resolver behind owner_resolution. Legacy keeps the text-era order
// exactly; member_first resolves the member reference first, and
// "mine" becomes an exact id match (proven at the payload level here;
// the client resolver is unit-tested with the same fixtures' shape).

const BASE = "https://tasketra.com";

type World = {
  owner: Awaited<ReturnType<typeof createTestUser>>;
  member: Awaited<ReturnType<typeof createTestUser>>;
  workspaceId: string;
  project: { id: string; name: string };
};

async function buildWorld(): Promise<World> {
  const owner = await createTestUser("res-owner@example.com");
  const member = await createTestUser("res-member@example.com");
  const database = db();
  await database.sql`UPDATE users SET display_name = 'Manny Member' WHERE id = ${member.id}`;
  const [ws] = await database.sql`INSERT INTO workspaces (created_by) VALUES (${owner.id}) RETURNING id`;
  await database.sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
    VALUES (${ws.id}, ${owner.id}, ${owner.email}, 'admin', 'active', now()),
           (${ws.id}, ${member.id}, ${member.email}, 'member', 'active', now())
  `;
  const project = await createTestProject(owner.id, "Resolution Project");
  await database.sql`UPDATE projects SET workspace_id = ${ws.id} WHERE id = ${project.id}`;
  return { owner, member, workspaceId: ws.id, project };
}

describe("R6 T5 — picker dual-write and the owner resolver", () => {
  beforeAll(setupTestDb);
  afterAll(teardownTestDb);
  beforeEach(resetTestDb);

  it("picker POST: a person pick writes owner_user_id AND dual-writes the display name", async () => {
    const w = await buildWorld();
    const res = await tasksHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/tasks`,
      body: { projectId: w.project.id, title: "Picked task", ownerUserId: w.member.id },
    }));
    expect(res.status).toBe(201);
    const { task } = await jsonBody<any>(res);
    expect(task.owner_user_id).toBe(w.member.id);
    expect(task.owner_name).toBe("Manny Member");
  });

  it("picker POST: a pick of someone outside the workspace is refused", async () => {
    const w = await buildWorld();
    const outsider = await createTestUser("res-outsider@example.com");
    const res = await tasksHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/tasks`,
      body: { projectId: w.project.id, title: "Bad pick", ownerUserId: outsider.id },
    }));
    expect(res.status).toBe(400);
  });

  it("picker PATCH: text supersedes the link; Unassigned clears both; a person pick re-links", async () => {
    const w = await buildWorld();
    const database = db();
    const [t] = await database.sql`
      INSERT INTO tasks (project_id, title, status, owner_name, owner_user_id)
      VALUES (${w.project.id}, 'Linked task', 'not_started', 'Manny Member', ${w.member.id})
      RETURNING id
    `;
    const patch = (body: unknown) => tasksHandler(asUser(w.owner, {
      method: "PATCH", url: `${BASE}/api/tasks`, body: { id: t.id, ...(body as any) },
    }));
    const read = async () => {
      const [row] = await database.sql`SELECT owner_name, owner_user_id FROM tasks WHERE id = ${t.id}`;
      return row;
    };
    // Text-only write supersedes the link.
    expect((await patch({ ownerName: "Typed Name" })).status).toBe(200);
    expect(await read()).toEqual({ owner_name: "Typed Name", owner_user_id: null });
    // Person pick re-links and dual-writes.
    expect((await patch({ ownerUserId: w.member.id })).status).toBe(200);
    expect(await read()).toEqual({ owner_name: "Manny Member", owner_user_id: w.member.id });
    // Unassigned clears both.
    expect((await patch({ ownerUserId: null })).status).toBe(200);
    expect(await read()).toEqual({ owner_name: null, owner_user_id: null });
  });

  it("my-today payload: tasks carry owner_user_id and the payload names the active resolution", async () => {
    const w = await buildWorld();
    const database = db();
    await database.sql`
      INSERT INTO tasks (project_id, title, status, owner_name, owner_user_id, due_date)
      VALUES (${w.project.id}, 'Mine by link', 'not_started', 'Manny Member', ${w.member.id}, ${new Date().toISOString().slice(0, 10)})
    `;
    // Viewed as the owner: under legacy access the workspace member
    // cannot see the project at all (that is the R6-0 baseline), so the
    // payload contract is asserted from an account with access.
    const legacyRes = await myTodayHandler(asUser(w.owner, { method: "GET", url: `${BASE}/api/my-today` }));
    const legacy = await jsonBody<any>(legacyRes);
    expect(legacy.owner_resolution).toBe("legacy");
    const mine = legacy.tasks.find((t: any) => t.title === "Mine by link");
    expect(mine.owner_user_id).toBe(w.member.id);
    await setFlagForTests(database, "owner_resolution", "member_first");
    const flipped = await jsonBody<any>(await myTodayHandler(asUser(w.owner, { method: "GET", url: `${BASE}/api/my-today` })));
    expect(flipped.owner_resolution).toBe("member_first");
  });

  it("workload: legacy groups by the typed text; member_first resolves the member's display name", async () => {
    const w = await buildWorld();
    const database = db();
    const due = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await database.sql`
      INSERT INTO tasks (project_id, title, status, owner_name, owner_user_id, due_date)
      VALUES (${w.project.id}, 'Grouped task', 'not_started', 'M. Member', ${w.member.id}, ${due})
    `;
    const ownersOf = async () => {
      const res = await workloadHandler(asUser(w.owner, { method: "GET", url: `${BASE}/api/workload` }));
      const body = await jsonBody<any>(res);
      return (body.tasks ?? []).map((o: any) => o.owner);
    };
    const legacyOwners = await ownersOf();
    expect(legacyOwners).toContain("M. Member");
    expect(legacyOwners).not.toContain("Manny Member");
    await setFlagForTests(database, "owner_resolution", "member_first");
    const flippedOwners = await ownersOf();
    expect(flippedOwners).toContain("Manny Member");
    expect(flippedOwners).not.toContain("M. Member");
  });
});
