import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, asUser, jsonBody } from "./fixtures.ts";
import handler from "../sync-templates.mts";

// v217: saved Weekly Sync section arrangements, per audience, private to
// the owner. CRUD + validation + cross-user isolation.

const URL = "https://tasketra.com/api/sync-templates";
const SECTIONS = { order: ["counts", "decisions", "exceptions", "milestones", "wins", "blockers"], off: ["wins", "blockers"] };

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetTestDb);

describe("sync templates", () => {
  it("creates, lists, updates and deletes a template for its owner only", async () => {
    const a = await createTestUser("tpl-a@example.com");
    const b = await createTestUser("tpl-b@example.com");

    const created = await handler(asUser(a, { method: "POST", url: URL, body: { audience: "executive", name: "Board pack", sections: SECTIONS } }));
    expect(created.status).toBe(200);
    const { template } = await jsonBody(created);
    expect(template.name).toBe("Board pack");
    expect(template.audience).toBe("executive");
    expect(template.sections).toEqual(SECTIONS);

    const listA = await handler(asUser(a, { method: "GET", url: `${URL}?audience=executive` }));
    const { templates: listAData } = await jsonBody(listA);
    expect(listAData).toHaveLength(1);
    expect(listAData[0].id).toBe(template.id);

    // Another audience filter does not leak it; another user never sees it.
    const listTeam = await handler(asUser(a, { method: "GET", url: `${URL}?audience=team` }));
    expect((await jsonBody(listTeam)).templates).toHaveLength(0);
    const listB = await handler(asUser(b, { method: "GET", url: URL }));
    expect((await jsonBody(listB)).templates).toHaveLength(0);

    // Rename + replace the arrangement.
    const renamed = await handler(asUser(a, { method: "PUT", url: URL, body: { id: template.id, name: "Board pack v2" } }));
    expect(renamed.status).toBe(200);
    expect((await jsonBody(renamed)).template.name).toBe("Board pack v2");
    const rearranged = { order: ["counts", "exceptions", "decisions", "milestones", "wins", "blockers"], off: ["decisions"] };
    const updated = await handler(asUser(a, { method: "PUT", url: URL, body: { id: template.id, sections: rearranged } }));
    expect((await jsonBody(updated)).template.sections).toEqual(rearranged);

    // The other user cannot touch it.
    const foreignPut = await handler(asUser(b, { method: "PUT", url: URL, body: { id: template.id, name: "Stolen" } }));
    expect(foreignPut.status).toBe(404);
    const foreignDelete = await handler(asUser(b, { method: "DELETE", url: `${URL}?id=${template.id}` }));
    expect(foreignDelete.status).toBe(404);

    const gone = await handler(asUser(a, { method: "DELETE", url: `${URL}?id=${template.id}` }));
    expect(gone.status).toBe(200);
    const after = await handler(asUser(a, { method: "GET", url: URL }));
    expect((await jsonBody(after)).templates).toHaveLength(0);
    const goneAgain = await handler(asUser(a, { method: "DELETE", url: `${URL}?id=${template.id}` }));
    expect(goneAgain.status).toBe(404);
  });

  it("rejects bad input", async () => {
    const a = await createTestUser("tpl-c@example.com");
    const badAudience = await handler(asUser(a, { method: "POST", url: URL, body: { audience: "board", name: "X", sections: SECTIONS } }));
    expect(badAudience.status).toBe(400);
    const noName = await handler(asUser(a, { method: "POST", url: URL, body: { audience: "team", name: "  ", sections: SECTIONS } }));
    expect(noName.status).toBe(400);
    const badSections = await handler(asUser(a, { method: "POST", url: URL, body: { audience: "team", name: "X", sections: { order: "nope" } } }));
    expect(badSections.status).toBe(400);
    const badFilter = await handler(asUser(a, { method: "GET", url: `${URL}?audience=board` }));
    expect(badFilter.status).toBe(400);
  });

  it("requires authentication", async () => {
    const res = await handler(new Request(URL, { method: "GET" }));
    expect(res.status).toBe(401);
  });
});
