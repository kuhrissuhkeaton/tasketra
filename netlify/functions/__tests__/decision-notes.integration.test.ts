import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import decisionsHandler from "../decisions.mts";
import decisionPublicHandler from "../decision-public.mts";

// v206: private notes on decisions -- team-only working notes. The notes
// action updates only the notes column, on open AND resolved decisions,
// and the public/share endpoint must never carry the notes: the approver
// sees title, context and options only.
const NOTE = "INTERNAL ONLY: the sponsor is stalling until the budget lands.";

const patch = (user: any, body: unknown) =>
  decisionsHandler(asUser(user, { method: "PATCH", url: "https://app.tasketra.com/api/decisions", body }));

const getDecisions = async (user: any, projectId: string) =>
  jsonBody<any>(await decisionsHandler(asUser(user, {
    method: "GET", url: `https://app.tasketra.com/api/decisions?projectId=${projectId}`,
  })));

const publicGet = async (token: string) =>
  jsonBody<any>(await decisionPublicHandler(new Request(
    `https://app.tasketra.com/api/decision-public?token=${token}`,
  )));

async function makeDecision(owner: any, projectId: string) {
  const res = await decisionsHandler(asUser(owner, {
    method: "POST", url: "https://app.tasketra.com/api/decisions",
    body: { projectId, title: "Which date works best?", context: "Pick before Friday.", options: ["Nov 20", "Nov 27"], stakeholderIds: [] },
  }));
  expect(res.status).toBe(201);
  const { decision } = await jsonBody<any>(res);
  return decision;
}

describe("decision private notes (v206)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("notes save on an open decision and come back on the project GET", async () => {
    const owner = await createTestUser("owner@example.com");
    const project = await createTestProject(owner.id);
    const decision = await makeDecision(owner, project.id);

    const res = await patch(owner, { id: decision.id, action: "notes", notes: NOTE });
    expect(res.status).toBe(200);

    const { decisions } = await getDecisions(owner, project.id);
    expect(decisions).toHaveLength(1);
    expect(decisions[0].notes).toBe(NOTE);
    expect(decisions[0].title).toBe("Which date works best?");
    expect(decisions[0].status).toBe("open");
  });

  it("notes save on a resolved decision without changing anything else", async () => {
    const owner = await createTestUser("owner@example.com");
    const project = await createTestProject(owner.id);
    const decision = await makeDecision(owner, project.id);

    const confirmed = await patch(owner, { id: decision.id, action: "confirm", chosenOption: "Nov 20" });
    expect(confirmed.status).toBe(200);

    const res = await patch(owner, { id: decision.id, action: "notes", notes: NOTE });
    expect(res.status).toBe(200);

    const { decisions } = await getDecisions(owner, project.id);
    expect(decisions[0].notes).toBe(NOTE);
    expect(decisions[0].status).toBe("resolved");
    expect(decisions[0].title).toBe("Which date works best?");
    expect(decisions[0].context).toBe("Pick before Friday.");
    expect(decisions[0].chosen_option).toBe("Nov 20");

    // Clearing saves null, and still leaves the decision resolved.
    expect((await patch(owner, { id: decision.id, action: "notes", notes: "" })).status).toBe(200);
    const afterClear = await getDecisions(owner, project.id);
    expect(afterClear.decisions[0].notes).toBeNull();
    expect(afterClear.decisions[0].status).toBe("resolved");
  });

  it("the public endpoint never carries notes, open or resolved", async () => {
    const owner = await createTestUser("owner@example.com");
    const project = await createTestProject(owner.id);
    const decision = await makeDecision(owner, project.id);

    expect((await patch(owner, { id: decision.id, action: "notes", notes: NOTE })).status).toBe(200);

    let pub = await publicGet(decision.public_token);
    expect("notes" in pub.decision).toBe(false);
    expect(JSON.stringify(pub)).not.toContain("stalling");

    await patch(owner, { id: decision.id, action: "confirm", chosenOption: "Nov 27" });
    expect((await patch(owner, { id: decision.id, action: "notes", notes: NOTE })).status).toBe(200);

    pub = await publicGet(decision.public_token);
    expect(pub.decision.status).toBe("resolved");
    expect("notes" in pub.decision).toBe(false);
    expect(JSON.stringify(pub)).not.toContain("stalling");
  });

  it("the edit action still refuses a resolved decision", async () => {
    const owner = await createTestUser("owner@example.com");
    const project = await createTestProject(owner.id);
    const decision = await makeDecision(owner, project.id);

    await patch(owner, { id: decision.id, action: "confirm", chosenOption: "Nov 20" });
    const res = await patch(owner, { id: decision.id, action: "edit", title: "Changed title" });
    expect(res.status).toBe(409);

    const { decisions } = await getDecisions(owner, project.id);
    expect(decisions[0].title).toBe("Which date works best?");
  });
});
