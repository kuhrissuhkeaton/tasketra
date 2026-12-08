import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import decisionsHandler from "../decisions.mts";
import meetingsHandler from "../meetings.mts";

// Redesign (Meetings, mockup R30; draft, migration 20261212120000): decisions
// made in a meeting are saved to Decisions and linked to that meeting.
// Runs against the throwaway test Postgres only.

const API = "https://tasketra.com/api";
type U = { id: string; email: string; cookie: string };
const call = async (h: (r: Request) => Promise<Response>, user: U, method: string, path: string, body?: unknown) => {
  const res = await h(asUser(user, { method, url: `${API}${path}`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};
const decisions = async (user: U, projectId: string) => (await call(decisionsHandler, user, "GET", `/decisions?projectId=${projectId}`)).body.decisions as any[];

async function world() {
  const owner = await createTestUser("owner@example.com");
  await db().sql`UPDATE users SET display_name = 'Jordan Lee' WHERE id = ${owner.id}`;
  const project = await createTestProject(owner.id, "Case system modernization");
  const meeting = (await call(meetingsHandler, owner, "POST", "/meetings", {
    projectId: project.id, title: "Steering committee", meetingType: "steering", meetingDate: "2026-12-08",
  })).body.meeting;
  return { owner, project, meeting };
}

describe("decisions made in meetings", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("records a one-sentence decision as decided, linked to the meeting", async () => {
    const { owner, project, meeting } = await world();
    const res = await call(decisionsHandler, owner, "POST", "/decisions", {
      projectId: project.id, meetingId: meeting.id, decided: "  Steering committee will   meet on Thursdays ",
    });
    expect(res.status).toBe(201);
    const [d] = await decisions(owner, project.id);
    expect(d).toMatchObject({
      title: "Steering committee will meet on Thursdays", status: "resolved",
      chosen_option: "Steering committee will meet on Thursdays", responder_name: "Jordan Lee",
      meeting: { id: meeting.id, title: "Steering committee", date: "2026-12-08" },
    });
    expect(d.outcome_confirmed_at).toBeTruthy();
    const [log] = await db().sql`SELECT summary FROM activity_log WHERE entity_id = ${d.id}`;
    expect(log.summary).toBe("Decision recorded in a meeting");
  });

  it("settles a waiting decision at a meeting, and reopening it clears the link", async () => {
    const { owner, project, meeting } = await world();
    const created = await call(decisionsHandler, owner, "POST", "/decisions", {
      projectId: project.id, title: "Approve acquisition strategy", options: ["Approve", "Revise"], stakeholderIds: [],
    });
    const id = created.body.decision.id;
    expect((await decisions(owner, project.id))[0].meeting).toBeNull();

    const settled = await call(decisionsHandler, owner, "PATCH", "/decisions", { id, action: "confirm", chosenOption: "Approve", meetingId: meeting.id });
    expect(settled.status).toBe(200);
    let [d] = await decisions(owner, project.id);
    expect(d).toMatchObject({ status: "resolved", chosen_option: "Approve", meeting: { id: meeting.id } });

    expect((await call(decisionsHandler, owner, "PATCH", "/decisions", { id, action: "reopen" })).status).toBe(200);
    [d] = await decisions(owner, project.id);
    expect(d.status).toBe("open");
    expect(d.meeting).toBeNull();
  });

  it("a plain confirm (not at a meeting) still works and links nothing", async () => {
    const { owner, project } = await world();
    const id = (await call(decisionsHandler, owner, "POST", "/decisions", {
      projectId: project.id, title: "Pick a day", options: ["Mon", "Thu"], stakeholderIds: [],
    })).body.decision.id;
    expect((await call(decisionsHandler, owner, "PATCH", "/decisions", { id, action: "confirm", chosenOption: "Thu" })).status).toBe(200);
    expect((await decisions(owner, project.id))[0]).toMatchObject({ status: "resolved", meeting: null });
  });

  it("refuses unclear or out-of-place requests plainly, and changes nothing", async () => {
    const { owner, project, meeting } = await world();
    const other = await createTestProject(owner.id, "Other project");
    const otherMeeting = (await call(meetingsHandler, owner, "POST", "/meetings", { projectId: other.id, title: "Elsewhere", meetingType: "other" })).body.meeting;

    expect(await call(decisionsHandler, owner, "POST", "/decisions", { projectId: project.id, meetingId: meeting.id, decided: "   " }))
      .toEqual({ status: 400, body: { error: "Write what was decided, in one sentence." } });
    expect((await call(decisionsHandler, owner, "POST", "/decisions", { projectId: project.id, meetingId: meeting.id, decided: "x".repeat(301) })).status).toBe(400);
    expect((await call(decisionsHandler, owner, "POST", "/decisions", { projectId: project.id, meetingId: otherMeeting.id, decided: "Meet Thursdays" })).body)
      .toEqual({ error: "That meeting was not found. It may have been deleted." });
    expect((await call(decisionsHandler, owner, "POST", "/decisions", { projectId: project.id, meetingId: "not-an-id", decided: "Meet Thursdays" })).status).toBe(404);

    const id = (await call(decisionsHandler, owner, "POST", "/decisions", {
      projectId: project.id, title: "Approve strategy", options: ["Approve", "Revise"], stakeholderIds: [],
    })).body.decision.id;
    const wrong = await call(decisionsHandler, owner, "PATCH", "/decisions", { id, action: "confirm", chosenOption: "Approve", meetingId: otherMeeting.id });
    expect(wrong.status).toBe(404);
    expect((await decisions(owner, project.id)).find((d) => d.id === id).status).toBe("open"); // nothing was written
  });

  it("someone without access to the project cannot record or settle anything there", async () => {
    const { project, meeting } = await world();
    const stranger = await createTestUser("stranger@example.com");
    expect((await call(decisionsHandler, stranger, "POST", "/decisions", { projectId: project.id, meetingId: meeting.id, decided: "Meet Thursdays" })).status).toBe(404);
    const [{ count }] = await db().sql`SELECT count(*)::int AS count FROM decision_requests`;
    expect(count).toBe(0);
  });

  it("a paused account can read but not record", async () => {
    const { owner, project, meeting } = await world();
    await db().sql`INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) VALUES (${owner.id}, 'cus_p', 'sub_p', 'canceled')`;
    expect((await call(decisionsHandler, owner, "POST", "/decisions", { projectId: project.id, meetingId: meeting.id, decided: "Meet Thursdays" })).status).toBe(403);
    expect(Array.isArray(await decisions(owner, project.id))).toBe(true);
  });

  it("deleting the meeting hides the link; restoring it brings the link back; the decision always stays", async () => {
    const { owner, project, meeting } = await world();
    await call(decisionsHandler, owner, "POST", "/decisions", { projectId: project.id, meetingId: meeting.id, decided: "Meet Thursdays" });
    expect((await call(meetingsHandler, owner, "DELETE", `/meetings?id=${meeting.id}`)).status).toBe(200);
    let [d] = await decisions(owner, project.id);
    expect(d).toMatchObject({ title: "Meet Thursdays", status: "resolved", meeting: null });
    await db().sql`UPDATE meetings SET deleted_at = NULL WHERE id = ${meeting.id}`;
    [d] = await decisions(owner, project.id);
    expect(d.meeting?.id).toBe(meeting.id);
  });
});
