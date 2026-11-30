import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import tasksHandler from "../tasks.mts";
import todayHandler from "../today.mts";
import objectivesHandler from "../objectives.mts";
import keyResultsHandler from "../key-results.mts";
import trashHandler from "../trash.mts";
import decisionsHandler from "../decisions.mts";
import decisionPublicHandler from "../decision-public.mts";
import feedHandler from "../feed.mts";
import stakeholdersHandler from "../stakeholders.mts";
import roadmapHandler from "../roadmap.mts";
import risksHandler from "../risks.mts";
import issuesHandler from "../issues.mts";

// Correction paths, wave 2 (audit M1, M2, M3, M4, M5 + the A-3 rider):
// the second mistake pass. Decisions can be edited while open and
// reopened when decided wrong; a stray response can be removed; deleted
// key results land in Trash like everything else; restoring a task
// brings back the sub-tasks deleted with it (and only those); task
// dates, owner, description and parent can be cleared or changed, not
// just set; and the same set-or-clear reaches roadmap swimlane, risk
// mitigation and issue resolution.

const TASKS = "https://tasketra.com/api/tasks";
const DECISIONS = "https://tasketra.com/api/decisions";
const PUBLIC = "https://tasketra.com/api/decision-public";

const getTrash = async (user: { cookie: string }, projectId: string) =>
  jsonBody<any>(await trashHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/trash?projectId=${projectId}` })));
const emptyTrash = (user: { cookie: string }, projectId: string) =>
  trashHandler(asUser(user, { method: "DELETE", url: `https://tasketra.com/api/trash?projectId=${projectId}` }));

const postTask = async (user: { cookie: string }, body: unknown) =>
  jsonBody<any>(await tasksHandler(asUser(user, { method: "POST", url: TASKS, body })));
const patchTask = (user: { cookie: string }, body: unknown) =>
  tasksHandler(asUser(user, { method: "PATCH", url: TASKS, body }));
const listTasks = async (user: { cookie: string }, projectId: string) =>
  (await jsonBody<any>(await tasksHandler(asUser(user, { method: "GET", url: `${TASKS}?projectId=${projectId}` })))).tasks;

async function makeObjective(user: { cookie: string }, projectId: string, title = "Grow the thing") {
  const res = await objectivesHandler(asUser(user, { method: "POST", url: "https://tasketra.com/api/objectives", body: { projectId, title } }));
  expect(res.status).toBe(201);
  return (await jsonBody<any>(res)).objective;
}
async function makeKeyResult(user: { cookie: string }, objectiveId: string, title: string) {
  const res = await keyResultsHandler(asUser(user, { method: "POST", url: "https://tasketra.com/api/key-results", body: { objectiveId, title } }));
  expect(res.status).toBe(201);
  return (await jsonBody<any>(res)).keyResult;
}
const listObjectives = async (user: { cookie: string }, projectId: string) =>
  (await jsonBody<any>(await objectivesHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/objectives?projectId=${projectId}` })))).objectives;

async function makeStakeholder(user: { cookie: string }, projectId: string, name: string) {
  const res = await stakeholdersHandler(asUser(user, { method: "POST", url: "https://tasketra.com/api/stakeholders", body: { projectId, name } }));
  expect(res.status).toBe(201);
  return (await jsonBody<any>(res)).stakeholder;
}
async function makeDecision(user: { cookie: string }, projectId: string, body: Record<string, unknown> = {}) {
  const res = await decisionsHandler(asUser(user, {
    method: "POST", url: DECISIONS,
    body: { projectId, title: "Which date works best?", options: ["Nov 20", "Nov 27"], stakeholderIds: [], ...body },
  }));
  expect(res.status).toBe(201);
  return (await jsonBody<any>(res)).decision;
}
const respond = (token: string, chosenOption: string, responderName: string) =>
  decisionPublicHandler(new Request(PUBLIC, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, chosenOption, responderName }),
  }));
const publicGet = async (token: string) =>
  jsonBody<any>(await decisionPublicHandler(new Request(PUBLIC + "?token=" + token)));
const listDecisions = async (user: { cookie: string }, projectId: string) =>
  (await jsonBody<any>(await decisionsHandler(asUser(user, { method: "GET", url: `${DECISIONS}?projectId=${projectId}` })))).decisions;
const patchDecision = (user: { cookie: string }, body: unknown) =>
  decisionsHandler(asUser(user, { method: "PATCH", url: DECISIONS, body }));

describe("correction paths wave 2: key results join Trash (M3)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("mistake pass: a deleted key result sits in Trash, restores under its objective, and empty trash removes it for good", async () => {
    const user = await createTestUser("kr-trash@example.com");
    const project = await createTestProject(user.id);
    const objective = await makeObjective(user, project.id);
    const kr = await makeKeyResult(user, objective.id, "New signups");

    let objectives = await listObjectives(user, project.id);
    expect(objectives[0].key_results.map((k: any) => k.id)).toEqual([kr.id]);

    const del = await keyResultsHandler(asUser(user, { method: "DELETE", url: `https://tasketra.com/api/key-results?id=${kr.id}` }));
    expect(del.status).toBe(200);
    objectives = await listObjectives(user, project.id);
    expect(objectives[0].key_results).toEqual([]);

    // Before wave 2 the row went nowhere from here. Now it is in Trash.
    let trash = await getTrash(user, project.id);
    const trashed = trash.items.filter((i: any) => i.entity_type === "key_result");
    expect(trashed).toHaveLength(1);
    expect(trashed[0].id).toBe(kr.id);
    expect(trashed[0].title).toBe("New signups");

    const restore = await keyResultsHandler(asUser(user, { method: "PATCH", url: "https://tasketra.com/api/key-results", body: { id: kr.id, restore: true } }));
    expect(restore.status).toBe(200);
    objectives = await listObjectives(user, project.id);
    expect(objectives[0].key_results.map((k: any) => k.id)).toEqual([kr.id]);
    trash = await getTrash(user, project.id);
    expect(trash.items.filter((i: any) => i.entity_type === "key_result")).toHaveLength(0);

    // Delete again and empty the trash: the row is really gone.
    await keyResultsHandler(asUser(user, { method: "DELETE", url: `https://tasketra.com/api/key-results?id=${kr.id}` }));
    const emptied = await emptyTrash(user, project.id);
    expect((await jsonBody<any>(emptied)).deleted).toBe(1);
    const rows = await db().sql`SELECT id FROM key_results WHERE id = ${kr.id}`;
    expect(rows).toHaveLength(0);
  });

  it("a key result deleted with its objective is not its own Trash row and returns with the objective", async () => {
    const user = await createTestUser("kr-cascade@example.com");
    const project = await createTestProject(user.id);
    const objective = await makeObjective(user, project.id);
    const kr = await makeKeyResult(user, objective.id, "Churn down");

    const del = await objectivesHandler(asUser(user, { method: "DELETE", url: `https://tasketra.com/api/objectives?id=${objective.id}` }));
    expect(del.status).toBe(200);

    const trash = await getTrash(user, project.id);
    expect(trash.items.filter((i: any) => i.entity_type === "objective").map((i: any) => i.id)).toEqual([objective.id]);
    expect(trash.items.filter((i: any) => i.entity_type === "key_result")).toHaveLength(0);

    const restore = await objectivesHandler(asUser(user, { method: "PATCH", url: "https://tasketra.com/api/objectives", body: { id: objective.id, restore: true } }));
    expect(restore.status).toBe(200);
    const objectives = await listObjectives(user, project.id);
    expect(objectives).toHaveLength(1);
    expect(objectives[0].key_results.map((k: any) => k.id)).toEqual([kr.id]);
  });

  it("404s a key result restore for someone without project access", async () => {
    const owner = await createTestUser("kr-owner@example.com");
    const stranger = await createTestUser("kr-stranger@example.com");
    const project = await createTestProject(owner.id);
    const objective = await makeObjective(owner, project.id);
    const kr = await makeKeyResult(owner, objective.id, "Private KR");
    await keyResultsHandler(asUser(owner, { method: "DELETE", url: `https://tasketra.com/api/key-results?id=${kr.id}` }));

    const res = await keyResultsHandler(asUser(stranger, { method: "PATCH", url: "https://tasketra.com/api/key-results", body: { id: kr.id, restore: true } }));
    expect(res.status).toBe(404);
    const trash = await getTrash(owner, project.id);
    expect(trash.items.filter((i: any) => i.entity_type === "key_result")).toHaveLength(1);
  });
});

