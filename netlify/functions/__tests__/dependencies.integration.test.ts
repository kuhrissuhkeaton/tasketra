import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import dependenciesHandler from "../dependencies.mts";

// v192 (Phase 5): description, owner_name, and needed_by are
// set-or-clear on PATCH -- an explicit null clears, an absent key
// leaves the stored value alone. Before v192 all three rode
// COALESCE, so once typed they could never be removed.
const URL = "https://tasketra.com/api/dependencies";

async function create(owner: any, projectId: string, extra: Record<string, unknown> = {}) {
  return dependenciesHandler(asUser(owner, { method: "POST", url: URL, body: { projectId, title: "Seed dependency", ...extra } }));
}
async function patch(owner: any, id: string, body: Record<string, unknown>) {
  return dependenciesHandler(asUser(owner, { method: "PATCH", url: URL, body: { id, ...body } }));
}
async function list(owner: any, projectId: string) {
  const res = await dependenciesHandler(asUser(owner, { method: "GET", url: `${URL}?projectId=${projectId}` }));
  return jsonBody<{ dependencies: any[] }>(res);
}

describe("dependency description/owner/needed-by set-or-clear", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("explicit nulls clear all three; an absent key leaves them alone", async () => {
    const owner = await createTestUser("dep-clear@example.com");
    const project = await createTestProject(owner.id);
    const { dependency } = await jsonBody<{ dependency: any }>(await create(owner, project.id, { description: "Keys for the integration", ownerName: "Sam", neededBy: "2027-01-15" }));
    expect(dependency.description).toBe("Keys for the integration");
    expect(dependency.owner_name).toBe("Sam");
    expect(String(dependency.needed_by).slice(0, 10)).toBe("2027-01-15");

    // A status-only patch leaves all three alone.
    await patch(owner, dependency.id, { status: "in_progress" });
    let { dependencies } = await list(owner, project.id);
    expect(dependencies[0].description).toBe("Keys for the integration");
    expect(dependencies[0].owner_name).toBe("Sam");
    expect(String(dependencies[0].needed_by).slice(0, 10)).toBe("2027-01-15");

    // Explicit nulls clear all three.
    await patch(owner, dependency.id, { description: null, ownerName: null, neededBy: null });
    ({ dependencies } = await list(owner, project.id));
    expect(dependencies[0].description).toBeNull();
    expect(dependencies[0].owner_name).toBeNull();
    expect(dependencies[0].needed_by).toBeNull();
  });
});
