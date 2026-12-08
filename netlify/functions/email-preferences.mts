import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { withSentry } from "../lib/sentry.ts";
import { cleanPrefsPatch, getEmailPrefs, setEmailPrefs } from "../lib/emailPrefs.ts";

// Redesign (Settings -> Notifications; draft, migration 20261211120000).
//
//   GET    the signed-in person's email choices, and whether they are a
//          founding member (only they get check-ins and news from Tasketra).
//   PATCH  { decisionResponses?, inviteAccepted?, founderNews? }  true or false
//
// Works on a paused account too: choosing fewer emails is never blocked.

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Please sign in again." }, { status: 401 });
  const database = db();

  if (req.method === "GET") {
    const prefs = await getEmailPrefs(database, userId);
    if (!prefs) return json({ error: "Please sign in again." }, { status: 401 });
    const [u] = await database.sql<{ founding_member: boolean }>`SELECT founding_member FROM users WHERE id = ${userId}`;
    return json({ prefs, foundingMember: Boolean(u?.founding_member) });
  }

  if (req.method === "PATCH") {
    const patch = cleanPrefsPatch(await req.json().catch(() => null));
    if (!patch) return json({ error: "Nothing to change. Choose a setting and try again." }, { status: 400 });
    const prefs = await setEmailPrefs(database, userId, patch);
    if (!prefs) return json({ error: "Please sign in again." }, { status: 401 });
    return json({ prefs });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/email-preferences" };
