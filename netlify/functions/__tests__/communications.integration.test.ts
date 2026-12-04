import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import communicationsHandler from "../communications.mts";

// v198: owner_name and notes are set-or-clear by key presence -- an
// explicit null clears, an absent key keeps the stored value. Before
// v198 they were COALESCE-only and could never be cleared.
describe("communications (v198 set-or-clear)", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("clears owner and notes on explicit null, and keeps them when the keys are absent", async () => {
    const owner = await createTestUser("c-clear@example.com");
    const project = await createTestProject(owner.id);
    const create = await communicationsHandler(
      asUser(owner, { method: "POST", url: "https://tasketra.com/api/communications", body: { projectId: project.id, audience: "Sponsor", topic: "Status report", ownerName: "Karissa", notes: "Send Fridays" } })
    );
    expect(create.status).toBe(201);
    const { commPlanItem } = await jsonBody<{ commPlanItem: any }>(create);
    expect(commPlanItem.owner_name).toBe("Karissa");
    expect(commPlanItem.notes).toBe("Send Fridays");

    const keep = await communicationsHandler(
      asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/communications", body: { id: commPlanItem.id, frequency: "monthly" } })
    );
    const kept = await jsonBody<{ commPlanItem: any }>(keep);
    expect(kept.commPlanItem.owner_name).toBe("Karissa");
    expect(kept.commPlanItem.notes).toBe("Send Fridays");
    expect(kept.commPlanItem.frequency).toBe("monthly");

    const clear = await communicationsHandler(
      asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/communications", body: { id: commPlanItem.id, ownerName: null, notes: null } })
    );
    expect(clear.status).toBe(200);
    const cleared = await jsonBody<{ commPlanItem: any }>(clear);
    expect(cleared.commPlanItem.owner_name).toBeNull();
    expect(cleared.commPlanItem.notes).toBeNull();
  });

  it("restores a deleted plan item", async () => {
    const owner = await createTestUser("c-restore@example.com");
    const project = await createTestProject(owner.id);
    const create = await communicationsHandler(
      asUser(owner, { method: "POST", url: "https://tasketra.com/api/communications", body: { projectId: project.id, audience: "Team", topic: "Standup notes" } })
    );
    const { commPlanItem } = await jsonBody<{ commPlanItem: any }>(create);
    const del = await communicationsHandler(
      asUser(owner, { method: "DELETE", url: `https://tasketra.com/api/communications?id=${commPlanItem.id}` })
    );
    expect(del.status).toBe(200);
    const restore = await communicationsHandler(
      asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/communications", body: { id: commPlanItem.id, restore: true } })
    );
    expect(restore.status).toBe(200);
    const list = await communicationsHandler(
      asUser(owner, { method: "GET", url: `https://tasketra.com/api/communications?projectId=${project.id}` })
    );
    const { commPlanItems } = await jsonBody<{ commPlanItems: any[] }>(list);
    expect(commPlanItems).toHaveLength(1);
  });
});
