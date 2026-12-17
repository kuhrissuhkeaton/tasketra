import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import issuesHandler from "../issues.mts";

// v190 (Phase 5): description and owner_name are set-or-clear on PATCH,
// like resolution (the M5 rider) -- an explicit null clears, an absent
// key leaves the stored value alone. Before v190 both rode COALESCE, so
// once typed they could never be removed.
const URL = "https://tasketra.com/api/issues";

async function create(owner: any, projectId: string, extra: Record<string, unknown> = {}) {
  return issuesHandler(asUser(owner, { method: "POST", url: URL, body: { projectId, title: "Seed issue", ...extra } }));
}
async function patch(owner: any, id: string, body: Record<string, unknown>) {
  return issuesHandler(asUser(owner, { method: "PATCH", url: URL, body: { id, ...body } }));
}
async function list(owner: any, projectId: string) {
  const res = await issuesHandler(asUser(owner, { method: "GET", url: `${URL}?projectId=${projectId}` }));
  return jsonBody<{ issues: any[] }>(res);
}

describe("issue description/owner set-or-clear", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("creates one linked issue per request and preserves the original assessment", async () => {
    const owner = await createTestUser("linked-issue@example.com");
    const outsider = await createTestUser("outside-linked-issue@example.com");
    const project = await createTestProject(owner.id);
    const other = await createTestProject(owner.id);
    const [risk] = await db().sql`
      INSERT INTO risks (project_id, title, probability, impact, probability_score, impact_score)
      VALUES (${project.id}, 'Vendor date slips', 'medium', 'high', 3, 5)
      RETURNING id
    `;
    const requestId = crypto.randomUUID();
    const details = { sourceRiskId: risk.id, requestId, title: "Vendor missed delivery", description: "Test launch blocked", ownerName: "Jordan", severity: "critical" };
    expect((await create(outsider, project.id, details)).status).toBe(404);
    expect((await create(owner, other.id, details)).status).toBe(404);
    expect((await create(owner, project.id, { ...details, requestId: "bad-id" })).status).toBe(400);
    const responses = await Promise.all([create(owner, project.id, details), create(owner, project.id, details)]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 201]);
    for (const response of responses) {
      const { issue } = await jsonBody<{ issue: { id: string; source_risk_id: string } }>(response);
      expect(issue).toMatchObject({
        id: requestId, status: "open", owner_name: "Jordan", severity: "critical", source_risk_id: risk.id,
        source_risk_snapshot: { title: "Vendor date slips", probability: "medium", impact: "high", probability_score: 3, impact_score: 5 },
      });
    }
    const [original] = await db().sql`SELECT title, status FROM risks WHERE id = ${risk.id}`;
    expect(original).toMatchObject({ title: "Vendor date slips", status: "open" });
    await db().sql`UPDATE risks SET title = 'Updated vendor risk', impact = 'medium' WHERE id = ${risk.id}`;
    const { issues } = await list(owner, project.id);
    expect(issues).toHaveLength(1);
    expect(issues[0].source_risk_snapshot).toMatchObject({ title: "Vendor date slips", impact: "high" });
  });

  it("an explicit null clears description and owner; an absent key leaves them alone", async () => {
    const owner = await createTestUser("iss-clear@example.com");
    const project = await createTestProject(owner.id);
    const { issue } = await jsonBody<{ issue: any }>(await create(owner, project.id, { description: "Portal is down", ownerName: "Sam" }));
    expect(issue.description).toBe("Portal is down");
    expect(issue.owner_name).toBe("Sam");

    // A status-only patch leaves both alone.
    await patch(owner, issue.id, { status: "in_progress" });
    let { issues } = await list(owner, project.id);
    expect(issues[0].description).toBe("Portal is down");
    expect(issues[0].owner_name).toBe("Sam");

    // Explicit nulls clear both.
    await patch(owner, issue.id, { description: null, ownerName: null });
    ({ issues } = await list(owner, project.id));
    expect(issues[0].description).toBeNull();
    expect(issues[0].owner_name).toBeNull();

    // And values set again afterwards.
    await patch(owner, issue.id, { description: "Back up, degraded", ownerName: "Jo" });
    ({ issues } = await list(owner, project.id));
    expect(issues[0].description).toBe("Back up, degraded");
    expect(issues[0].owner_name).toBe("Jo");
  });
});
