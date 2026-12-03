import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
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
