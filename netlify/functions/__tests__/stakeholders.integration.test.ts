import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { setupTestDb, teardownTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import stakeholdersHandler from "../stakeholders.mts";

// v195 (Phase 5): role and email are set-or-clear on PATCH -- an explicit
// null clears, an absent key leaves the stored value alone. Before v195
// both rode COALESCE, so once typed they could never be removed. (Phone,
// power, interest, contact and notes were already set-or-clear.)
const URL = "https://tasketra.com/api/stakeholders";

let owner: { id: string; cookie: string };
let projectId: string;
let stakeholderId: string;

beforeAll(async () => {
  await setupTestDb();
  owner = await createTestUser("sh-owner@example.com") as any;
  const project = await createTestProject(owner.id, "Stakeholder clear project");
  projectId = project.id;
  const created = await jsonBody<any>(await stakeholdersHandler(asUser(owner, {
    method: "POST", url: URL,
    body: { projectId, name: "Pat Sponsor", email: "pat@example.com", role: "Sponsor" },
  })));
  stakeholderId = created.stakeholder.id;
});

afterAll(async () => {
  await teardownTestDb();
});

async function patch(body: Record<string, unknown>) {
  return jsonBody<any>(await stakeholdersHandler(asUser(owner, {
    method: "PATCH", url: URL, body: { id: stakeholderId, ...body },
  })));
}

describe("stakeholders role/email set-or-clear (v195)", () => {
  it("clears the role with an explicit null and leaves email alone", async () => {
    const { stakeholder } = await patch({ role: null });
    expect(stakeholder.role).toBeNull();
    expect(stakeholder.email).toBe("pat@example.com");
  });

  it("clears the email with an explicit null and leaves an absent key unchanged", async () => {
    const set = await patch({ role: "Advisor" });
    expect(set.stakeholder.role).toBe("Advisor");
    const cleared = await patch({ email: null });
    expect(cleared.stakeholder.email).toBeNull();
    expect(cleared.stakeholder.role).toBe("Advisor");
  });
});
