import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import projectHandler from "../project.mts";
import trashHandler from "../trash.mts";
import approvalHandler from "../charter-approval.mts";
import decisionPublicHandler from "../decision-public.mts";
import decisionsHandler from "../decisions.mts";

// v228.1: the charter's own delete. Deleting sends the whole charter to
// the Trash (its original file follows it), restoring brings it back
// byte-identical, a pending sponsor request is withdrawn by the delete
// and never resurrected, and an answered approval rides along.

const patch = (user: { cookie: string }, body: unknown) =>
  projectHandler(asUser(user, { method: "PATCH", url: "https://tasketra.com/api/project", body }));
const getProject = async (user: { cookie: string }, id: string) =>
  (await jsonBody<{ project: any }>(await projectHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/project?id=${id}` })))).project;
const trashItems = async (user: { cookie: string }, projectId: string) =>
  (await jsonBody<{ items: any[] }>(await trashHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/trash?projectId=${projectId}` })))).items;
const requestApproval = (user: { cookie: string }, projectId: string) =>
  approvalHandler(asUser(user, { method: "POST", url: "https://tasketra.com/api/charter-approval", body: { projectId } }));
const readApproval = async (user: { cookie: string }, projectId: string) =>
  (await jsonBody<{ approval: any }>(await approvalHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/charter-approval?projectId=${projectId}` })))).approval;
const publicRead = (token: string) =>
  decisionPublicHandler(new Request(`https://tasketra.com/api/decision-public?token=${token}`, { method: "GET" }));
const answer = (token: string, chosenOption: string) =>
  decisionPublicHandler(new Request("https://tasketra.com/api/decision-public", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, chosenOption, responderName: "Dana Reyes" }),
  }));
