// R4 timezone lifecycle (Step 1 plan §3.3 T1/T2/T6), exercised against
// the real handlers and a real (disposable) Postgres:
//  - signup stores a valid browser zone and never asks;
//  - an invalid zone at signup is ignored (column stays NULL), never
//    stored, and never blocks registration;
//  - login fills a still-NULL zone and reports the fill;
//  - login NEVER overwrites a value the member set by hand;
//  - an account write with an invalid zone is rejected and the previous
//    value kept; a valid one is stored.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import registerHandler from "../auth-register.mts";
import loginHandler from "../auth-login.mts";
import accountHandler from "../account.mts";
import { db } from "../../lib/db.ts";
import { asUser, createTestUser, jsonBody } from "./fixtures.ts";

let ipCounter = 0;
function nextIp() {
  ipCounter += 1;
  return `203.0.113.${ipCounter}`;
}

function registerRequest(email: string, password: string, timezone?: string) {
  return new Request("https://tasketra.com/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nf-client-connection-ip": nextIp() },
    body: JSON.stringify({ email, password, ...(timezone !== undefined ? { timezone } : {}) }),
  });
}

function loginRequest(email: string, password: string, timezone?: string) {
  return new Request("https://tasketra.com/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nf-client-connection-ip": nextIp() },
    body: JSON.stringify({ email, password, ...(timezone !== undefined ? { timezone } : {}) }),
  });
}

async function storedTimezone(email: string): Promise<string | null> {
  const database = db();
  const [row] = await database.sql`SELECT timezone FROM users WHERE email = ${email}`;
  return row?.timezone ?? null;
}

describe("timezone lifecycle", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  it("signup stores a valid browser zone", async () => {
    const res = await registerHandler(registerRequest("zoned@example.com", "correcthorse123", "America/New_York"));
    expect(res.status).toBe(201);
    expect(await storedTimezone("zoned@example.com")).toBe("America/New_York");
  });

  it("signup with an invalid zone still registers, and stores nothing", async () => {
    const res = await registerHandler(registerRequest("badzone@example.com", "correcthorse123", "Mars/Olympus_Mons"));
    expect(res.status).toBe(201);
    expect(await storedTimezone("badzone@example.com")).toBeNull();
  });

  it("signup with no zone registers with NULL", async () => {
    const res = await registerHandler(registerRequest("nozone@example.com", "correcthorse123"));
    expect(res.status).toBe(201);
    expect(await storedTimezone("nozone@example.com")).toBeNull();
  });

  it("login fills a NULL zone and reports the fill", async () => {
    await registerHandler(registerRequest("fillme@example.com", "correcthorse123"));
    expect(await storedTimezone("fillme@example.com")).toBeNull();
    const res = await loginHandler(loginRequest("fillme@example.com", "correcthorse123", "Europe/London"));
    expect(res.status).toBe(200);
    const body = await jsonBody(res);
    expect(body.timezoneFilled).toBe(true);
    expect(await storedTimezone("fillme@example.com")).toBe("Europe/London");
  });

  it("login never overwrites a zone the member set by hand", async () => {
    await registerHandler(registerRequest("manual@example.com", "correcthorse123", "America/Chicago"));
    const res = await loginHandler(loginRequest("manual@example.com", "correcthorse123", "Europe/London"));
    expect(res.status).toBe(200);
    const body = await jsonBody(res);
    expect(body.timezoneFilled).toBe(false);
    expect(await storedTimezone("manual@example.com")).toBe("America/Chicago");
  });

  it("login with an invalid zone fills nothing and does not report a fill", async () => {
    await registerHandler(registerRequest("stillnull@example.com", "correcthorse123"));
    const res = await loginHandler(loginRequest("stillnull@example.com", "correcthorse123", "Not/AZone"));
    expect(res.status).toBe(200);
    const body = await jsonBody(res);
    expect(body.timezoneFilled).toBe(false);
    expect(await storedTimezone("stillnull@example.com")).toBeNull();
  });

  it("account write rejects an invalid zone and keeps the previous value", async () => {
    const user = await createTestUser("keeper@example.com");
    const database = db();
    await database.sql`UPDATE users SET timezone = 'America/New_York' WHERE id = ${user.id}`;
    const res = await accountHandler(asUser(user, {
      method: "PATCH",
      url: "https://tasketra.com/api/account",
      body: { timezone: "Not/AZone" },
    }));
    expect(res.status).toBe(400);
    const [row] = await database.sql`SELECT timezone FROM users WHERE id = ${user.id}`;
    expect(row.timezone).toBe("America/New_York");
  });

  it("account write stores a valid zone", async () => {
    const user = await createTestUser("setter@example.com");
    const res = await accountHandler(asUser(user, {
      method: "PATCH",
      url: "https://tasketra.com/api/account",
      body: { timezone: "Pacific/Auckland" },
    }));
    expect(res.status).toBe(200);
    const body = await jsonBody(res);
    expect(body.user.timezone).toBe("Pacific/Auckland");
  });
});
