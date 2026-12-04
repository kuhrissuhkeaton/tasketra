import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import meetingsHandler from "../meetings.mts";

// v199: meeting_date, attendees and notes are set-or-clear by key
// presence -- an explicit null clears, an absent key keeps the stored
// value. Before v199 they were COALESCE-only and could never be cleared.
describe("meetings (v199 set-or-clear)", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("clears date, attendees and notes on explicit null, and keeps them when the keys are absent", async () => {
    const owner = await createTestUser("m-clear@example.com");
    const project = await createTestProject(owner.id);
    const create = await meetingsHandler(
      asUser(owner, { method: "POST", url: "https://tasketra.com/api/meetings", body: { projectId: project.id, title: "Weekly status", meetingType: "status", meetingDate: "2026-11-20", attendees: "Karissa, Steve", notes: "Decided the launch date." } })
    );
    expect(create.status).toBe(201);
    const { meeting } = await jsonBody<{ meeting: any }>(create);
    expect(meeting.attendees).toBe("Karissa, Steve");
    expect(meeting.notes).toBe("Decided the launch date.");

    const keep = await meetingsHandler(
      asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/meetings", body: { id: meeting.id, title: "Weekly status (renamed)" } })
    );
    const kept = await jsonBody<{ meeting: any }>(keep);
    expect(kept.meeting.title).toBe("Weekly status (renamed)");
    expect(kept.meeting.attendees).toBe("Karissa, Steve");
    expect(kept.meeting.notes).toBe("Decided the launch date.");

    const clear = await meetingsHandler(
      asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/meetings", body: { id: meeting.id, meetingDate: null, attendees: null, notes: null } })
    );
    expect(clear.status).toBe(200);
    const cleared = await jsonBody<{ meeting: any }>(clear);
    expect(cleared.meeting.meeting_date).toBeNull();
    expect(cleared.meeting.attendees).toBeNull();
    expect(cleared.meeting.notes).toBeNull();
  });

  it("restores a deleted meeting", async () => {
    const owner = await createTestUser("m-restore@example.com");
    const project = await createTestProject(owner.id);
    const create = await meetingsHandler(
      asUser(owner, { method: "POST", url: "https://tasketra.com/api/meetings", body: { projectId: project.id, title: "Kickoff", meetingType: "kickoff" } })
    );
    const { meeting } = await jsonBody<{ meeting: any }>(create);
    const del = await meetingsHandler(
      asUser(owner, { method: "DELETE", url: `https://tasketra.com/api/meetings?id=${meeting.id}` })
    );
    expect(del.status).toBe(200);
    const restore = await meetingsHandler(
      asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/meetings", body: { id: meeting.id, restore: true } })
    );
    expect(restore.status).toBe(200);
    const list = await meetingsHandler(
      asUser(owner, { method: "GET", url: `https://tasketra.com/api/meetings?projectId=${project.id}` })
    );
    const { meetings } = await jsonBody<{ meetings: any[] }>(list);
    expect(meetings).toHaveLength(1);
  });
});
