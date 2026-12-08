import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { deleteAccount } from "../../lib/accountRemoval.ts";
import adminAccountsHandler from "../admin-accounts.mts";

// R5 guardrails, evolved for R6 (R6-PACKAGE §1.4/§3):
//  1. The fence, replaced — not deleted. In R5 nothing outside the
//     migration/backfill/report could reference the workspace tables.
//     R6 is the release that reads them, so the fence becomes an
//     ALLOWLIST of the named R6 modules: any other application file
//     referencing `workspaces` or `workspace_members` fails here until
//     a package names it. The point stands as it did in R5 — workspace
//     reads happen in the V2 layer, not wherever a query felt like it.
//  2. The idiom guardrail (R6-PACKAGE §6): the hand-copied
//     owner-OR-member EXISTS shape may survive ONLY inside
//     ownership.ts, where the legacy branch and the shared V2 fragment
//     live. Every idiom-2 site embeds the fragment instead.
//  3. Plan test T-W5-4: a workspace admin gains NOTHING on admin-*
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

describe("R6 guardrail: the workspace allowlist fence", () => {
  // The named R6 modules permitted to reference the workspace tables,
  // each with its reason (R6-PACKAGE §3, step R6-1). A new reference
  // anywhere else fails this test until a package names the module.
  const ALLOWLIST: Record<string, string> = {
    "netlify/lib/rows.ts": "the typed layer: workspace row types + prose (R1/R6)",
    "netlify/lib/ownership.ts": "the V2 access layer: helpers + the shared aggregation fragment",
    "netlify/lib/roles.ts": "five roles (Dec 2026): reads a member's role to answer what they can do in a project; part of the access layer",
    "netlify/lib/workspaces.ts": "the workspace domain: invites, membership lifecycle, People payloads",
    "netlify/lib/ownerMapping.ts": "the §1.5 owner mapping: classifier, confirm/undo, the R1 automation",
    "netlify/lib/accountRemoval.ts": "account removal: the workspaces.created_by duty + SR-5.2's three cases",
    "netlify/lib/emailVerification.ts": "verification links invited workspace rows to the new account (never accepts)",
    "netlify/functions/workspace.mts": "the workspace endpoints (People, invites, lifecycle, mapping)",
    "netlify/functions/workspace-invite-public.mts": "the public invite landing endpoints (token-resolved)",
    "netlify/functions/auth-register.mts": "signup provisioning: workspace + creator membership in the signup statement",
    "netlify/functions/projects.mts": "project creation stamps the creator's workspace_id (the provisioning invariant)",
    "netlify/functions/tasks.mts": "the task owner picker: imports the layer's picker-owner validation + display-name helper; names no workspace table in its own SQL",
    "netlify/functions/programs.mts": "Programs (redesign, R28): imports the layer's listMyWorkspaces + role helper for its scope; names no workspace table in its own SQL",
    "src/components/DeleteAccountCard.tsx": "SR-5.2 copy: the package-mandated deletion text mentions workspaces in prose; the component reads no workspace table",
  };

  function scan(): { file: string; line: number; text: string }[] {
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
    return hits;
  }

  it("workspace table references live only in the named R6 modules", () => {
    const unexpected = scan().filter((h) => !(h.file in ALLOWLIST));
    expect(unexpected, `workspace table references outside the R6 allowlist:\n${JSON.stringify(unexpected, null, 2)}`).toEqual([]);
  });

  it("the hand-copied owner-OR-member EXISTS shape survives only inside ownership.ts", () => {
    const shapeOffenders = new Set<string>();
    for (const root of [join(repoRoot, "netlify", "functions"), join(repoRoot, "netlify", "lib")]) {
      for (const file of walk(root)) {
        const text = readFileSync(file, "utf-8");
        if (/FROM project_members \w+ WHERE \w+\.project_id = p\.id/.test(text)) {
          shapeOffenders.add(relative(repoRoot, file));
        }
      }
    }
    expect([...shapeOffenders].filter((f) => f !== "netlify/lib/ownership.ts")).toEqual([]);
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
