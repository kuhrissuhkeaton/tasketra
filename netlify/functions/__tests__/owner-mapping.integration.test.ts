import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import {
  classifyWorkspaceOwnerStrings, confirmMapping, undoMapping, runAutoSelfMatch,
} from "../../lib/ownerMapping.ts";
import { db } from "../../lib/db.ts";
import workspaceHandler from "../workspace.mts";

// R6 T4 (R6-PACKAGE §2.7): the §1.5 owner mapping — the classifier's
// buckets, confirm + undo with the exact task-id record, and the R1
// automation (exact self-match ONLY, re-runnable, dry-run first).
// owner_name is never written by any of it.

const BASE = "https://tasketra.com";

type World = {
  owner: Awaited<ReturnType<typeof createTestUser>>;
  member: Awaited<ReturnType<typeof createTestUser>>;
  workspaceId: string;
  project: { id: string; name: string };
};

async function buildWorld(): Promise<World> {
  const owner = await createTestUser("map-owner@example.com");
  const member = await createTestUser("map-member@example.com");
  const database = db();
  await database.sql`UPDATE users SET display_name = 'Olivia Owner' WHERE id = ${owner.id}`;
  await database.sql`UPDATE users SET display_name = 'Manny Member' WHERE id = ${member.id}`;
  const [ws] = await database.sql`INSERT INTO workspaces (created_by) VALUES (${owner.id}) RETURNING id`;
  await database.sql`
    INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
    VALUES (${ws.id}, ${owner.id}, ${owner.email}, 'admin', 'active', now()),
           (${ws.id}, ${member.id}, ${member.email}, 'member', 'active', now())
  `;
  const project = await createTestProject(owner.id, "Mapping Project");
  await database.sql`UPDATE projects SET workspace_id = ${ws.id} WHERE id = ${project.id}`;
  return { owner, member, workspaceId: ws.id, project };
}

async function addTask(w: World, title: string, ownerName: string) {
  const database = db();
  const [t] = await database.sql`
    INSERT INTO tasks (project_id, title, status, owner_name)
    VALUES (${w.project.id}, ${title}, 'not_started', ${ownerName})
    RETURNING id
  `;
  return t.id as string;
}

