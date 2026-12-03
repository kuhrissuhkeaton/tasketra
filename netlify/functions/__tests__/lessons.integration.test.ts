import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import lessonsHandler from "../lessons.mts";

// v194 (Phase 5): details and owner_name are set-or-clear on PATCH
// -- an explicit null clears, an absent key leaves the stored value
// alone. Before v194 both rode COALESCE, so once typed they could
// never be removed.
const URL = "https://tasketra.com/api/lessons";

async function create(owner: any, projectId: string, extra: Record<string, unknown> = {}) {
  return lessonsHandler(asUser(owner, { method: "POST", url: URL, body: { projectId, summary: "Seed lesson", ...extra } }));
}
async function patch(owner: any, id: string, body: Record<string, unknown>) {
  return lessonsHandler(asUser(owner, { method: "PATCH", url: URL, body: { id, ...body } }));
}
async function list(owner: any, projectId: string) {
  const res = await lessonsHandler(asUser(owner, { method: "GET", url: `${URL}?projectId=${projectId}` }));
  return jsonBody<{ lessons: any[] }>(res);
}

describe("lesson details/owner set-or-clear", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("explicit nulls clear both; an absent key leaves them alone", async () => {
    const owner = await createTestUser("lesson-clear@example.com");
    const project = await createTestProject(owner.id);
    const { lesson } = await jsonBody<{ lesson: any }>(await create(owner, project.id, { details: "Fifteen minutes, same time.", ownerName: "Sam" }));
    expect(lesson.details).toBe("Fifteen minutes, same time.");
    expect(lesson.owner_name).toBe("Sam");

    // A category-only patch leaves both alone.
    await patch(owner, lesson.id, { category: "went_poorly" });
    let { lessons } = await list(owner, project.id);
    expect(lessons[0].details).toBe("Fifteen minutes, same time.");
    expect(lessons[0].owner_name).toBe("Sam");

    // Explicit nulls clear both.
    await patch(owner, lesson.id, { details: null, ownerName: null });
    ({ lessons } = await list(owner, project.id));
    expect(lessons[0].details).toBeNull();
    expect(lessons[0].owner_name).toBeNull();
  });
});
