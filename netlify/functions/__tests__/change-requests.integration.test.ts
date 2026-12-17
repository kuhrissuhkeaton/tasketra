import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, createTestDocument, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { setFlagForTests } from "../../lib/flags.ts";
import documentsHandler from "../documents.mts";
import changeRequestsHandler from "../change-requests.mts";

// v193 (Phase 5): description, reason, requested_by, decided_by,
// schedule_impact_days, and budget_impact are set-or-clear on PATCH
// -- an explicit null clears, an absent key leaves the stored value
// alone. Before v193 all six rode COALESCE, so once typed they
// could never be removed.
const URL = "https://tasketra.com/api/change-requests";

async function create(owner: any, projectId: string, extra: Record<string, unknown> = {}) {
  return changeRequestsHandler(asUser(owner, { method: "POST", url: URL, body: { projectId, title: "Seed change", ...extra } }));
}
async function patch(owner: any, id: string, body: Record<string, unknown>) {
  return changeRequestsHandler(asUser(owner, { method: "PATCH", url: URL, body: { id, ...body } }));
}
async function list(owner: any, projectId: string) {
  const res = await changeRequestsHandler(asUser(owner, { method: "GET", url: `${URL}?projectId=${projectId}` }));
  return jsonBody<{ changeRequests: any[] }>(res);
}

