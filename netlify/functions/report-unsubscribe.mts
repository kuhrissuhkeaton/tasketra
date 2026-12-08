import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { withSentry } from "../lib/sentry.ts";
import { getClientIp, checkRateLimit } from "../lib/rate-limit.ts";

// Redesign (Reports; draft, migration 20261210120000): the unsubscribe link
// in every emailed report. No sign-in: the random token in the link is the
// only key, and it can only ever stop that one report to that one address.
//
//   GET  ?token=   a small page that says which report it is, with a
//                  "Stop these emails" button. Opening the link alone
//                  changes nothing, so mail scanners that open links cannot
//                  unsubscribe anyone by accident.
//   POST ?token=   stops it (the button, or a mail app's one-click unsubscribe).

const page = (title: string, body: string) => new Response(
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#f7f8f2;color:#1d2414;margin:0;padding:48px 20px}main{max-width:520px;margin:0 auto;background:#fff;border:1px solid #e3e6d8;border-radius:16px;padding:28px}h1{font-size:24px;margin:0 0 12px}p{font-size:17px;line-height:1.5}button{font:inherit;font-weight:700;font-size:17px;min-height:48px;padding:0 22px;border-radius:999px;border:0;background:#1d2414;color:#fff;cursor:pointer}button:focus-visible{outline:3px solid #6b8e23;outline-offset:3px}</style>
</head><body><main>${body}</main></body></html>`,
  { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } },
);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export default withSentry(async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const database = db();
  if (!(await checkRateLimit(database, `report-unsub:${getClientIp(req)}`, 30, 60))) {
    return page("Try again later", "<h1>Please try again in a little while</h1><p>There have been a lot of requests from here. Wait a few minutes, then open the link again.</p>");
  }
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const [row] = /^[0-9a-f]{48}$/.test(token) ? await database.sql<{ id: string; email: string; unsubscribed_at: string | null; project_name: string }>`
    SELECT r.id, r.email, r.unsubscribed_at, p.name AS project_name
    FROM report_recipients r JOIN report_schedules s ON s.id = r.schedule_id JOIN projects p ON p.id = s.project_id
    WHERE r.unsubscribe_token = ${token}
  ` : [];
  if (!row) return page("Link not found", "<h1>This link does not work</h1><p>It may have been copied only in part. Open it again from the email, or reply to the email and ask the sender to take you off the list.</p>");

  if (req.method === "POST") {
    await database.sql`UPDATE report_recipients SET unsubscribed_at = COALESCE(unsubscribed_at, now()) WHERE id = ${row.id}`;
    return page("Unsubscribed", `<h1>You are unsubscribed</h1><p>${esc(row.email)} will not get the ${esc(row.project_name)} report any more.</p><p>You can close this page.</p>`);
  }
  if (row.unsubscribed_at) return page("Already unsubscribed", `<h1>You are already unsubscribed</h1><p>${esc(row.email)} does not get the ${esc(row.project_name)} report any more.</p>`);
  return page("Stop these emails?", `<h1>Stop these emails?</h1><p>${esc(row.email)} gets the <strong>${esc(row.project_name)}</strong> project report from Tasketra.</p>
<form method="post" action="?token=${esc(token)}"><button type="submit">Stop these emails</button></form>`);
});

export const config: Config = { path: "/api/report-unsubscribe" };
