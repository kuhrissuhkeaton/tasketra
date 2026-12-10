import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";

// Every email goes to this stand-in: nothing is ever really sent.
const outbox: { to: string; subject: string; text: string; replyTo?: string; html?: string; headers?: Record<string, string> }[] = [];
vi.mock("../../lib/notify.ts", () => ({
  sendEmail: async (to: string, subject: string, text: string, replyTo?: string, html?: string, headers?: Record<string, string>) => {
    outbox.push({ to, subject, text, replyTo, html, headers });
    return { sent: true };
  },
}));

import prefsHandler from "../email-preferences.mts";
import newsUnsubscribe from "../news-unsubscribe.mts";
import pulse from "../founding-member-pulse.mts";
import decisionsHandler from "../decisions.mts";
import decisionPublicHandler from "../decision-public.mts";
import { countFoundingAudience, createBroadcast, sendNextBatch } from "../../lib/broadcast.ts";

// Redesign (Settings > Notifications; draft, migration 20261211120000): the
// emails a person can turn off, and the one-click link in check-ins and news.
// Runs against the throwaway test Postgres only.

const API = "https://tasketra.com/api";
type U = { id: string; email: string; cookie: string };
const prefs = async (user: U, method = "GET", body?: unknown) => {
  const res = await prefsHandler(asUser(user, { method, url: `${API}/email-preferences`, body }));
  return { status: res.status, body: await jsonBody<any>(res) };
};
const tokenFrom = (text: string) => text.match(/news-unsubscribe\?token=([0-9a-f]{48})/)?.[1] ?? null;
const stopPage = async (token: string, method = "GET") => {
  const res = await newsUnsubscribe(new Request(`${API}/news-unsubscribe?token=${token}`, { method }));
  return { status: res.status, html: await res.text() };
};

