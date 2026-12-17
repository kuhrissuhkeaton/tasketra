import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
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

  it("aggregates visible open projects, upcoming meetings, and open actions from older meetings", async () => {
    const owner = await createTestUser("agenda@example.com");
    const other = await createTestUser("outside-agenda@example.com");
    const alpha = await createTestProject(owner.id, "Alpha");
    const bravo = await createTestProject(owner.id, "Bravo");
    const closed = await createTestProject(owner.id, "Closed");
    const privateProject = await createTestProject(other.id, "Other project");
    const add = async (projectId: string, title: string, date: string | null, done = true, deleted = false) => {
      await db().sql`
        INSERT INTO meetings (project_id, title, meeting_date, notes, action_items, deleted_at)
        VALUES (${projectId}, ${title}, ${date}, 'Private meeting notes',
          ${JSON.stringify([{ id: title, text: "A follow-up", done }])}, ${deleted ? "2026-12-16" : null})
      `;
    };
    await add(alpha.id, "Upcoming", "2026-12-18");
    await add(bravo.id, "Older with open action", "2026-12-10", false);
    await add(bravo.id, "Undated with an open action", null, false);
    await add(alpha.id, "Older with done action", "2026-12-09");
    await add(bravo.id, "Deleted", "2026-12-19", false, true);
    await add(privateProject.id, "Outside access", "2026-12-22", false);
    await add(closed.id, "Closed project meeting", "2026-12-21");
    await db().sql`UPDATE projects SET closed_at = now() WHERE id = ${closed.id}`;
    const agendaUrl = "https://tasketra.com/api/meetings?agenda=1&from=2026-12-17";
    const response = await meetingsHandler(asUser(owner, { method: "GET", url: agendaUrl }));
    expect(response.status).toBe(200);
    const result = await jsonBody<{
      projects: { id: string; name: string }[];
      meetings: { title: string; notes?: string }[];
    }>(response);
    expect(result.projects.map(({ name }) => name)).toEqual(["Alpha", "Bravo"]);
    expect(result.meetings.map(({ title }) => title)).toEqual(["Upcoming", "Older with open action", "Undated with an open action"]);
    expect(result.meetings.every((m) => !("notes" in m))).toBe(true);
    expect((await meetingsHandler(new Request(agendaUrl))).status).toBe(401);
    expect((await meetingsHandler(asUser(owner, { method: "GET", url: agendaUrl.replace("12-17", "02-30") }))).status).toBe(400);
  });

  it("keeps meeting topics separate from notes and rejects a stale agenda save", async () => {
    const owner = await createTestUser("topics@example.com");
    const outside = await createTestUser("topics-outside@example.com");
    const project = await createTestProject(owner.id);
    const url = "https://tasketra.com/api/meetings";
    const request = (method: string, body?: unknown, user = owner) => meetingsHandler(asUser(user, { method, url, body }));
    const created = await request("POST", { projectId: project.id, title: "Weekly review", notes: "A meeting note" });
    expect(created.status).toBe(201);
    type MeetingResponse = { meeting: { id: string; notes: string | null; agenda_items: unknown[]; action_items: unknown[] } };
    const initial = (await jsonBody<MeetingResponse>(created)).meeting;
    expect(initial.agenda_items).toEqual([]);
    const topics = [{ id: "launch", text: "Review the launch", minutes: 15 }, { id: "owners", text: "Confirm owners", minutes: null }];
    const save = await request("PATCH", { id: initial.id, agendaItems: topics, expectedAgendaItems: [] });
    expect(save.status).toBe(200);
    expect((await jsonBody<MeetingResponse>(save)).meeting).toMatchObject({ agenda_items: topics, notes: "A meeting note", action_items: [] });
    expect((await request("PATCH", { id: initial.id, agendaItems: [], expectedAgendaItems: [] })).status).toBe(409);
    expect((await request("PATCH", { id: initial.id, agendaItems: [{ ...topics[0], minutes: -1 }], expectedAgendaItems: topics })).status).toBe(400);
    expect((await request("PATCH", { id: initial.id, agendaItems: [], expectedAgendaItems: topics }, outside)).status).toBe(404);
    const note = await request("PATCH", { id: initial.id, notes: "Updated notes" });
    expect((await jsonBody<MeetingResponse>(note)).meeting).toMatchObject({ agenda_items: topics, notes: "Updated notes" });
    const clear = await request("PATCH", { id: initial.id, agendaItems: [], expectedAgendaItems: topics });
    expect((await jsonBody<MeetingResponse>(clear)).meeting).toMatchObject({ agenda_items: [], notes: "Updated notes" });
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