const confirmFirstResponse = async (user: { cookie: string }, projectId: string) => {
  const { decisions } = await jsonBody<{ decisions: any[] }>(await decisionsHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/decisions?projectId=${projectId}` })));
  const recordId = decisions[0].records[0].id;
  const res = await decisionsHandler(asUser(user, { method: "PATCH", url: "https://tasketra.com/api/decisions", body: { id: decisions[0].id, action: "confirm", recordId } }));
  expect(res.status).toBe(200);
};

const FULL = {
  purpose: "Give residents one place for routine requests.",
  objectives: "Launch by June\nMove ten request types online",
  scope_in: "Portal, staff queue, SSO",
  scope_out: "Permitting system replacement",
  sponsor: "Dana Whitfield, VP Digital Services",
  budget: "$467,500 + $42,500 reserve",
  timeline: "Dec 2026 – Jun 2027",
  success: "40% of routine requests handled without staff help",
  pm_authority: "Approve spend to $10,000",
  risks: "SSO approval timing sits with central IT",
  exit_criteria: "Portal live for all residents, old forms retired",
};

async function seedOriginal(owner: { id: string }, projectId: string) {
  const [doc] = await db().sql`
    INSERT INTO documents (project_id, uploaded_by, filename, mime_type, size_bytes, blob_key)
    VALUES (${projectId}, ${owner.id}, 'Portal-Charter-signed.pdf', 'application/pdf', 1234, 'charter-delete-blob')
    RETURNING id
  `;
  return doc.id as string;
}

describe("charter delete and restore (v228.1)", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("round-trips the full charter and its original file through the Trash, byte-identical", async () => {
    const owner = await createTestUser("cd-roundtrip@example.com");
    const project = await createTestProject(owner.id, "P");
    await patch(owner, { id: project.id, charter: FULL });
    const docId = await seedOriginal(owner, project.id);
    await patch(owner, { id: project.id, charterOriginalDocumentId: docId });

    expect((await patch(owner, { id: project.id, deleteCharter: true })).status).toBe(200);

    const after = await getProject(owner, project.id);
    expect(after.charter).toEqual({});
    expect(after.charter_original_document_id).toBeNull();
    // The original followed the charter into the Trash; nothing destroyed.
    const [doc] = await db().sql`SELECT deleted_at FROM documents WHERE id = ${docId}`;
    expect(doc.deleted_at).not.toBeNull();
    const [counts] = await db().sql`
      SELECT (SELECT COUNT(*)::int FROM documents WHERE project_id = ${project.id}) AS docs,
             (SELECT COUNT(*)::int FROM projects WHERE owner_id = ${owner.id}) AS projects
    `;
    expect(counts).toEqual({ docs: 1, projects: 1 });

    const items = await trashItems(owner, project.id);
    const charterItem = items.find((i) => i.entity_type === "charter");
    expect(charterItem).toBeDefined();
    expect(charterItem.id).toBe(project.id);
    expect(charterItem.title).toBe("Project charter");
    expect(items.some((i) => i.entity_type === "document" && i.id === docId)).toBe(true);

    const restored = await patch(owner, { id: project.id, restoreCharter: true });
    expect(restored.status).toBe(200);
    const back = await getProject(owner, project.id);
    expect(back.charter).toEqual(FULL);
    expect(back.charter_original_document_id).toBe(docId);
    const [docBack] = await db().sql`SELECT deleted_at FROM documents WHERE id = ${docId}`;
    expect(docBack.deleted_at).toBeNull();
    expect((await trashItems(owner, project.id)).some((i) => i.entity_type === "charter")).toBe(false);

    const logRows = await db().sql`
      SELECT summary FROM activity_log WHERE project_id = ${project.id} AND summary IN ('charter deleted', 'charter restored') ORDER BY created_at
    `;
    expect(logRows.map((r) => r.summary)).toEqual(["charter deleted", "charter restored"]);
  });

  it("withdraws a pending sponsor request, kills its public link, and never resurrects it", async () => {
    const owner = await createTestUser("cd-pending@example.com");
    const project = await createTestProject(owner.id, "P");
    await patch(owner, { id: project.id, charter: { purpose: "Why", sponsor: "Dana" } });
    expect((await requestApproval(owner, project.id)).status).toBe(201);
    const approval = await readApproval(owner, project.id);
    expect(approval.status).toBe("pending");
    expect((await publicRead(approval.publicToken)).status).toBe(200);

    expect((await patch(owner, { id: project.id, deleteCharter: true })).status).toBe(200);

    expect(await readApproval(owner, project.id)).toBeNull();
    expect((await publicRead(approval.publicToken)).status).toBe(404);
    const [decision] = await db().sql`SELECT deleted_at FROM decision_requests WHERE id = ${approval.decisionId}`;
    expect(decision.deleted_at).not.toBeNull();

    expect((await patch(owner, { id: project.id, restoreCharter: true })).status).toBe(200);
    expect((await getProject(owner, project.id)).charter).toEqual({ purpose: "Why", sponsor: "Dana" });
    // The PM asks again — restoring the charter does not resend the request.
    expect(await readApproval(owner, project.id)).toBeNull();
    expect((await publicRead(approval.publicToken)).status).toBe(404);
  });

  it("carries an answered approval through delete and restore", async () => {
    const owner = await createTestUser("cd-answered@example.com");
    const project = await createTestProject(owner.id, "P");
    await patch(owner, { id: project.id, charter: { purpose: "Why", sponsor: "Dana" } });
    await requestApproval(owner, project.id);
    const { publicToken } = await readApproval(owner, project.id);
    await answer(publicToken, "Approve");
    await confirmFirstResponse(owner, project.id);
    expect((await readApproval(owner, project.id)).status).toBe("approved");

    expect((await patch(owner, { id: project.id, deleteCharter: true })).status).toBe(200);
    expect(await readApproval(owner, project.id)).toBeNull();
    // The answered decision itself is history — it is NOT deleted.
    const items = await trashItems(owner, project.id);
    expect(items.some((i) => i.entity_type === "decision")).toBe(false);

    expect((await patch(owner, { id: project.id, restoreCharter: true })).status).toBe(200);
    const approval = await readApproval(owner, project.id);
    expect(approval.status).toBe("approved");
    expect(approval.responderName).toBe("Dana Reyes");
    expect(approval.outdated).toBe(false);
  });

  it("refuses the unsafe shapes, in plain 400s, and strangers get 404", async () => {
    const owner = await createTestUser("cd-guards@example.com");
    const stranger = await createTestUser("cd-stranger@example.com");
    const project = await createTestProject(owner.id, "P");

    // Nothing to delete, nothing to restore.
    expect((await patch(owner, { id: project.id, deleteCharter: true })).status).toBe(400);
    expect((await patch(owner, { id: project.id, restoreCharter: true })).status).toBe(400);
    // The ordinary field path still refuses to wipe a charter.
    expect((await patch(owner, { id: project.id, charter: null })).status).toBe(400);

    await patch(owner, { id: project.id, charter: { purpose: "First" } });
    expect((await patch(stranger, { id: project.id, deleteCharter: true })).status).toBe(404);
    await patch(owner, { id: project.id, deleteCharter: true });

    // A new charter written while the old one sits in the Trash: neither
    // a second delete nor a restore may silently destroy either version.
    await patch(owner, { id: project.id, charter: { purpose: "Second" } });
    expect((await patch(owner, { id: project.id, deleteCharter: true })).status).toBe(400);
    expect((await patch(owner, { id: project.id, restoreCharter: true })).status).toBe(400);
    expect((await getProject(owner, project.id)).charter).toEqual({ purpose: "Second" });
  });

  it("emptying the Trash discards the charter and its original for good", async () => {
    const owner = await createTestUser("cd-purge@example.com");
    const project = await createTestProject(owner.id, "P");
    await patch(owner, { id: project.id, charter: FULL });
    const docId = await seedOriginal(owner, project.id);
    await patch(owner, { id: project.id, charterOriginalDocumentId: docId });
    expect((await patch(owner, { id: project.id, deleteCharter: true })).status).toBe(200);

    const res = await trashHandler(asUser(owner, { method: "DELETE", url: `https://tasketra.com/api/trash?projectId=${project.id}` }));
    expect(res.status).toBe(200);
    // The charter and its original file are both counted and both gone.
    expect((await jsonBody<any>(res)).deleted).toBe(2);
    const [docs] = await db().sql`SELECT COUNT(*) AS n FROM documents WHERE project_id = ${project.id}`;
    expect(Number(docs.n)).toBe(0);
    expect((await patch(owner, { id: project.id, restoreCharter: true })).status).toBe(400);
    expect(await trashItems(owner, project.id)).toEqual([]);
  });
});
