// Email verification: a person must prove they can read mail at the address
// before they can use the app. Also where founding-member spots are awarded
// (at verification, not at sign-up, so a typo'd or made-up address can never
// hold a spot) and where invitations sent to the address are attached.

import crypto from "node:crypto";
import { getSiteUrl } from "./env.ts";
import { sendEmail } from "./notify.ts";
import { brandedEmailHtml } from "./emailTemplate.ts";
import { foundingCap } from "./accountRules.ts";
import { json } from "./http.ts";

const TOKEN_HOURS = 24;

export function hashVerificationToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/** Creates a fresh link token for this address and retires any earlier unused ones. */
export async function createVerificationToken(database: any, userId: string, email: string): Promise<string> {
  const raw = crypto.randomBytes(32).toString("base64url");
  await database.sql`UPDATE email_verification_tokens SET used_at = now() WHERE user_id = ${userId} AND used_at IS NULL`;
  await database.sql`
    INSERT INTO email_verification_tokens (user_id, email, token_hash, expires_at)
    VALUES (${userId}, ${email}, ${hashVerificationToken(raw)}, now() + (${TOKEN_HOURS} || ' hours')::interval)
  `;
  return raw;
}

export async function sendVerificationEmail(email: string, rawToken: string): Promise<boolean> {
  const link = `${getSiteUrl()}/verify-email?token=${encodeURIComponent(rawToken)}`;
  // v224: the text part is the v221-audited wording, unchanged; the HTML
  // part is the branded shell with the link as its one button.
  const html = brandedEmailHtml({
    headline: "Confirm your email",
    intro: ["Confirm your email address to finish setting up your Tasketra account:"],
    cta: { label: "Confirm my email", url: link },
    outro: [
      `This link works for ${TOKEN_HOURS} hours. If you didn't sign up for Tasketra, you can ignore this email and nothing will happen.`,
    ],
  });
  const result = await sendEmail(
    email,
    "Confirm your email for Tasketra",
    `Hi,\n\nConfirm your email address to finish setting up your Tasketra account:\n\n${link}\n\n` +
      `This link works for ${TOKEN_HOURS} hours. If you didn't sign up for Tasketra, you can ignore this email and nothing will happen.\n\n-- The Tasketra team`,
    undefined,
    html
  );
  return !!(result as any)?.sent;
}

/** Creates a token and emails it. Returns whether the email went out. */
export async function issueVerificationEmail(database: any, userId: string, email: string): Promise<boolean> {
  const raw = await createVerificationToken(database, userId, email);
  return sendVerificationEmail(email, raw);
}

export async function isEmailVerified(database: any, userId: string): Promise<boolean> {
  const [row] = await database.sql`SELECT email_verified_at FROM users WHERE id = ${userId}`;
  return !!row?.email_verified_at;
}

/** For endpoints that must not run for an unconfirmed account. Returns a 403
 *  response to send back, or null when the account is verified. */
export async function requireVerifiedEmail(database: any, userId: string): Promise<Response | null> {
  if (await isEmailVerified(database, userId)) return null;
  return json(
    { error: "Confirm your email address first. We sent you a link when you signed up.", verificationRequired: true },
    { status: 403 }
  );
}

/** Marks the account verified (once), awards a founding spot if one is free,
 *  and attaches any project invitations that were sent to this address.
 *  Returns whether this call did the verifying and whether the account holds a
 *  founding spot afterwards. */
export async function markEmailVerified(
  database: any,
  userId: string
): Promise<{ newlyVerified: boolean; founding: boolean }> {
  // A new founder is stamped with the next number and today's date in the same
  // statement that grants the spot. Two people verifying at the same instant can
  // collide on the unique number, so retry a few times.
  let updated: any;
  for (let attempt = 0; ; attempt++) {
    try {
      [updated] = await database.sql`
        UPDATE users SET
          email_verified_at = now(),
          founding_member = founding_member OR ((SELECT count(*) FROM users WHERE founding_member = true) < ${foundingCap()}),
          founding_number = CASE
            WHEN founding_number IS NOT NULL THEN founding_number
            WHEN founding_member OR ((SELECT count(*) FROM users WHERE founding_member = true) < ${foundingCap()})
              THEN (SELECT COALESCE(MAX(founding_number), 0) + 1 FROM users)
            ELSE NULL END,
          founding_at = CASE
            WHEN founding_at IS NOT NULL THEN founding_at
            WHEN founding_member OR ((SELECT count(*) FROM users WHERE founding_member = true) < ${foundingCap()})
              THEN now()
            ELSE NULL END
        WHERE id = ${userId} AND email_verified_at IS NULL
        RETURNING email, founding_member
      `;
      break;
    } catch (err: any) {
      const clash = err?.code === "23505" || String(err?.message ?? "").includes("idx_users_founding_number");
      if (!clash || attempt >= 2) throw err;
    }
  }
  if (!updated) {
    const [existing] = await database.sql`SELECT founding_member FROM users WHERE id = ${userId}`;
    return { newlyVerified: false, founding: !!existing?.founding_member };
  }
  await database.sql`
    UPDATE project_members SET user_id = ${userId}, status = 'active', joined_at = now()
    WHERE invited_email = ${updated.email} AND status = 'invited'
  `;
  // R6 (§2.6): workspace invitations addressed to this email are LINKED
  // to the account the same way — user_id filled in so the invite is
  // addressable in-app — but never ACCEPTED. The accept step is the
  // invitee's own act (SR-1.1), taken on the landing page or in
  // Account; this hook only proves the mailbox and the account match.
  // The NOT EXISTS guard keeps the (workspace, user) uniqueness intact
  // if the account somehow already holds a row in that workspace.
  await database.sql`
    UPDATE workspace_members wm SET user_id = ${userId}
    WHERE wm.invited_email = ${updated.email} AND wm.status = 'invited'
      AND wm.user_id IS NULL AND wm.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM workspace_members other
        WHERE other.workspace_id = wm.workspace_id AND other.user_id = ${userId} AND other.deleted_at IS NULL
      )
  `;
  return { newlyVerified: true, founding: !!updated.founding_member };
}

/** Looks up an unused, unexpired link token. */
export async function findValidToken(database: any, raw: string) {
  const [row] = await database.sql`
    SELECT t.id, t.user_id, t.email AS token_email, u.email AS current_email
    FROM email_verification_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ${hashVerificationToken(raw)} AND t.used_at IS NULL AND t.expires_at > now()
  `;
  return row ?? null;
}
