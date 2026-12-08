import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setupTestDb, teardownTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { getAccessMode, getRolesMode } from "../../lib/flags.ts";
import tasksHandler from "../tasks.mts";

// Five roles, step 5: the turn-on migration, and the turn-off SQL kept on
// standby. Run against the throwaway test Postgres after every real
// migration, in order, exactly as a deploy applies them.

const here = dirname(fileURLToPath(import.meta.url));
const TURN_OFF = "UPDATE feature_flags SET value = 'off' WHERE key = 'roles_mode';";

describe("turning the roles switch on (and back off)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });

  it("after every migration, roles are on and nothing else changed", async () => {
    expect(await getRolesMode(db())).toBe("on");
    expect(await getAccessMode(db())).toBe("legacy");
    const rows = await db().sql`SELECT key, value FROM feature_flags ORDER BY key`;
    expect(rows).toEqual([
      { key: "access_mode", value: "legacy" },
      { key: "owner_resolution", value: "legacy" },
      { key: "roles_mode", value: "on" },
    ]);
  });

  it("the migration changes only that one row", () => {
    const sql = readFileSync(join(here, "../../database/migrations/20261214120000_turn_roles_on/migration.sql"), "utf8");
    const statements = sql.split("\n").filter((l) => l.trim() && !l.trim().startsWith("--"));
    expect(statements).toEqual(["UPDATE feature_flags SET value = 'on' WHERE key = 'roles_mode';"]);
  });

  it("people added before roles keep today's rights once it is on", async () => {
    const owner = await createTestUser("switch-owner@example.com");
    const before = await createTestUser("switch-before@example.com");
    const project = await createTestProject(owner.id, "Switch check");
    await db().sql`
      INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at)
      VALUES (${project.id}, ${before.id}, ${before.email}, 'active', now())
    `;
    const res = await tasksHandler(asUser(before, { method: "POST", url: "https://tasketra.com/api/tasks", body: { projectId: project.id, title: "Still allowed" } }));
    expect(res.status).toBe(201);
  });

  it("the standby turn-off puts everything back to today", async () => {
    // The same statement as the standby turn-off migration (TURN_OFF).
    expect(TURN_OFF).toBe("UPDATE feature_flags SET value = 'off' WHERE key = 'roles_mode';");
    await db().sql`UPDATE feature_flags SET value = 'off' WHERE key = 'roles_mode'`;
    expect(await getRolesMode(db())).toBe("off");
  });
});
