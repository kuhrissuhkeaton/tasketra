import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { verifyPassword, createSessionCookie } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { checkRateLimit, getClientIp } from "../lib/rate-limit.ts";
import { withSentry } from "../lib/sentry.ts";
import { isValidTimeZone } from "../lib/format.ts";

const TOO_MANY = { error: "Too many attempts. Please wait a few minutes and try again." };

export default withSentry(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, { status: 405 });

  const body = await req.json().catch(() => null) as any;
  const email = (body?.email || "").trim().toLowerCase();
  const password = body?.password || "";
  if (!email || !password) return json({ error: "Email and password required." }, { status: 400 });

  const database = db();

  // Two buckets: by IP (stops one attacker hammering many accounts) and by
  // email (stops distributed attempts targeting a single account).
  const ipOk = await checkRateLimit(database, `login:ip:${getClientIp(req)}`, 20, 15);
  const emailOk = await checkRateLimit(database, `login:email:${email}`, 8, 15);
  if (!ipOk || !emailOk) return json(TOO_MANY, { status: 429 });

  const [user] = await database.sql`SELECT id, email, password_hash, session_version FROM users WHERE email = ${email}`;
  if (!user) return json({ error: "Incorrect email or password." }, { status: 401 });

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) return json({ error: "Incorrect email or password." }, { status: 401 });

  // R4 (plan §3.3 T2): a member whose stored timezone is still NULL gets
  // it filled from this login's browser zone — silently, and ONLY into a
  // NULL. A value the member set by hand is never overwritten by
  // detection, ever. The response says whether a fill happened so the
  // Account page can show its one provenance line until the member saves.
  let timezoneFilled = false;
  if (isValidTimeZone(body?.timezone)) {
    const filled = await database.sql`
      UPDATE users SET timezone = ${body.timezone}
      WHERE id = ${user.id} AND timezone IS NULL
      RETURNING id
    `;
    timezoneFilled = filled.length > 0;
  }

  const cookie = createSessionCookie(user.id, user.session_version);
  return json({ user: { id: user.id, email: user.email }, timezoneFilled }, { status: 200, headers: { "set-cookie": cookie } });
});

export const config: Config = { path: "/api/auth/login" };
