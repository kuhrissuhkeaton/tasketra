// Redesign (Settings -> Notifications; draft, migration 20261211120000): the
// emails a person can turn off. Everything starts ON. Security, password,
// verification, billing and ownership emails are deliberately not here:
// they always go out.
import crypto from "node:crypto";
import type { DatabaseConnection } from "@netlify/database";
import { getSiteUrl } from "./env.ts";

export const EMAIL_PREFS = ["decisionResponses", "inviteAccepted", "founderNews"] as const;
export type EmailPref = (typeof EMAIL_PREFS)[number];
export type EmailPrefs = Record<EmailPref, boolean>;

type Row = { email_decision_responses: boolean; email_invite_accepted: boolean; email_founder_news: boolean };
const fromRow = (r: Row): EmailPrefs => ({
  decisionResponses: r.email_decision_responses,
  inviteAccepted: r.email_invite_accepted,
  founderNews: r.email_founder_news,
});

export async function getEmailPrefs(database: DatabaseConnection, userId: string): Promise<EmailPrefs | null> {
  const [row] = await database.sql<Row>`
    SELECT email_decision_responses, email_invite_accepted, email_founder_news FROM users WHERE id = ${userId}
  `;
  return row ? fromRow(row) : null;
}

/** Only true/false values for known choices are taken; anything else is ignored. */
export function cleanPrefsPatch(body: unknown): Partial<EmailPrefs> | null {
  if (!body || typeof body !== "object") return null;
  const out: Partial<EmailPrefs> = {};
  for (const key of EMAIL_PREFS) {
    const v = (body as Record<string, unknown>)[key];
    if (v === undefined) continue;
    if (typeof v !== "boolean") return null;
    out[key] = v;
  }
  return Object.keys(out).length ? out : null;
}

export async function setEmailPrefs(database: DatabaseConnection, userId: string, patch: Partial<EmailPrefs>): Promise<EmailPrefs | null> {
  const [row] = await database.sql<Row>`
    UPDATE users SET
      email_decision_responses = COALESCE(${patch.decisionResponses ?? null}::boolean, email_decision_responses),
      email_invite_accepted    = COALESCE(${patch.inviteAccepted ?? null}::boolean, email_invite_accepted),
      email_founder_news       = COALESCE(${patch.founderNews ?? null}::boolean, email_founder_news)
    WHERE id = ${userId}
    RETURNING email_decision_responses, email_invite_accepted, email_founder_news
  `;
  return row ? fromRow(row) : null;
}

export const isNewsToken = (t: string) => /^[0-9a-f]{48}$/.test(t);

/** This person's one-click "stop check-ins and news" token, made the first time it is needed. */
export async function ensureNewsToken(database: DatabaseConnection, userId: string): Promise<string | null> {
  const fresh = crypto.randomBytes(24).toString("hex");
  const [row] = await database.sql<{ email_news_token: string }>`
    UPDATE users SET email_news_token = COALESCE(email_news_token, ${fresh}) WHERE id = ${userId}
    RETURNING email_news_token
  `;
  return row?.email_news_token ?? null;
}

export function newsStopUrl(token: string): string {
  return `${getSiteUrl()}/api/news-unsubscribe?token=${encodeURIComponent(token)}`;
}

/** The last lines of every check-in and news email (the plain-text part).
 *  v256: the address sits on its own line at the very end, so the sentence
 *  reads cleanly; the HTML part shows a short "Unsubscribe" link instead. */
export function newsFooterLine(token: string | null): string {
  return token
    ? `To stop check-ins and news from Tasketra, turn them off in Tasketra under Settings, Notifications, or open this link:\n${newsStopUrl(token)}`
    : "You can turn these off any time in Tasketra, under Settings, Notifications.";
}

/** v256: lets Gmail, Apple Mail and others show their own Unsubscribe
 *  button. One click posts to the stop link, which news-unsubscribe accepts. */
export function newsUnsubscribeHeaders(token: string | null): Record<string, string> | undefined {
  if (!token) return undefined;
  return { "List-Unsubscribe": `<${newsStopUrl(token)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}