describe("correction paths wave 2: task restore cascades (M4)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("mistake pass: restoring a parent brings back the sub-tasks deleted with it, and only those", async () => {
    const user = await createTestUser("task-restore@example.com");
    const project = await createTestProject(user.id);
    const { task: parent } = await postTask(user, { projectId: project.id, title: "Parent" });
    const { task: childA } = await postTask(user, { projectId: project.id, title: "Child A", parentTaskId: parent.id });
    const { task: grandchild } = await postTask(user, { projectId: project.id, title: "Grandchild", parentTaskId: childA.id });
    const { task: childB } = await postTask(user, { projectId: project.id, title: "Child B", parentTaskId: parent.id });

    // Child B is deleted on its own, first -- a deliberate, separate delete.
    expect((await tasksHandler(asUser(user, { method: "DELETE", url: `${TASKS}?id=${childB.id}` }))).status).toBe(200);
    // Then the parent goes, taking A and the grandchild with it.
    expect((await tasksHandler(asUser(user, { method: "DELETE", url: `${TASKS}?id=${parent.id}` }))).status).toBe(200);
    expect(await listTasks(user, project.id)).toEqual([]);

    let trash = await getTrash(user, project.id);
    expect(trash.items.filter((i: any) => i.entity_type === "task").map((i: any) => i.id).sort())
      .toEqual([parent.id, childA.id, grandchild.id, childB.id].sort());

    const restore = await patchTask(user, { id: parent.id, restore: true });
    expect(restore.status).toBe(200);

    // The whole subtree the delete took is back; B is not -- it was
    // deleted on purpose, separately, and stays in Trash.
    const tasks = await listTasks(user, project.id);
    expect(tasks.map((t: any) => t.id).sort()).toEqual([parent.id, childA.id, grandchild.id].sort());
    const restoredChild = tasks.find((t: any) => t.id === childA.id);
    expect(restoredChild.parent_task_id).toBe(parent.id);
    trash = await getTrash(user, project.id);
    expect(trash.items.filter((i: any) => i.entity_type === "task").map((i: any) => i.id)).toEqual([childB.id]);

    // Emptying the trash now removes only B; nothing live is stranded.
    const emptied = await emptyTrash(user, project.id);
    expect((await jsonBody<any>(emptied)).deleted).toBe(1);
    expect((await listTasks(user, project.id)).map((t: any) => t.id).sort())
      .toEqual([parent.id, childA.id, grandchild.id].sort());
    const rows = await db().sql`SELECT id FROM tasks WHERE id = ${childB.id}`;
    expect(rows).toHaveLength(0);
  });
});

