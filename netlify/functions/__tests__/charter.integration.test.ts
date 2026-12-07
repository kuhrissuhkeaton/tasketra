import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import projectHandler from "../project.mts";
import stageHandler from "../stage.mts";

const patch = (user: { cookie: string }, body: unknown) =>
  projectHandler(asUser(user, { method: "PATCH", url: "https://tasketra.com/api/project", body }));
const getProject = async (user: { cookie: string }, id: string) =>
  (await jsonBody<{ project: any }>(await projectHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/project?id=${id}` })))).project;

describe("project charter", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("starts empty", async () => {
    const owner = await createTestUser("charter-empty@example.com");
    const project = await createTestProject(owner.id, "P");
    expect((await getProject(owner, project.id)).charter).toEqual({});
  });

  it("saves a cleaned charter and replaces it wholesale", async () => {
    const owner = await createTestUser("charter-save@example.com");
    const project = await createTestProject(owner.id, "P");
    const res = await patch(owner, { id: project.id, charter: { purpose: "  Open a clinic ", sponsor: "Dana", junk: "x" } });
    expect(res.status).toBe(200);
    expect((await getProject(owner, project.id)).charter).toEqual({ purpose: "Open a clinic", sponsor: "Dana" });
    await patch(owner, { id: project.id, charter: { scope_in: "Build-out" } });
    expect((await getProject(owner, project.id)).charter).toEqual({ scope_in: "Build-out" });
  });

  it("rejects a charter that is not an object", async () => {
    const owner = await createTestUser("charter-bad@example.com");
    const project = await createTestProject(owner.id, "P");
    expect((await patch(owner, { id: project.id, charter: "hello" })).status).toBe(400);
    expect((await patch(owner, { id: project.id, charter: null })).status).toBe(400);
  });

  it("does not let a stranger edit it", async () => {
    const owner = await createTestUser("charter-owner@example.com");
    const stranger = await createTestUser("charter-stranger@example.com");
    const project = await createTestProject(owner.id, "P");
    expect((await patch(stranger, { id: project.id, charter: { purpose: "x" } })).status).toBe(404);
  });

  it("logs the change", async () => {
    const owner = await createTestUser("charter-log@example.com");
    const project = await createTestProject(owner.id, "P");
    await patch(owner, { id: project.id, charter: { purpose: "x" } });
    const rows = await db().sql`SELECT summary FROM activity_log WHERE project_id = ${project.id} AND summary = 'charter updated'`;
    expect(rows.length).toBe(1);
  });

  it("marks the Initiate charter row done once a purpose is saved", async () => {
    const owner = await createTestUser("charter-stage@example.com");
    const project = await createTestProject(owner.id, "P");
    await patch(owner, { id: project.id, stage: "initiate" });
    const read = async () => (await jsonBody<any>(await stageHandler(asUser(owner, { method: "GET", url: `https://tasketra.com/api/stage?projectId=${project.id}` })))).checklist.items[0];
    expect((await read()).status).toBe("todo");
    await patch(owner, { id: project.id, charter: { purpose: "Why" } });
    expect((await read()).status).toBe("done");
  });

  it("v228: a fully populated charter round-trips losslessly, PMBOK fields included", async () => {
    const owner = await createTestUser("charter-full@example.com");
    const project = await createTestProject(owner.id, "P");
    const full = {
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
    const res = await patch(owner, { id: project.id, charter: full });
    expect(res.status).toBe(200);
    expect((await getProject(owner, project.id)).charter).toEqual(full);
  });

  it("v228: the charter's original file attaches, reads back, and detaches", async () => {
    const owner = await createTestUser("charter-original@example.com");
    const project = await createTestProject(owner.id, "P");
    const database = db();
    const [doc] = await database.sql`
      INSERT INTO documents (project_id, uploaded_by, filename, mime_type, size_bytes, blob_key)
      VALUES (${project.id}, ${owner.id}, 'Portal-Charter-signed.pdf', 'application/pdf', 1234, 'test-blob-key')
      RETURNING id
    `;
    expect((await getProject(owner, project.id)).charter_original_document_id).toBeNull();

    const attached = await patch(owner, { id: project.id, charterOriginalDocumentId: doc.id });
    expect(attached.status).toBe(200);
    const after = await getProject(owner, project.id);
    expect(after.charter_original_document_id).toBe(doc.id);
    expect(after.owner_name).toBeDefined();

    const detached = await patch(owner, { id: project.id, charterOriginalDocumentId: null });
    expect(detached.status).toBe(200);
    expect((await getProject(owner, project.id)).charter_original_document_id).toBeNull();
    // Detaching never touches the document itself.
    const [stillThere] = await database.sql`SELECT deleted_at FROM documents WHERE id = ${doc.id}`;
    expect(stillThere.deleted_at).toBeNull();
  });

  it("v228: attaching a file that is not this project's live document is refused", async () => {
    const owner = await createTestUser("charter-original-bad@example.com");
    const project = await createTestProject(owner.id, "P");
    const other = await createTestProject(owner.id, "Other");
    const database = db();
    const [doc] = await database.sql`
      INSERT INTO documents (project_id, uploaded_by, filename, mime_type, size_bytes, blob_key)
      VALUES (${other.id}, ${owner.id}, 'other.pdf', 'application/pdf', 10, 'test-blob-key-2')
      RETURNING id
    `;
    expect((await patch(owner, { id: project.id, charterOriginalDocumentId: doc.id })).status).toBe(400);
    expect((await patch(owner, { id: project.id, charterOriginalDocumentId: "00000000-0000-0000-0000-000000000000" })).status).toBe(400);
    expect((await getProject(owner, project.id)).charter_original_document_id).toBeNull();
  });
});
