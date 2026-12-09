import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { db } from "../../lib/db.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import webhookSettings from "../webhook-settings.mts";
import { logActivity, webhookText } from "../../lib/activity.ts";

// v248: webhooks in the new design. Every message now carries a readable
// "text" line (so a Slack Incoming Webhook can post it), and Settings can
// send one test message to the saved address.
const URL = "https://tasketra.com/api/webhook-settings";
// A public address written as numbers, so the safety check needs no DNS.
const HOOK = "https://93.184.216.34/hook";
const ITEM = "00000000-0000-4000-8000-000000000001";

const save = (u: any, webhook_url: string) => webhookSettings(asUser(u, { method: "PATCH", url: URL, body: { webhook_url } }));
const test = (u: any, body: unknown = { test: true }) => webhookSettings(asUser(u, { method: "POST", url: URL, body }));

let fetchSpy: ReturnType<typeof vi.spyOn>;

describe("webhooks", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => {
    await resetTestDb();
    fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok", { status: 200 }));
  });
  afterEach(() => { fetchSpy.mockRestore(); });

  it("writes one readable line for each kind of change", () => {
    expect(webhookText("Intake Portal", { entityType: "task", entityTitle: "Draft plan", action: "updated", summary: "status: Not started → Done" }))
      .toBe("Intake Portal: Task “Draft plan” updated (status: Not started → Done)");
    expect(webhookText("Intake Portal", { entityType: "decision", entityTitle: "Pick a vendor", action: "created" }))
      .toBe("Intake Portal: Decision “Pick a vendor” created");
    expect(webhookText(null, { entityType: "cost_entry", entityTitle: null, action: "deleted" })).toBe("A project: Cost deleted");
  });

  it("sends the text line with every real message, keeping the fields it always had", async () => {
    const owner = await createTestUser("hook-real@example.com");
    const project = await createTestProject(owner.id, "Intake Portal");
    await save(owner, HOOK);
    await db().sql`UPDATE projects SET webhook_enabled = true WHERE id = ${project.id}`;
    await logActivity(db(), { projectId: project.id, entityType: "task", entityId: ITEM, entityTitle: "Draft plan", action: "created" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [to, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(to).toBe(HOOK);
    const payload = JSON.parse(String(init.body));
    expect(init.redirect).toBe("manual");
    expect(payload).toMatchObject({
      event: "task.created", project_id: project.id, project_name: "Intake Portal", entity_type: "task",
      entity_id: ITEM, entity_title: "Draft plan", action: "created", text: "Intake Portal: Task “Draft plan” created",
    });
  });

  it("sends nothing for a project that hasn't switched it on", async () => {
    const owner = await createTestUser("hook-off@example.com");
    const project = await createTestProject(owner.id);
    await save(owner, HOOK);
    await logActivity(db(), { projectId: project.id, entityType: "task", entityId: ITEM, entityTitle: "x", action: "created" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends a test message to the saved address and says it arrived", async () => {
    const owner = await createTestUser("hook-test@example.com");
    await save(owner, HOOK);
    const res = await test(owner);
    expect(res.status).toBe(200);
    expect(await jsonBody(res)).toEqual({ delivered: true });
    const [to, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(to).toBe(HOOK);
    expect(JSON.parse(String(init.body))).toMatchObject({ event: "test", text: "Tasketra test: your webhook is working." });
    expect(init.redirect).toBe("manual");
  });

  it("says plainly when the other tool refuses or can't be reached", async () => {
    const owner = await createTestUser("hook-fail@example.com");
    await save(owner, HOOK);
    fetchSpy.mockResolvedValueOnce(new Response("no", { status: 404 }));
    let body = await jsonBody<{ delivered: boolean; error: string }>(await test(owner));
    expect(body.delivered).toBe(false);
    expect(body.error).toContain("didn't accept the message");
    fetchSpy.mockRejectedValueOnce(new Error("timeout"));
    body = await jsonBody(await test(owner));
    expect(body.delivered).toBe(false);
    expect(body.error).toContain("couldn't reach that address");
  });

  it("needs a saved address, only uses that one, and limits how often", async () => {
    const owner = await createTestUser("hook-rules@example.com");
    const none = await test(owner);
    expect(none.status).toBe(400);
    expect((await jsonBody<{ error: string }>(none)).error).toBe("Save a webhook address first.");
    expect((await test(owner, { test: false })).status).toBe(400);

    await save(owner, HOOK);
    // An address in the request is ignored: only the saved one is used.
    await test(owner, { test: true, webhook_url: "https://198.51.100.7/elsewhere" });
    expect((fetchSpy.mock.calls[0] as [string])[0]).toBe(HOOK);
    for (let i = 0; i < 4; i++) await test(owner);
    const limited = await test(owner);
    expect(limited.status).toBe(429);
    expect(fetchSpy).toHaveBeenCalledTimes(5);
  });

  it("never sends a test to a private address, even one saved before the check existed", async () => {
    const owner = await createTestUser("hook-private@example.com");
    await db().sql`UPDATE users SET webhook_url = 'http://10.0.0.5/hook' WHERE id = ${owner.id}`;
    const body = await jsonBody<{ delivered: boolean }>(await test(owner));
    expect(body.delivered).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("needs a sign-in", async () => {
    const res = await webhookSettings(new Request(URL, { method: "POST", body: JSON.stringify({ test: true }) }));
    expect(res.status).toBe(401);
  });
});