describe("R6 T4 — owner mapping classifier, confirm/undo, auto-R1", () => {
  beforeAll(setupTestDb);
  afterAll(teardownTestDb);
  beforeEach(resetTestDb);

  it("classifier: R1 owner match, R1b member match (case-insensitive), multi, and none", async () => {
    const w = await buildWorld();
    await addTask(w, "t1", "Olivia Owner");
    await addTask(w, "t2", "manny member");
    await addTask(w, "t3", "Tom & Jerry");
    await addTask(w, "t4", "Nobody Known");
    const rows = await classifyWorkspaceOwnerStrings(db(), w.workspaceId);
    const byText = new Map(rows.map((r) => [r.ownerText, r]));
    expect(byText.get("Olivia Owner")?.kind).toBe("candidate");
    expect(byText.get("Olivia Owner")?.candidate?.userId).toBe(w.owner.id);
    expect(byText.get("Olivia Owner")?.candidate?.rule).toBe("R1");
    expect(byText.get("manny member")?.kind).toBe("candidate");
    expect(byText.get("manny member")?.candidate?.userId).toBe(w.member.id);
    expect(byText.get("manny member")?.candidate?.rule).toBe("R1b");
    expect(byText.get("Tom & Jerry")?.kind).toBe("multi");
    expect(byText.get("Nobody Known")?.kind).toBe("none");
  });

  it("classifier: R2 project-member match and R3-member via a stakeholder's email", async () => {
    const w = await buildWorld();
    const database = db();
    const larry = await createTestUser("map-larry@example.com");
    await database.sql`UPDATE users SET display_name = 'Legacy Larry' WHERE id = ${larry.id}`;
    await database.sql`
      INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at)
      VALUES (${w.project.id}, ${larry.id}, ${larry.email}, 'active', now())
    `;
    const [sue] = await database.sql`
      INSERT INTO stakeholders (project_id, name, email)
      VALUES (${w.project.id}, 'Stake Sue', ${w.member.email})
      RETURNING id
    `;
    const [vic] = await database.sql`
      INSERT INTO stakeholders (project_id, name, email)
      VALUES (${w.project.id}, 'Vendor Vic', 'vic@vendor.example.com')
      RETURNING id
    `;
    await addTask(w, "t1", "Legacy Larry");
    // R3 keys off the task's LINKED stakeholder: the name matches the
    // string, and the stakeholder's email belongs to a member.
    await database.sql`
      INSERT INTO tasks (project_id, title, status, owner_name, stakeholder_id)
      VALUES (${w.project.id}, 't2', 'not_started', 'Stake Sue', ${sue.id}),
             (${w.project.id}, 't3', 'not_started', 'Vendor Vic', ${vic.id})
    `;
    const rows = await classifyWorkspaceOwnerStrings(database, w.workspaceId);
    const byText = new Map(rows.map((r) => [r.ownerText, r]));
    expect(byText.get("Legacy Larry")?.candidate?.rule).toBe("R2");
    expect(byText.get("Legacy Larry")?.candidate?.userId).toBe(larry.id);
    expect(byText.get("Stake Sue")?.candidate?.rule).toBe("R3-member");
    expect(byText.get("Stake Sue")?.candidate?.userId).toBe(w.member.id);
    expect(byText.get("Vendor Vic")?.kind).toBe("stakeholder");
    expect(byText.get("Vendor Vic")?.stakeholderName).toBe("Vendor Vic");
  });

  it("classifier: two members with the same name make the string ambiguous — never auto-picked", async () => {
    const w = await buildWorld();
    const database = db();
    const sam1 = await createTestUser("map-sam1@example.com");
    const sam2 = await createTestUser("map-sam2@example.com");
    await database.sql`UPDATE users SET display_name = 'Sam Smith' WHERE id IN (${sam1.id}, ${sam2.id})`;
    await database.sql`
      INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at)
      VALUES (${w.workspaceId}, ${sam1.id}, ${sam1.email}, 'member', 'active', now()),
             (${w.workspaceId}, ${sam2.id}, ${sam2.email}, 'member', 'active', now())
    `;
    await addTask(w, "t1", "Sam Smith");
    const rows = await classifyWorkspaceOwnerStrings(database, w.workspaceId);
    expect(rows.find((r) => r.ownerText === "Sam Smith")?.kind).toBe("ambiguous");
  });

  it("confirm (member): links exactly the string's tasks, never writes owner_name, and the string leaves the preview", async () => {
    const w = await buildWorld();
    const database = db();
    const t1 = await addTask(w, "t1", "Manny Member");
    const t2 = await addTask(w, "t2", "manny member");
    await addTask(w, "t3", "Someone Else");
    const result = await confirmMapping(database, {
      workspaceId: w.workspaceId, ownerText: "Manny Member", decision: "member",
      memberUserId: w.member.id, decidedBy: w.owner.id,
    });
    expect(result.tasksWritten).toBe(2);
    const tasks = await database.sql`SELECT id, owner_user_id, owner_name FROM tasks WHERE project_id = ${w.project.id}`;
    const byId = new Map(tasks.map((t: any) => [t.id, t]));
    expect(byId.get(t1).owner_user_id).toBe(w.member.id);
    expect(byId.get(t1).owner_name).toBe("Manny Member");
    expect(byId.get(t2).owner_user_id).toBe(w.member.id);
    const rows = await classifyWorkspaceOwnerStrings(database, w.workspaceId);
    expect(rows.map((r) => r.ownerText)).toEqual(["Someone Else"]);
    // The decision record carries the exact task ids.
    const [rec] = await database.sql`
      SELECT task_ids, decision FROM task_owner_mappings WHERE workspace_id = ${w.workspaceId}
    `;
    expect(rec.decision).toBe("member");
    expect(new Set(rec.task_ids)).toEqual(new Set([t1, t2]));
    return { ...w, batchIds: rec };
  });

  it("undo: unlinks exactly the recorded tasks and the string returns to the preview", async () => {
    const w = await buildWorld();
    const database = db();
    const t1 = await addTask(w, "t1", "Manny Member");
    await confirmMapping(database, {
      workspaceId: w.workspaceId, ownerText: "Manny Member", decision: "member",
      memberUserId: w.member.id, decidedBy: w.owner.id,
    });
    const [rec] = await database.sql`
      SELECT batch_id FROM task_owner_mappings WHERE workspace_id = ${w.workspaceId} LIMIT 1
    `;
    const undone = await undoMapping(database, { batchId: rec.batch_id, actorId: w.owner.id });
    expect(undone.reverted).toBe(1);
    const [task] = await database.sql`SELECT owner_user_id FROM tasks WHERE id = ${t1}`;
    expect(task.owner_user_id).toBeNull();
    const rows = await classifyWorkspaceOwnerStrings(database, w.workspaceId);
    expect(rows.map((r) => r.ownerText)).toEqual(["Manny Member"]);
  });

  it("confirm (text/stakeholder): records the decision, changes no task, string leaves the preview", async () => {
    const w = await buildWorld();
    const database = db();
    const t1 = await addTask(w, "t1", "Vendor Vic");
    await confirmMapping(database, {
      workspaceId: w.workspaceId, ownerText: "Vendor Vic", decision: "text",
      memberUserId: null, decidedBy: w.owner.id,
    });
    const [task] = await database.sql`SELECT owner_user_id FROM tasks WHERE id = ${t1}`;
    expect(task.owner_user_id).toBeNull();
    const rows = await classifyWorkspaceOwnerStrings(database, w.workspaceId);
    expect(rows).toEqual([]);
  });

  it("auto-R1: dry-run counts, execute links only exact self-matches, re-run is a no-op", async () => {
    const w = await buildWorld();
    const database = db();
    const mine = await addTask(w, "t1", "olivia owner"); // case differs — normalisation still exact
    await addTask(w, "t2", "Manny Member"); // a member match is NOT R1 — the automation must not touch it
    await addTask(w, "t3", "Olivia"); // partial — not exact
    const dry = await runAutoSelfMatch(database, { dryRun: true });
    expect(dry.tasksMatched).toBe(1);
    const [before] = await database.sql`SELECT owner_user_id FROM tasks WHERE id = ${mine}`;
    expect(before.owner_user_id).toBeNull();
    const run = await runAutoSelfMatch(database);
    expect(run.tasksMatched).toBe(1);
    const [after] = await database.sql`SELECT owner_user_id, owner_name FROM tasks WHERE id = ${mine}`;
    expect(after.owner_user_id).toBe(w.owner.id);
    expect(after.owner_name).toBe("olivia owner");
    const again = await runAutoSelfMatch(database);
    expect(again.tasksMatched).toBe(0);
    const [rec] = await database.sql`
      SELECT decision FROM task_owner_mappings WHERE workspace_id = ${w.workspaceId}
    `;
    expect(rec.decision).toBe("auto_self_match");
  });

  it("endpoint: mapping-confirm refuses a target who is not an active workspace member", async () => {
    const w = await buildWorld();
    await addTask(w, "t1", "Manny Member");
    const outsider = await createTestUser("map-outsider@example.com");
    const res = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=mapping-confirm`,
      body: { workspaceId: w.workspaceId, ownerText: "Manny Member", decision: "member", memberUserId: outsider.id },
    }));
    expect(res.status).toBe(400);
    const ok = await workspaceHandler(asUser(w.owner, {
      method: "POST", url: `${BASE}/api/workspace?action=mapping-confirm`,
      body: { workspaceId: w.workspaceId, ownerText: "Manny Member", decision: "member", memberUserId: w.member.id },
    }));
    expect(ok.status).toBe(200);
    expect((await jsonBody<any>(ok)).tasksWritten).toBe(1);
  });
});
