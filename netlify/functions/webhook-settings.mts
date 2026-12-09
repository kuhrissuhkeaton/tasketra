import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { isObviouslyUnsafeWebhookUrl, isWebhookUrlSafeToDispatch } from "../lib/ssrf-guard.ts";
import { checkRateLimit } from "../lib/rate-limit.ts";
import { withSentry } from "../lib/sentry.ts";

// Account-wide outbound webhook URL -- one per user, shared across every
// project they own. Individual projects opt in/out via projects.webhook_enabled
// (see project.mts PATCH), but the URL itself lives here so it's configured
// once rather than re-entered per project.

const TESTS_PER_TEN_MINUTES = 5;

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  const database = db();

  if (req.method === "GET") {
    const [user] = await database.sql`SELECT webhook_url FROM users WHERE id = ${userId}`;
    return json({ webhook_url: user?.webhook_url || null });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const raw = typeof body?.webhook_url === "string" ? body.webhook_url.trim() : "";
    if (raw) {
      try {
        const parsed = new URL(raw);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return json({ error: "Webhook URL must start with http:// or https://" }, { status: 400 });
        }
      } catch {
        return json({ error: "That doesn't look like a valid URL." }, { status: 400 });
      }
      if (isObviouslyUnsafeWebhookUrl(raw)) {
        return json({ error: "That URL points at a private or internal address, which isn't allowed for webhooks." }, { status: 400 });
      }
    }
    const [user] = await database.sql`
      UPDATE users SET webhook_url = ${raw || null} WHERE id = ${userId}
      RETURNING webhook_url
    `;
    return json({ webhook_url: user?.webhook_url || null });
  }

  // v248: "Send a test" -- one sample message to the saved address, so people
  // can check their setup without changing a real project. Only ever the
  // address already saved (never one sent in the request), with the same
  // safety check as real messages, and a few per ten minutes at most.
  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    if (body?.test !== true) return json({ error: "Nothing to do." }, { status: 400 });
    const [user] = await database.sql`SELECT webhook_url FROM users WHERE id = ${userId}`;
    const url = user?.webhook_url as string | null;
    if (!url) return json({ error: "Save a webhook address first." }, { status: 400 });
    if (!(await checkRateLimit(database, `webhook-test:${userId}`, TESTS_PER_TEN_MINUTES, 10))) {
      return json({ error: "That's a few tests in a row. Try again in a few minutes." }, { status: 429 });
    }
    if (!(await isWebhookUrlSafeToDispatch(url))) {
      return json({ delivered: false, error: "We couldn't reach that address. Check that it's a public web address." });
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "test",
          text: "Tasketra test: your webhook is working.",
          project_id: null,
          project_name: null,
          entity_type: null,
          entity_id: null,
          entity_title: null,
          action: "test",
          summary: "A test message sent from Settings.",
          timestamp: new Date().toISOString(),
        }),
        signal: controller.signal,
        redirect: "manual",
      });
      if (res.ok) return json({ delivered: true });
      return json({ delivered: false, error: `The address answered, but didn't accept the message (it replied ${res.status}). Check the address in your other tool.` });
    } catch {
      return json({ delivered: false, error: "We couldn't reach that address within a few seconds. Check the address and try again." });
    } finally {
      clearTimeout(timeout);
    }
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/webhook-settings" };