describe("correction paths wave 2: task fields clear and re-parent (M5)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const daysAhead = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const getToday = async (user: { cookie: string }, projectId: string) =>
    jsonBody<any>(await todayHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/today?projectId=${projectId}` })));

  it("mistake pass: a wrong due date drives overdue; clearing the date, start, owner and notes takes them back out", async () => {
    const user = await createTestUser("task-clear@example.com");
    const project = await createTestProject(user.id);
    const { task } = await postTask(user, {
      projectId: project.id, title: "Dated task",
      startDate: daysAgo(5), dueDate: daysAgo(3), ownerName: "Sam", description: "Some notes",
    });

    let today = await getToday(user, project.id);
    expect(today.overdueTasks.map((t: any) => t.id)).toEqual([task.id]);
    expect(today.datedTaskCount).toBe(1);

    // Clear the due date: overdue and the dated count follow at once.
    const clearedDue = await patchTask(user, { id: task.id, dueDate: null });
    expect(clearedDue.status).toBe(200);
    expect((await jsonBody<any>(clearedDue)).task.due_date).toBeNull();
    today = await getToday(user, project.id);
    expect(today.overdueTasks).toEqual([]);
    expect(today.datedTaskCount).toBe(0);

    // Clear the rest.
    const cleared = await patchTask(user, { id: task.id, startDate: null, ownerName: null, description: null });
    expect(cleared.status).toBe(200);
    const clearedTask = (await jsonBody<any>(cleared)).task;
    expect(clearedTask.start_date).toBeNull();
    expect(clearedTask.owner_name).toBeNull();
    expect(clearedTask.description).toBeNull();

    // Setting works again, and a patch that doesn't mention the fields
    // leaves them exactly as they are.
    const set = await patchTask(user, { id: task.id, dueDate: daysAhead(10), ownerName: "Priya" });
    expect(set.status).toBe(200);
    const renamed = await patchTask(user, { id: task.id, title: "Renamed task" });
    const renamedTask = (await jsonBody<any>(renamed)).task;
    expect(String(renamedTask.due_date).slice(0, 10)).toBe(daysAhead(10));
    expect(renamedTask.owner_name).toBe("Priya");
  });

  it("re-parenting: a task moves under another parent and back out; cycles and foreign parents are rejected", async () => {
    const user = await createTestUser("task-reparent@example.com");
    const project = await createTestProject(user.id);
    const otherProject = await createTestProject(user.id, "Other Project");
    const { task: p1 } = await postTask(user, { projectId: project.id, title: "Parent one" });
    const { task: p2 } = await postTask(user, { projectId: project.id, title: "Parent two" });
    const { task: child } = await postTask(user, { projectId: project.id, title: "Child", parentTaskId: p1.id });
    const { task: foreign } = await postTask(user, { projectId: otherProject.id, title: "Foreign task" });

    const moved = await patchTask(user, { id: child.id, parentTaskId: p2.id });
    expect(moved.status).toBe(200);
    expect((await jsonBody<any>(moved)).task.parent_task_id).toBe(p2.id);

    const unparented = await patchTask(user, { id: child.id, parentTaskId: null });
    expect(unparented.status).toBe(200);
    expect((await jsonBody<any>(unparented)).task.parent_task_id).toBeNull();

    // A task can't be its own parent, can't move under its own sub-task,
    // and can't take a parent from another project.
    expect((await patchTask(user, { id: p1.id, parentTaskId: p1.id })).status).toBe(400);
    await patchTask(user, { id: child.id, parentTaskId: p1.id });
    expect((await patchTask(user, { id: p1.id, parentTaskId: child.id })).status).toBe(400);
    expect((await patchTask(user, { id: child.id, parentTaskId: foreign.id })).status).toBe(400);

    const tasks = await listTasks(user, project.id);
    expect(tasks.find((t: any) => t.id === child.id).parent_task_id).toBe(p1.id);
    expect(tasks.find((t: any) => t.id === p1.id).parent_task_id).toBeNull();
  });
});

describe("correction paths wave 2: decision edit (M1)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("mistake pass: a decision with a typo is edited in place and the same public link shows the fix", async () => {
    const owner = await createTestUser("dec-edit@example.com");
    const project = await createTestProject(owner.id);
    const s1 = await makeStakeholder(owner, project.id, "Sponsor One");
    const s2 = await makeStakeholder(owner, project.id, "Sponsor Two");
    const decision = await makeDecision(owner, project.id, {
      title: "Decison on the vendor", context: "Pick one",
      options: ["Alpha", "Beta", "Gamma"], deadline: "2026-12-20",
      stakeholderIds: [s1.id], ownerStakeholderId: s1.id,
    });
    const token = decision.public_token;

    expect((await respond(token, "Alpha", "Responder One")).status).toBe(201);

    const edit = await patchDecision(owner, {
      id: decision.id, action: "edit",
      title: "Decision on the vendor", context: "Pick one, please",
      options: ["Alpha", "Beta", "Delta"], deadline: null,
      stakeholderIds: [s2.id], ownerStakeholderId: s2.id,
    });
    expect(edit.status).toBe(200);

    // The same token serves the corrected decision -- the link never moved.
    const pub = await publicGet(token);
    expect(pub.decision.title).toBe("Decision on the vendor");
    expect(pub.decision.context).toBe("Pick one, please");
    expect(pub.decision.options).toEqual(["Alpha", "Beta", "Delta"]);
    expect(pub.decision.deadline).toBeNull();

    const [d] = await listDecisions(owner, project.id);
    expect(d.title).toBe("Decision on the vendor");
    expect(d.recipients.map((r: any) => r.id)).toEqual([s2.id]);
    expect(d.owner_stakeholder_id).toBe(s2.id);
    // The response collected before the edit is still there.
    expect(d.records).toHaveLength(1);
    expect(d.records[0].chosen_option).toBe("Alpha");
  });

  it("an option with a response can't be removed or renamed; an unresponded one can", async () => {
    const owner = await createTestUser("dec-freeze@example.com");
    const project = await createTestProject(owner.id);
    const decision = await makeDecision(owner, project.id, { options: ["Yes", "No", "Maybe"] });
    expect((await respond(decision.public_token, "Yes", "Responder One")).status).toBe(201);

    const removeUsed = await patchDecision(owner, { id: decision.id, action: "edit", options: ["No", "Maybe"] });
    expect(removeUsed.status).toBe(400);
    expect((await jsonBody<any>(removeUsed)).error).toContain("Yes");

    const renameUsed = await patchDecision(owner, { id: decision.id, action: "edit", options: ["Yes please", "No", "Maybe"] });
    expect(renameUsed.status).toBe(400);
    expect((await jsonBody<any>(renameUsed)).error).toContain("Yes");

    const removeUnused = await patchDecision(owner, { id: decision.id, action: "edit", options: ["Yes", "No"] });
    expect(removeUnused.status).toBe(200);
    const [d] = await listDecisions(owner, project.id);
    expect(d.options).toEqual(["Yes", "No"]);
    expect(d.records).toHaveLength(1);
  });

  it("editing a resolved decision returns 409", async () => {
    const owner = await createTestUser("dec-resolved@example.com");
    const project = await createTestProject(owner.id);
    const decision = await makeDecision(owner, project.id);
    expect((await respond(decision.public_token, "Nov 20", "Sponsor One")).status).toBe(201);
    const [d] = await listDecisions(owner, project.id);
    expect((await patchDecision(owner, { id: decision.id, action: "confirm", recordId: d.records[0].id })).status).toBe(200);

    const edit = await patchDecision(owner, { id: decision.id, action: "edit", title: "Too late" });
    expect(edit.status).toBe(409);
    expect((await jsonBody<any>(edit)).error).toContain("Reopen");
  });
});

describe("correction paths wave 2: response removal and reopen (M2)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("mistake pass: a duplicate response is removed and stops counting everywhere", async () => {
    const owner = await createTestUser("dec-dup@example.com");
    const stranger = await createTestUser("dec-dup-stranger@example.com");
    const project = await createTestProject(owner.id);
    const decision = await makeDecision(owner, project.id);

    // The same person answers twice -- the classic stray record.
    expect((await respond(decision.public_token, "Nov 20", "Sponsor One")).status).toBe(201);
    expect((await respond(decision.public_token, "Nov 20", "Sponsor One")).status).toBe(201);

    let [d] = await listDecisions(owner, project.id);
    expect(d.records).toHaveLength(2);
    const firstRecordId = d.records[0].id;
    const feed = await jsonBody<any>(await feedHandler(asUser(owner, { method: "GET", url: `https://tasketra.com/api/feed?projectId=${project.id}` })));
    expect(feed.feed.filter((i: any) => i.type === "decision_record")).toHaveLength(2);

    // Someone without project access can't remove it.
    const strangerTry = await decisionsHandler(asUser(stranger, {
      method: "DELETE", url: `${DECISIONS}?id=${decision.id}&recordId=${d.records[1].id}`,
    }));
    expect(strangerTry.status).toBe(404);

    const remove = await decisionsHandler(asUser(owner, {
      method: "DELETE", url: `${DECISIONS}?id=${decision.id}&recordId=${d.records[1].id}`,
    }));
    expect(remove.status).toBe(200);

    [d] = await listDecisions(owner, project.id);
    expect(d.records).toHaveLength(1);
    expect(d.records[0].id).toBe(firstRecordId);
    const feedAfter = await jsonBody<any>(await feedHandler(asUser(owner, { method: "GET", url: `https://tasketra.com/api/feed?projectId=${project.id}` })));
    expect(feedAfter.feed.filter((i: any) => i.type === "decision_record")).toHaveLength(1);

    // Soft, not gone: the row survives with deleted_at set.
    const rows = await db().sql`SELECT deleted_at FROM decision_records WHERE decision_request_id = ${decision.id}`;
    expect(rows).toHaveLength(2);
    expect(rows.filter((r: any) => r.deleted_at !== null)).toHaveLength(1);
  });

  it("a confirmed outcome can be reopened: status, confirmation, and the public page all go back", async () => {
    const owner = await createTestUser("dec-reopen@example.com");
    const project = await createTestProject(owner.id);
    const decision = await makeDecision(owner, project.id);
    expect((await respond(decision.public_token, "Nov 27", "Stakeholder Two")).status).toBe(201);
    let [d] = await listDecisions(owner, project.id);
    const recordId = d.records[0].id;
    expect((await patchDecision(owner, { id: decision.id, action: "confirm", recordId })).status).toBe(200);

    let pub = await publicGet(decision.public_token);
    expect(pub.decision.status).toBe("resolved");
    expect(pub.record.chosen_option).toBe("Nov 27");
    expect((await respond(decision.public_token, "Nov 20", "Latecomer")).status).toBe(409);

    // While resolved, the confirmed response can't be removed either.
    const removeWhileResolved = await decisionsHandler(asUser(owner, {
      method: "DELETE", url: `${DECISIONS}?id=${decision.id}&recordId=${recordId}`,
    }));
    expect(removeWhileResolved.status).toBe(409);

    const reopen = await patchDecision(owner, { id: decision.id, action: "reopen" });
    expect(reopen.status).toBe(200);

    [d] = await listDecisions(owner, project.id);
    expect(d.status).toBe("open");
    expect(d.chosen_option).toBeNull();
    // The previously confirmed record is a normal response again (A-5).
    expect(d.records).toHaveLength(1);
    expect(d.records[0].id).toBe(recordId);
    expect(d.records[0].confirmed_at).toBeNull();

    pub = await publicGet(decision.public_token);
    expect(pub.decision.status).toBe("open");
    expect(pub.record).toBeNull();
    // And the link accepts responses again.
    expect((await respond(decision.public_token, "Nov 20", "Latecomer")).status).toBe(201);

    // Reopening an already-open decision is a conflict, not a no-op.
    expect((await patchDecision(owner, { id: decision.id, action: "reopen" })).status).toBe(409);
  });
});

