import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { deleteAccount } from "../../lib/accountRemoval.ts";
import adminAccountsHandler from "../admin-accounts.mts";

// R5 guardrails (R5-PACKAGE §6):
//  1. The dual-shape fence: in R5 the workspace tables are written ONLY
//     by the migration and the backfill script, and read ONLY by the
//     backfill and the widening-report script. No application code —
//     functions, lib, or client — may reference `workspaces` or
//     `workspace_members` yet; R6 is where reading them becomes legal.
//     This test greps the tree so the fence is a test, not a hope.
//     (The fence is on the two table names, per the package. A column
//     name fence would false-positive: admin_project_views.owner_user_id
//     predates R5 and is a different column entirely.)
//     Two allowlisted exceptions, named rather than silently ignored:
//     · netlify/lib/rows.ts carries a prose comment from the R1 typed-
//       layer work noting that these tables "do not exist until the R5
//       migration" — a comment, not a query.
//     · netlify/lib/accountRemoval.ts MUST reference the tables, to
//       delete from them: the repo's schema guard (admin-accounts
//       suite) requires every no-action FK to users to be handled by
//       the removal code, and workspaces.created_by is one. Its
//       references are confined to that duty — the HANDLED list entry,
//       comments, and the single DELETE statement. It never SELECTs
//       from the workspace tables; account removal is a write-down
//       path, not an access reader. If a future change needs more than
//       that from this file, the fence should fail until the package
//       for that change says otherwise.
//  2. Plan test T-W5-4: a workspace admin gains NOTHING on admin-*
//     surfaces. Platform admin stays the ADMIN_EMAIL gate
//     (adminGate.getStrictAdmin, fail-closed), entirely independent of
//     workspace roles.

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__" || entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (/\.(ts|tsx|mts)$/.test(entry.name)) yield path;
  }
}

describe("R5 guardrail: the workspace dual-shape fence", () => {
  it("no application file references workspaces / workspace_members (rows.ts comment allowlisted)", () => {
    const scanRoots = [
      join(repoRoot, "netlify", "functions"),
      join(repoRoot, "netlify", "lib"),
      join(repoRoot, "src"),
    ];
    const hits: { file: string; line: number; text: string }[] = [];
    for (const root of scanRoots) {
      if (!statSync(root, { throwIfNoEntry: false })) continue;
      for (const file of walk(root)) {
        const lines = readFileSync(file, "utf-8").split("\n");
        lines.forEach((text, i) => {
          if (/\bworkspaces\b|\bworkspace_members\b/.test(text)) {
            hits.push({ file: relative(repoRoot, file), line: i + 1, text: text.trim() });
          }
        });
      }
    }
    const unexpected = hits.filter(
      (h) => h.file !== "netlify/lib/rows.ts" && h.file !== "netlify/lib/accountRemoval.ts"
    );
    expect(unexpected, `workspace table references outside the fence:\n${JSON.stringify(unexpected, null, 2)}`).toEqual([]);
    // The allowlisted rows.ts mention must stay what it is: the R1
    // comment saying the tables land with R5 — nothing query-shaped.
    for (const h of hits.filter((x) => x.file === "netlify/lib/rows.ts")) {
      expect(h.text.startsWith("//")).toBe(true);
    }
    // The allowlisted accountRemoval.ts references must stay confined
    // to the removal duty: comments, the HANDLED_NO_ACTION_LINKS entry,
    // and the DELETE statement itself. No reads.
    for (const h of hits.filter((x) => x.file === "netlify/lib/accountRemoval.ts")) {
      const allowed =
        h.text.startsWith("//") ||
        h.text.includes('"workspaces.created_by"') ||
        h.text.includes("DELETE FROM workspaces");
      expect(allowed, `accountRemoval.ts:${h.line} references the workspace tables outside the removal duty: ${h.text}`).toBe(true);
    }
    const removalSource = readFileSync(join(repoRoot, "netlify", "lib", "accountRemoval.ts"), "utf-8");
    expect(/SELECT[\s\S]{0,200}?FROM\s+workspaces/i.test(removalSource)).toBe(false);
    expect(/FROM\s+workspace_members/i.test(removalSource)).toBe(false);
  });
});

describe("T-W5-4: workspace admin gains nothing on admin surfaces", () => {
  const ADMIN = "platform-admin@example.com";
  const URL = "https://app.tasketra.com/api/admin-accounts";

  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
    delete process.env.ADMIN_EMAIL;
  });
  afterEach(() => {
    delete process.env.ADMIN_EMAIL;
  });

  async function makeWorkspaceAdmin(email: string) {
    const user = await createTestUser(email);
    const database = db();
    const [ws] = await database.sql<{ id: string }>`
      INSERT INTO workspaces (created_by) VALUES (${user.id}) RETURNING id
    `;
    await database.sql`
      INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
      VALUES (${ws.id}, ${user.id}, 'admin', 'active', now())
    `;
    return user;
  }

  it("a workspace admin (not the ADMIN_EMAIL) is rejected from admin-accounts; the ADMIN_EMAIL holder is not", async () => {
    process.env.ADMIN_EMAIL = ADMIN;
    const wsAdmin = await makeWorkspaceAdmin("ws-admin@example.com");
    const platformAdmin = await createTestUser(ADMIN);

    const denied = await adminAccountsHandler(asUser(wsAdmin, { method: "GET", url: URL }));
    expect(denied.status).toBe(403);

    const allowed = await adminAccountsHandler(asUser(platformAdmin, { method: "GET", url: URL }));
    expect(allowed.status).toBe(200);
  });

  it("with ADMIN_EMAIL unset the gate fails closed — workspace admin still rejected", async () => {
    const wsAdmin = await makeWorkspaceAdmin("ws-admin2@example.com");
    const denied = await adminAccountsHandler(asUser(wsAdmin, { method: "GET", url: URL }));
    expect(denied.status).toBe(403);
  });

  it("account deletion handles the workspace link: a backfilled account deletes cleanly", async () => {
    // The schema guard in admin-accounts.integration.test.ts requires
    // every no-action FK to users to be handled by the removal code;
    // workspaces.created_by is R5's addition. This proves the handling
    // end to end, on the exact shape the backfill produces: a workspace,
    // an admin membership, and a project stamped into the workspace.
    const database = db();
    const target = await makeWorkspaceAdmin("ws-target@example.com");
    const project = await createTestProject(target.id, "Target's project");
    const [ws] = await database.sql<{ id: string }>`
      SELECT id FROM workspaces WHERE created_by = ${target.id}
    `;
    await database.sql`UPDATE projects SET workspace_id = ${ws.id} WHERE id = ${project.id}`;

    const admin = await createTestUser("platform-admin2@example.com");
    const result = await deleteAccount(
      database,
      target.id,
      { id: admin.id, email: admin.email },
      async () => {}
    );
    expect(result.ok).toBe(true);
    const remaining = await database.sql`
      SELECT (SELECT count(*)::int FROM users WHERE id = ${target.id}) AS users,
             (SELECT count(*)::int FROM workspaces WHERE created_by = ${target.id}) AS workspaces,
             (SELECT count(*)::int FROM workspace_members WHERE user_id = ${target.id}) AS memberships,
             (SELECT count(*)::int FROM projects WHERE id = ${project.id}) AS projects
    `;
    expect(remaining[0]).toEqual({ users: 0, workspaces: 0, memberships: 0, projects: 0 });
  });
});
