import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { withSentry } from "../lib/sentry.ts";
import { getClientIp, checkRateLimit } from "../lib/rate-limit.ts";
import { isNewsToken } from "../lib/emailPrefs.ts";

// Redesign (Settings -> Notifications; draft, migration 20261211120000): the
// one-click link at the bottom of the check-in and news emails from Tasketra. No
// sign-in: the random token in the link is the only key, and it can only
// ever turn off check-ins and news for that one person.
//
//   GET  ?token=   a small page with a "Stop these emails" button. Opening
//                  the link alone changes nothing, so mail scanners that open
//                  links cannot unsubscribe anyone by accident.
//   POST ?token=   turns them off (the button, or a mail app's one-click unsubscribe).

const page = (title: string, body: string) => new Response(
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#f7f8f2;color:#1d2414;margin:0;padding:48px 20px}main{max-width:520px;margin:0 auto;background:#fff;border:1px solid #e3e6d8;border-radius:16px;padding:28px}h1{font-size:24px;margin:0 0 12px}p{font-size:17px;line-height:1.5}button{font:inherit;font-weight:700;font-size:17px;min-height:48px;padding:0 22px;border-radius:999px;border:0;background:#1d2414;color:#fff;cursor:pointer}button:focus-visible{outline:3px solid #6b8e23;outline-offset:3px}</style>
</head><body><main>${body}</main></body></html>`,
  { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } },
);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const LATER = "<p>You will still get emails about your account, like password resets and billing. You can turn check-ins and news back on any time in Tasketra, under Settings, Notifications.</p>";

export default withSentry(async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const database = db();
  if (!(await checkRateLimit(database, `news-unsub:${getClientIp(req)}`, 30, 60))) {
    return page("Try again later", "<h1>Please try again in a little while</h1><p>There have been a lot of requests from here. Wait a few minutes, then open the link again.</p>");
  }
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const [row] = isNewsToken(token) ? await database.sql<{ id: string; email: string; email_founder_news: boolean }>`
    SELECT id, email, email_founder_news FROM users WHERE email_news_token = ${token}
  ` : [];
  if (!row) return page("Link not found", "<h1>This link does not work</h1><p>It may have been copied only in part. Open it again from the email, or reply to the email and ask to be taken off the list.</p>");

  if (req.method === "POST") {
    await database.sql`UPDATE users SET email_founder_news = false WHERE id = ${row.id}`;
    return page("Unsubscribed", `<h1>You are unsubscribed</h1><p>${esc(row.email)} will not get check-ins and news from Tasketra any more.</p>${LATER}`);
  }
  if (!row.email_founder_news) return page("Already unsubscribed", `<h1>You are already unsubscribed</h1><p>${esc(row.email)} does not get check-ins and news from Tasketra.</p>${LATER}`);
  return page("Stop these emails?", `<h1>Stop these emails?</h1><p>${esc(row.email)} gets check-ins and news from Tasketra.</p>
<form method="post" action="?token=${esc(token)}"><button type="submit">Stop these emails</button></form>`);
});

export const config: Config = { path: "/api/news-unsubscribe" };
