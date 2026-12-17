import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import communicationsHandler from "../communications.mts";
import { db } from "../../lib/db.ts";
import { setFlagForTests } from "../../lib/flags.ts";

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

  it("validates, preserves and clears the next send date", async () => {
    const owner = await createTestUser("c-date@example.com");
    const project = await createTestProject(owner.id);
    const url = "https://tasketra.com/api/communications";
    const send = (method: string, body: object) => communicationsHandler(asUser(owner, { method, url, body }));
    const initial = { projectId: project.id, audience: "Sponsor", topic: "Weekly briefing" };
    expect((await send("POST", { ...initial, nextSendDate: "2027-02-29" })).status).toBe(400);
    const created = await send("POST", { ...initial, nextSendDate: "2027-01-08" });
    expect(created.status).toBe(201);
    const { commPlanItem } = await jsonBody<{ commPlanItem: { id: string; next_send_date: string | null } }>(created);
    expect(commPlanItem.next_send_date).toBe("2027-01-08");
    const kept = await send("PATCH", { id: commPlanItem.id, frequency: "monthly" });
    expect(await kept.json()).toMatchObject({ commPlanItem: { next_send_date: "2027-01-08" } });
    expect((await send("PATCH", { id: commPlanItem.id, nextSendDate: "" })).status).toBe(400);
    const cleared = await send("PATCH", { id: commPlanItem.id, nextSendDate: null });
    expect(await cleared.json()).toMatchObject({ commPlanItem: { next_send_date: null } });
  });

  it("records a retry-safe snapshot and preserves it after a plan entry is purged", async () => {
    const owner = await createTestUser("c-history@example.com");
    const project = await createTestProject(owner.id);
    const url = "https://tasketra.com/api/communications";
    const write = (method: string, body: object) => communicationsHandler(asUser(owner, { method, url, body }));
    const created = await write("POST", { projectId: project.id, audience: "Sponsor", topic: "Briefing", ownerName: "Jordan", nextSendDate: "2027-01-08" });
    const { commPlanItem } = await jsonBody<{ commPlanItem: { id: string } }>(created);
    const record = { id: crypto.randomUUID(), action: "record_sent", projectId: project.id, planItemId: commPlanItem.id, sentOn: "2026-12-16", notes: "  Pilot summary delivered  " };
    expect((await write("POST", { ...record, sentOn: "2026-02-30" })).status).toBe(400);
    const sent = await write("POST", record);
    expect(sent.status).toBe(201);
    const snapshot = await sent.json();
    expect(snapshot).toMatchObject({ sentUpdate: { topic: "Briefing", audience: "Sponsor", owner_name: "Jordan", notes: "Pilot summary delivered", sent_on: "2026-12-16" } });
    const plan = await communicationsHandler(asUser(owner, { method: "GET", url: `${url}?projectId=${project.id}` }));
    expect(await plan.json()).toMatchObject({ commPlanItems: [{ next_send_date: "2027-01-08" }] });
    await write("PATCH", { id: commPlanItem.id, topic: "New title", channel: "chat" });
    expect(await (await write("POST", record)).json()).toEqual(snapshot);
    await db().sql`DELETE FROM comm_plan_items WHERE id = ${commPlanItem.id}`;
    const history = await communicationsHandler(asUser(owner, { method: "GET", url: `${url}?projectId=${project.id}&history=1` }));
    expect(await history.json()).toEqual({ sentUpdates: [(snapshot as { sentUpdate: unknown }).sentUpdate] });
    expect(await (await write("POST", record)).json()).toEqual(snapshot);
    expect((await write("POST", { ...record, id: crypto.randomUUID() })).status).toBe(404);
  });

  it("enforces project access and edit roles for sent updates", async () => {
    const owner = await createTestUser("c-history-owner@example.com");
    const member = await createTestUser("c-history-member@example.com");
    const stranger = await createTestUser("c-history-stranger@example.com");
    const project = await createTestProject(owner.id);
    const anotherProject = await createTestProject(owner.id);
    const url = "https://tasketra.com/api/communications";
    const created = await communicationsHandler(asUser(owner, { method: "POST", url, body: { projectId: project.id, audience: "Team", topic: "Pilot update" } }));
    const { commPlanItem } = await jsonBody<{ commPlanItem: { id: string } }>(created);
    const record = { id: crypto.randomUUID(), action: "record_sent", projectId: project.id, planItemId: commPlanItem.id, sentOn: "2026-12-16" };
    const recordAs = (user: typeof owner, body = record) => communicationsHandler(asUser(user, { method: "POST", url, body }));
    const listAs = (user: typeof owner) => communicationsHandler(asUser(user, { method: "GET", url: `${url}?projectId=${project.id}&history=1` }));
    await setFlagForTests(db(), "roles_mode", "on");
    await db().sql`
      INSERT INTO project_members (project_id, user_id, invited_email, status, access_role, joined_at)
      VALUES (${project.id}, ${member.id}, ${member.email}, 'active', 'team_member', now())
    `;
    expect((await recordAs(stranger)).status).toBe(404);
    expect((await listAs(stranger)).status).toBe(404);
    expect((await recordAs(member)).status).toBe(403);
    expect((await recordAs(owner, { ...record, projectId: anotherProject.id })).status).toBe(404);
    expect((await recordAs(owner)).status).toBe(201);
    expect(await (await listAs(member)).json()).toMatchObject({ sentUpdates: [{ topic: "Pilot update" }] });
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