describe("change-request fields set-or-clear", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("rejects an edit from the register after the proposal has been decided", async () => {
    const owner = await createTestUser("cr-proposal@example.com");
    const project = await createTestProject(owner.id);
    const created = await create(owner, project.id, { scheduleImpactDays: -2, budgetImpact: 1800.5 });
    const { changeRequest: proposal } = await jsonBody<{ changeRequest: { id: string } }>(created);
    expect((await patch(owner, proposal.id, { title: "Ready for review", onlyIfProposed: true })).status).toBe(200);
    expect((await patch(owner, proposal.id, { status: "approved", decidedBy: "Sponsor" })).status).toBe(200);
    expect((await patch(owner, proposal.id, { title: "Stale edit", onlyIfProposed: true })).status).toBe(409);
    const { changeRequests } = await list(owner, project.id);
    expect(changeRequests[0]).toMatchObject({ title: "Ready for review", status: "approved", decided_by: "Sponsor", schedule_impact_days: -2 });
    expect(Number(changeRequests[0].budget_impact)).toBe(1800.5);
  });

  it("checks reviewer access, current proposal version, and CCB sign-offs before approving", async () => {
    const owner = await createTestUser("cr-review-owner@example.com");
    const reviewer = await createTestUser("cr-reviewer@example.com");
    const member = await createTestUser("cr-team-member@example.com");
    const project = await createTestProject(owner.id);
    await setFlagForTests(db(), "roles_mode", "on");
    await db().sql`UPDATE projects SET ccb_enabled = true WHERE id = ${project.id}`;
    await db().sql`
      INSERT INTO project_members (project_id, user_id, invited_email, status, access_role, joined_at, is_ccb_reviewer)
      VALUES (${project.id}, ${reviewer.id}, ${reviewer.email}, 'active', 'stakeholder', now(), true),
             (${project.id}, ${member.id}, ${member.email}, 'active', 'team_member', now(), false)
    `;
    type Response = { changeRequest: { id: string; updated_at: string; ccb_approvals: unknown[] } };
    const { changeRequest: proposal } = await jsonBody<Response>(await create(owner, project.id));
    const review = await changeRequestsHandler(asUser(reviewer, { method: "GET", url: `${URL}?projectId=${project.id}&review=1` }));
    expect(await review.json()).toMatchObject({
      review: { ccbEnabled: true, canSignOff: true, canDecide: true, reviewerEmails: [reviewer.email] },
    });
    const decide = (user: typeof owner, expectedUpdatedAt: string) =>
      patch(user, proposal.id, { reviewOutcome: "approved", expectedUpdatedAt, decidedBy: "Spoofed reviewer" });
    expect((await decide(member, proposal.updated_at)).status).toBe(403);
    expect((await decide(owner, proposal.updated_at)).status).toBe(400);
    const signOff = (expectedUpdatedAt: string) =>
      patch(reviewer, proposal.id, { ccbSignOff: true, expectedUpdatedAt });
    const signed = await signOff(proposal.updated_at);
    expect(signed.status).toBe(200);
    const { changeRequest: first } = await jsonBody<Response>(signed);
    expect(first.ccb_approvals).toHaveLength(1);
    const edited = await patch(owner, proposal.id, { onlyIfProposed: true, title: "Revised proposal" });
    const { changeRequest: revised } = await jsonBody<Response>(edited);
    expect(revised.ccb_approvals).toHaveLength(0);
    expect((await decide(owner, "2026-01-01T00:00:00Z")).status).toBe(409);
    expect((await decide(owner, revised.updated_at)).status).toBe(400);
    const resigned = await signOff(revised.updated_at);
    const { changeRequest: ready } = await jsonBody<Response>(resigned);
    const approved = await decide(owner, ready.updated_at);
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({ changeRequest: { status: "approved", decided_by: owner.email } });
    const rejected = await patch(owner, proposal.id, { reviewOutcome: "rejected", expectedUpdatedAt: ready.updated_at });
    expect(rejected.status).toBe(409);
  });

  it("lists fresh supporting file metadata using the existing project access rule", async () => {
    const owner = await createTestUser("cr-file-list@example.com");
    const outsider = await createTestUser("cr-file-list-outsider@example.com");
    const project = await createTestProject(owner.id);
    const other = await createTestProject(owner.id);
    const available = await createTestDocument(project.id, owner.id, 2048, { filename: "Evidence.pdf" });
    await createTestDocument(project.id, owner.id, 1024, { deleted: true });
    await createTestDocument(other.id, owner.id, 1024);
    const url = `https://tasketra.com/api/documents?projectId=${project.id}&metadataOnly=1`;
    expect((await documentsHandler(asUser(outsider, { method: "GET", url }))).status).toBe(404);
    const response = await documentsHandler(asUser(owner, { method: "GET", url }));
    expect(response.status).toBe(200);
    const payload = await jsonBody<{ documents: { id: string; filename: string }[] }>(response);
    expect(payload.documents.map(({ id, filename }) => ({ id, filename }))).toEqual([{ id: available.id, filename: "Evidence.pdf" }]);
    expect(payload).not.toHaveProperty("storage");
  });

  it("links only active same-project files and keeps decided links intact", async () => {
    const owner = await createTestUser("cr-files@example.com");
    const project = await createTestProject(owner.id);
    const differentProject = await createTestProject(owner.id);
    const local = await createTestDocument(project.id, owner.id, 2048);
    const other = await createTestDocument(differentProject.id, owner.id, 1024);
    const deleted = await createTestDocument(project.id, owner.id, 1024, { deleted: true });
    expect((await create(owner, project.id, { supportingDocumentIds: [other.id] })).status).toBe(400);
    expect((await create(owner, project.id, { supportingDocumentIds: [deleted.id] })).status).toBe(400);
    const submitted = await create(owner, project.id, { supportingDocumentIds: [local.id, local.id] });
    expect(submitted.status).toBe(201);
    const { changeRequest } = await jsonBody<{ changeRequest: { id: string; supporting_document_ids: string[] } }>(submitted);
    expect(changeRequest.supporting_document_ids).toEqual([local.id]);
    expect((await patch(owner, changeRequest.id, { supportingDocumentIds: [other.id] })).status).toBe(400);
    const updated = await patch(owner, changeRequest.id, { title: "Revised title" });
    expect((await jsonBody(updated)).changeRequest.supporting_document_ids).toEqual([local.id]);
    expect((await patch(owner, changeRequest.id, { supportingDocumentIds: [] })).status).toBe(200);
    expect((await patch(owner, changeRequest.id, { supportingDocumentIds: [local.id] })).status).toBe(200);
    expect((await patch(owner, changeRequest.id, { status: "approved" })).status).toBe(200);
    expect((await patch(owner, changeRequest.id, { supportingDocumentIds: [] })).status).toBe(409);
    expect((await list(owner, project.id)).changeRequests[0].supporting_document_ids).toEqual([local.id]);
  });

  it("explicit nulls clear all six; an absent key leaves them alone", async () => {
    const owner = await createTestUser("cr-clear@example.com");
    const project = await createTestProject(owner.id);
    const { changeRequest } = await jsonBody<{ changeRequest: any }>(await create(owner, project.id, {
      description: "SSO for enterprise", reason: "Sales blocker", requestedBy: "Dana",
      scheduleImpactDays: 5, budgetImpact: 2000,
    }));
    expect(changeRequest.description).toBe("SSO for enterprise");
    expect(changeRequest.schedule_impact_days).toBe(5);
    expect(Number(changeRequest.budget_impact)).toBe(2000);

    // A status-only patch leaves everything alone.
    await patch(owner, changeRequest.id, { status: "implemented" });
    let { changeRequests } = await list(owner, project.id);
    expect(changeRequests[0].description).toBe("SSO for enterprise");
    expect(changeRequests[0].reason).toBe("Sales blocker");
    expect(changeRequests[0].requested_by).toBe("Dana");
    expect(changeRequests[0].schedule_impact_days).toBe(5);
    expect(Number(changeRequests[0].budget_impact)).toBe(2000);

    // Explicit nulls clear them (decided_by set first, then cleared too).
    await patch(owner, changeRequest.id, { decidedBy: "Pat" });
    await patch(owner, changeRequest.id, { description: null, reason: null, requestedBy: null, decidedBy: null, scheduleImpactDays: null, budgetImpact: null });
    ({ changeRequests } = await list(owner, project.id));
    expect(changeRequests[0].description).toBeNull();
    expect(changeRequests[0].reason).toBeNull();
    expect(changeRequests[0].requested_by).toBeNull();
    expect(changeRequests[0].decided_by).toBeNull();
    expect(changeRequests[0].schedule_impact_days).toBeNull();
    expect(changeRequests[0].budget_impact).toBeNull();
  });
});