describe("email choices (Settings > Notifications)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); outbox.length = 0; });

  it("everyone starts with every email on, and can turn each off and on again", async () => {
    const me = await createTestUser("me@example.com");
    const founder = await createTestUser("founder@example.com", { foundingMember: true });
    expect(await prefs(me)).toEqual({ status: 200, body: { prefs: { decisionResponses: true, inviteAccepted: true, founderNews: true }, foundingMember: false } });
    expect((await prefs(founder)).body.foundingMember).toBe(true);

    const off = await prefs(me, "PATCH", { decisionResponses: false });
    expect(off.body.prefs).toEqual({ decisionResponses: false, inviteAccepted: true, founderNews: true });
    expect((await prefs(me, "PATCH", { decisionResponses: true, inviteAccepted: false })).body.prefs)
      .toEqual({ decisionResponses: true, inviteAccepted: false, founderNews: true });
    // Someone else's choices are untouched.
    expect((await prefs(founder)).body.prefs.inviteAccepted).toBe(true);
  });

  it("refuses unclear changes plainly, and needs a sign-in", async () => {
    const me = await createTestUser("me@example.com");
    expect(await prefs(me, "PATCH", {})).toEqual({ status: 400, body: { error: "Nothing to change. Choose a setting and try again." } });
    expect((await prefs(me, "PATCH", { founderNews: "no" })).status).toBe(400);
    expect((await prefs(me, "PATCH", { somethingElse: false })).status).toBe(400);
    expect((await prefsHandler(new Request(`${API}/email-preferences`))).status).toBe(401);
  });

  it("works on a paused account: choosing fewer emails is never blocked", async () => {
    const me = await createTestUser("paused@example.com");
    await db().sql`INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) VALUES (${me.id}, 'cus_p', 'sub_p', 'canceled')`;
    expect((await prefs(me, "PATCH", { founderNews: false })).status).toBe(200);
  });

  it("'Someone answered your decision' only goes to owners who want it", async () => {
    const owner = await createTestUser("owner@example.com");
    const project = await createTestProject(owner.id);
    const make = async () => {
      const res = await decisionsHandler(asUser(owner, {
        method: "POST", url: `${API}/decisions`,
        body: { projectId: project.id, title: "Which date works best?", options: ["Nov 20", "Nov 27"], stakeholderIds: [] },
      }));
      return (await jsonBody<any>(res)).decision.public_token as string;
    };
    const respond = (token: string) => decisionPublicHandler(new Request(`${API}/decision-public`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, chosenOption: "Nov 20", responderName: "Sponsor One" }),
    }));

    expect((await respond(await make())).status).toBe(201);
    expect(outbox.filter((m) => m.to === "owner@example.com" && m.subject.startsWith("Decision response"))).toHaveLength(1);

    await prefs(owner, "PATCH", { decisionResponses: false });
    outbox.length = 0;
    expect((await respond(await make())).status).toBe(201); // the answer is still recorded
    expect(outbox.filter((m) => m.to === "owner@example.com")).toHaveLength(0);
  });

  it("check-ins skip people who turned them off, and each one carries a personal stop link", async () => {
    await createTestUser("keen@example.com", { foundingMember: true });
    const quiet = await createTestUser("quiet@example.com", { foundingMember: true });
    await prefs(quiet, "PATCH", { founderNews: false });
    await (pulse as () => Promise<Response>)();
    expect(outbox.map((m) => m.to)).toEqual(["keen@example.com"]);
    const token = tokenFrom(outbox[0].text);
    expect(token).not.toBeNull();
    expect(outbox[0].text).toContain("To stop check-ins and news from Tasketra");
    // v256: the HTML shows a short "Unsubscribe" link, never the long address as text.
    const html = outbox[0].html!;
    expect(html).toContain(`>Unsubscribe</a>`);
    expect(html).toContain(`href="https://`);
    expect(html.replace(/href="[^"]*"/g, "")).not.toContain(token!);
    // Mail apps get the one-click unsubscribe header for the same link.
    expect(outbox[0].headers?.["List-Unsubscribe"]).toContain(`news-unsubscribe?token=${token}`);
    expect(outbox[0].headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("news broadcasts leave out people who turned them off, even after it was queued", async () => {
    const admin = await createTestUser("admin@example.com", { foundingMember: true });
    const a = await createTestUser("a@example.com", { foundingMember: true });
    const b = await createTestUser("b@example.com", { foundingMember: true });
    const c = await createTestUser("c@example.com", { foundingMember: true });
    await prefs(a, "PATCH", { founderNews: false });
    expect(await countFoundingAudience(db())).toBe(3);

    const { id, total } = await createBroadcast(db(), admin.id, { subject: "Big news", body: "Hi {first_name}", holdCheckin: false });
    expect(total).toBe(3);
    await prefs(c, "PATCH", { founderNews: false }); // changed their mind while it was waiting
    const { progress } = await sendNextBatch(db(), id, { gapMs: 0 });
    expect(outbox.map((m) => m.to).sort()).toEqual(["admin@example.com", "b@example.com"]);
    expect(progress).toMatchObject({ total: 2, sent: 2, failed: 0, pending: 0 });
    const toB = outbox.find((m) => m.to === "b@example.com")!;
    expect(toB.text).toContain("just reply and tell me");
    // v256: broadcasts get the branded HTML part, the short link and the header too.
    expect(toB.html).toContain(">Unsubscribe</a>");
    expect(toB.html!.replace(/href="[^"]*"/g, "")).not.toContain(tokenFrom(toB.text)!);
    expect(toB.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(tokenFrom(toB.text)).not.toBeNull();
    // The same person keeps the same link from one email to the next.
    const first = tokenFrom(toB.text);
    outbox.length = 0;
    const next = await createBroadcast(db(), admin.id, { subject: "More news", body: "Hello", holdCheckin: false });
    await sendNextBatch(db(), next.id, { gapMs: 0 });
    expect(tokenFrom(outbox.find((m) => m.to === b.email)!.text)).toBe(first);
  });

  it("the stop link asks first, then turns off only check-ins and news for that one person", async () => {
    const me = await createTestUser("me@example.com", { foundingMember: true });
    const other = await createTestUser("other@example.com", { foundingMember: true });
    await (pulse as () => Promise<Response>)();
    const token = tokenFrom(outbox.find((m) => m.to === "me@example.com")!.text)!;

    const ask = await stopPage(token);
    expect(ask.html).toContain("Stop these emails?");
    expect(ask.html).toContain("me@example.com");
    expect((await prefs(me)).body.prefs.founderNews).toBe(true); // opening the link changes nothing

    const done = await stopPage(token, "POST");
    expect(done.html).toContain("You are unsubscribed");
    expect(done.html).toContain("password resets and billing");
    expect((await prefs(me)).body.prefs).toEqual({ decisionResponses: true, inviteAccepted: true, founderNews: false });
    expect((await prefs(other)).body.prefs.founderNews).toBe(true);
    expect((await stopPage(token)).html).toContain("You are already unsubscribed");

    // Turning it back on in Settings keeps the same link working.
    await prefs(me, "PATCH", { founderNews: true });
    expect((await stopPage(token)).html).toContain("Stop these emails?");
  });

  it("a broken or made-up link explains itself and changes nothing", async () => {
    expect((await stopPage("abc")).html).toContain("This link does not work");
    expect((await stopPage("0".repeat(48), "POST")).html).toContain("This link does not work");
  });
});