describe("correction paths wave 2: set-or-clear rider (roadmap, risks, issues)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("risk mitigation can be set, cleared with an explicit null, and left alone", async () => {
    const user = await createTestUser("rider-risk@example.com");
    const project = await createTestProject(user.id);
    const created = await risksHandler(asUser(user, {
      method: "POST", url: "https://tasketra.com/api/risks",
      body: { projectId: project.id, title: "Vendor slips", mitigation: "Plan B" },
    }));
    expect(created.status).toBe(201);
    const { risk } = await jsonBody<any>(created);
    expect(risk.mitigation).toBe("Plan B");

    const patch = (body: unknown) => risksHandler(asUser(user, { method: "PATCH", url: "https://tasketra.com/api/risks", body }));
    const cleared = await patch({ id: risk.id, mitigation: null });
    expect(cleared.status).toBe(200);
    expect((await jsonBody<any>(cleared)).risk.mitigation).toBeNull();

    const set = await patch({ id: risk.id, mitigation: "Plan C" });
    expect((await jsonBody<any>(set)).risk.mitigation).toBe("Plan C");

    const untouched = await patch({ id: risk.id, status: "monitoring" });
    expect((await jsonBody<any>(untouched)).risk.mitigation).toBe("Plan C");
  });

  it("issue resolution can be set, cleared with an explicit null, and left alone", async () => {
    const user = await createTestUser("rider-issue@example.com");
    const project = await createTestProject(user.id);
    const created = await issuesHandler(asUser(user, {
      method: "POST", url: "https://tasketra.com/api/issues",
      body: { projectId: project.id, title: "Access blocked" },
    }));
    expect(created.status).toBe(201);
    const { issue } = await jsonBody<any>(created);

    const patch = (body: unknown) => issuesHandler(asUser(user, { method: "PATCH", url: "https://tasketra.com/api/issues", body }));
    const set = await patch({ id: issue.id, resolution: "Fixed by IT" });
    expect((await jsonBody<any>(set)).issue.resolution).toBe("Fixed by IT");

    const cleared = await patch({ id: issue.id, resolution: null });
    expect(cleared.status).toBe(200);
    expect((await jsonBody<any>(cleared)).issue.resolution).toBeNull();

    const reset = await patch({ id: issue.id, resolution: "Reopened and refixed" });
    expect((await jsonBody<any>(reset)).issue.resolution).toBe("Reopened and refixed");
    const untouched = await patch({ id: issue.id, severity: "high" });
    expect((await jsonBody<any>(untouched)).issue.resolution).toBe("Reopened and refixed");
  });

  it("roadmap swimlane can be changed, cleared back to the default lane, and left alone", async () => {
    const user = await createTestUser("rider-roadmap@example.com");
    const project = await createTestProject(user.id);
    const created = await roadmapHandler(asUser(user, {
      method: "POST", url: "https://tasketra.com/api/roadmap",
      body: { projectId: project.id, type: "milestone", title: "Beta launch", swimlane: "Delivery" },
    }));
    expect(created.status).toBe(201);
    const { item } = await jsonBody<any>(created);
    expect(item.swimlane).toBe("Delivery");

    const patch = (body: unknown) => roadmapHandler(asUser(user, { method: "PATCH", url: "https://tasketra.com/api/roadmap", body }));
    // The swimlane column is NOT NULL DEFAULT 'General': clearing means
    // returning to the default lane, not a NULL.
    const cleared = await patch({ id: item.id, swimlane: null });
    expect(cleared.status).toBe(200);
    expect((await jsonBody<any>(cleared)).item.swimlane).toBe("General");

    const set = await patch({ id: item.id, swimlane: "Ops" });
    expect((await jsonBody<any>(set)).item.swimlane).toBe("Ops");

    const untouched = await patch({ id: item.id, title: "Beta launch v2" });
    expect((await jsonBody<any>(untouched)).item.swimlane).toBe("Ops");
  });
});
