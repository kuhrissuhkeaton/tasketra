import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import pg from "pg";
import { EXAMPLE_MANIFEST } from "../exampleData.ts";

// R5 (Step 1 Foundation Plan §1.6; R5-PACKAGE §4/§6): the M2 backfill and
// M3 widening-report scripts, proven against a disposable Postgres built
// from the real migrations (the restore-backup.test.ts pattern: PGlite
// behind a wire-protocol socket, scripts run as real child processes).
//
// Fixture world (synthetic ids/emails only — no real data):
//   A owns P1 "Alpha Project" + P2 "Beta Project"
//   B is an active project_member of P1 only        → the widening case
//   C is an active project_member of P1 and P2, and owns P3 "Gamma
//     Project"                                       → multi-workspace
//   D owns P4 "Seeded Example" (manifest rows inside the seed window)
//     and P5 "Plain Project" (a manifest-titled task OUTSIDE the
//     window — must NOT be marked is_example)
//   E is an invited (not active) project_member of P2, user-keyed
//   guest@example.com is an invited project_member of P1, email-keyed
//     (no account)

const execFileAsync = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const MIGRATIONS_DIR = join(repoRoot, "netlify", "database", "migrations");
const BACKFILL = join(repoRoot, "scripts", "backfill-workspaces.mjs");
const REPORT = join(repoRoot, "scripts", "widening-report.mjs");

const U = {
  a: "11111111-1111-4111-8111-111111111111",
  b: "22222222-2222-4222-8222-222222222222",
  c: "33333333-3333-4333-8333-333333333333",
  d: "44444444-4444-4444-8444-444444444444",
  e: "55555555-5555-4555-8555-555555555555",
};
const P = {
  p1: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  p2: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  p3: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  p4: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  p5: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
};

let db: PGlite | null = null;
let socketServer: PGLiteSocketServer | null = null;
let pool: pg.Pool | null = null;
let dbUrl = "";

async function findFreePort(): Promise<number> {
  const net = await import("node:net");
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, () => {
      const address = srv.address();
      if (address && typeof address === "object") {
        const p = address.port;
        srv.close(() => resolve(p));
      } else {
        srv.close(() => reject(new Error("could not find a free port")));
      }
    });
    srv.on("error", reject);
  });
}

async function runScript(script: string): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(process.execPath, [script], {
    env: { ...process.env, BACKFILL_DATABASE_URL: dbUrl },
    maxBuffer: 16 * 1024 * 1024,
  });
}

async function seed() {
  const q = (text: string, params?: any[]) => pool!.query(text, params);
  for (const [id, email] of [
    [U.a, "a@example.com"],
    [U.b, "b@example.com"],
    [U.c, "c@example.com"],
    [U.d, "d@example.com"],
    [U.e, "e@example.com"],
  ] as const) {
    await q(`INSERT INTO users (id, email, email_canonical, password_hash) VALUES ($1, $2, $2, 'fixture-hash')`, [id, email]);
  }
  const t0 = "2026-06-01T10:00:00Z";
  for (const [id, owner, name] of [
    [P.p1, U.a, "Alpha Project"],
    [P.p2, U.a, "Beta Project"],
    [P.p3, U.c, "Gamma Project"],
    [P.p4, U.d, "Seeded Example"],
    [P.p5, U.d, "Plain Project"],
  ] as const) {
    await q(`INSERT INTO projects (id, owner_id, name, created_at) VALUES ($1, $2, $3, $4)`, [id, owner, name, t0]);
  }
  // project_members: B active on P1; C active on P1 + P2; E invited on
  // P2 (user-keyed); guest invited on P1 (email-keyed, no account).
  await q(`INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at) VALUES ($1, $2, 'b@example.com', 'active', now())`, [P.p1, U.b]);
  await q(`INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at) VALUES ($1, $2, 'c@example.com', 'active', now())`, [P.p1, U.c]);
  await q(`INSERT INTO project_members (project_id, user_id, invited_email, status, joined_at) VALUES ($1, $2, 'c@example.com', 'active', now())`, [P.p2, U.c]);
  await q(`INSERT INTO project_members (project_id, user_id, invited_email, status) VALUES ($1, $2, 'e@example.com', 'invited')`, [P.p2, U.e]);
  await q(`INSERT INTO project_members (project_id, user_id, invited_email, status) VALUES ($1, NULL, 'guest@example.com', 'invited')`, [P.p1]);
  // is_example fixtures: a manifest task inside P4's seed window; the
  // same title in P5 a day late; the same title in P1 a day late.
  await q(`INSERT INTO tasks (project_id, title, status, created_at) VALUES ($1, $2, 'not_started', '2026-06-01T10:01:00Z')`, [P.p4, EXAMPLE_MANIFEST.taskTitles[0]]);
  await q(`INSERT INTO tasks (project_id, title, status, created_at) VALUES ($1, $2, 'not_started', '2026-06-02T10:00:00Z')`, [P.p5, EXAMPLE_MANIFEST.taskTitles[0]]);
  await q(`INSERT INTO tasks (project_id, title, status, created_at) VALUES ($1, $2, 'not_started', '2026-06-02T10:00:00Z')`, [P.p1, EXAMPLE_MANIFEST.taskTitles[1]]);
}

describe("R5 backfill + widening report scripts", () => {
  beforeAll(async () => {
    db = new PGlite({ extensions: { pgcrypto } });
    const port = await findFreePort();
    socketServer = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 20 });
    await socketServer.start();
    dbUrl = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
    pool = new pg.Pool({ connectionString: dbUrl });
    const dirs = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const dir of dirs) {
      await pool.query(readFileSync(join(MIGRATIONS_DIR, dir, "migration.sql"), "utf-8"));
    }
    await seed();
  }, 180000);

  afterAll(async () => {
    await pool?.end().catch(() => {});
    await socketServer?.stop();
    await db?.close();
  });

  it("M1 schema: the new tables and columns exist with the package's shapes", async () => {
    const cols = await pool!.query(
      `SELECT table_name, column_name, is_nullable, data_type FROM information_schema.columns
       WHERE (table_name, column_name) IN (('projects','workspace_id'), ('projects','is_example'), ('tasks','owner_user_id'), ('workspace_members','invite_token_hash'))
       ORDER BY table_name, column_name`
    );
    expect(cols.rows).toHaveLength(4);
    const byKey = Object.fromEntries(cols.rows.map((r: any) => [`${r.table_name}.${r.column_name}`, r]));
    expect(byKey["projects.workspace_id"].is_nullable).toBe("YES");
    expect(byKey["tasks.owner_user_id"].is_nullable).toBe("YES");
    expect(byKey["projects.is_example"].data_type).toBe("boolean");
    const idx = await pool!.query(
      `SELECT indexname FROM pg_indexes WHERE tablename IN ('workspace_members','projects','tasks') AND indexname LIKE '%workspace%' OR indexname LIKE '%owner_user%'`
    );
    const names = idx.rows.map((r: any) => r.indexname);
    expect(names).toContain("workspace_members_workspace_user_key");
    expect(names).toContain("workspace_members_workspace_email_key");
    expect(names).toContain("workspace_members_user_id_idx");
    expect(names).toContain("projects_workspace_id_idx");
    expect(names).toContain("tasks_owner_user_id_idx");
  });

  it("backfill run 1: reconciliation passes and the data lands as the package specifies", async () => {
    const { stdout } = await runScript(BACKFILL);
    expect(stdout).toContain("BACKFILL: PASS");
    expect(stdout).toContain("workspaces created: 5");
    expect(stdout).toContain("creator memberships created: 5");
    expect(stdout).toContain("projects stamped with workspace_id: 5");
    // B(P1) + C(P1,P2 deduped to one row) + E(P2) = 3 user-keyed copies.
    expect(stdout).toContain("member rows copied (user-keyed): 3");
    expect(stdout).toContain("member rows copied (email-keyed): 1");
    expect(stdout).toContain("projects marked is_example: 1");
    expect(stdout).not.toContain("FAIL");

    const ws = await pool!.query(`SELECT id, created_by FROM workspaces`);
    expect(ws.rows).toHaveLength(5);
    const wsOf = (userId: string) => ws.rows.find((r: any) => r.created_by === userId).id;

    const members = await pool!.query(`SELECT workspace_id, user_id, invited_email, role, status FROM workspace_members`);
    const inWs = (wsId: string) => members.rows.filter((r: any) => r.workspace_id === wsId);
    // A's workspace: creator(admin) + B(active) + C(active) + E(invited)
    // + guest(invited, email-keyed) = 5 rows.
    expect(inWs(wsOf(U.a))).toHaveLength(5);
    expect(inWs(wsOf(U.a)).find((r: any) => r.user_id === U.b)).toMatchObject({ role: "member", status: "active" });
    expect(inWs(wsOf(U.a)).find((r: any) => r.user_id === U.c)).toMatchObject({ role: "member", status: "active" });
    expect(inWs(wsOf(U.a)).find((r: any) => r.user_id === U.e)).toMatchObject({ role: "member", status: "invited" });
    expect(inWs(wsOf(U.a)).find((r: any) => r.invited_email === "guest@example.com")).toMatchObject({ user_id: null, status: "invited" });
    // Every other workspace holds only its creator.
    for (const u of [U.b, U.c, U.d, U.e]) {
      const rows = inWs(wsOf(u));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ user_id: u, role: "admin", status: "active" });
    }

    const projects = await pool!.query(`SELECT id, workspace_id, is_example FROM projects`);
    const proj = Object.fromEntries(projects.rows.map((r: any) => [r.id, r]));
    expect(proj[P.p1].workspace_id).toBe(wsOf(U.a));
    expect(proj[P.p2].workspace_id).toBe(wsOf(U.a));
    expect(proj[P.p3].workspace_id).toBe(wsOf(U.c));
    expect(proj[P.p4].workspace_id).toBe(wsOf(U.d));
    expect(proj[P.p5].workspace_id).toBe(wsOf(U.d));
    expect(proj[P.p4].is_example).toBe(true);
    expect(proj[P.p5].is_example).toBe(false);
    expect(proj[P.p1].is_example).toBe(false);

    // D4: the column exists and R5 writes no values into it.
    const owners = await pool!.query(`SELECT count(*)::int AS n FROM tasks WHERE owner_user_id IS NOT NULL`);
    expect(owners.rows[0].n).toBe(0);
    // The source layer is untouched.
    const pm = await pool!.query(`SELECT count(*)::int AS n FROM project_members`);
    expect(pm.rows[0].n).toBe(5);
  }, 120000);

  it("backfill run 2: idempotent — zero rows change and the state is identical", async () => {
    const before = await pool!.query(
      `SELECT (SELECT count(*) FROM workspaces) AS w, (SELECT count(*) FROM workspace_members) AS wm,
              (SELECT count(*) FROM projects WHERE workspace_id IS NOT NULL) AS stamped,
              (SELECT count(*) FROM projects WHERE is_example) AS examples`
    );
    const { stdout } = await runScript(BACKFILL);
    expect(stdout).toContain("BACKFILL: PASS — changed 0 rows");
    const after = await pool!.query(
      `SELECT (SELECT count(*) FROM workspaces) AS w, (SELECT count(*) FROM workspace_members) AS wm,
              (SELECT count(*) FROM projects WHERE workspace_id IS NOT NULL) AS stamped,
              (SELECT count(*) FROM projects WHERE is_example) AS examples`
    );
    expect(after.rows[0]).toEqual(before.rows[0]);
  }, 120000);

  it("widening report: names the widening, the pending invites, and the multi-workspace people", async () => {
    const { stdout } = await runScript(REPORT);
    expect(stdout).toContain("## Reconciled counts");
    expect(stdout).toContain("- Users: 5");
    expect(stdout).toContain("- Workspaces: 5");
    // The package's Example D, on fixture data: B gains exactly P2.
    expect(stdout).toContain("b@example.com gains visibility of 1 additional project(s): Beta Project");
    // C already sees both of A's projects — no widening line for C.
    expect(stdout).not.toContain("c@example.com gains visibility");
    // Invited people are pending, not widened.
    expect(stdout).toContain("guest@example.com");
    expect(stdout).toContain("e@example.com");
    // C is active in A's workspace and admin of their own: multi.
    expect(stdout).toContain("c@example.com: active in 2 workspaces");
    expect(stdout).toContain("Total people whose visibility widens at R6: 1 (counted per workspace).");
  }, 120000);

  it("manifest mirror: the backfill script's EXAMPLE_MANIFEST copy matches lib/exampleData.ts exactly", () => {
    const script = readFileSync(BACKFILL, "utf-8");
    const grab = (key: string): string[] => {
      const m = script.match(new RegExp(`${key}:\\s*(\\[[\\s\\S]*?\\])`));
      expect(m, `script is missing ${key}`).not.toBeNull();
      // The script writes its manifest with double-quoted strings, so the
      // literal parses as JSON once trailing commas are stripped.
      return JSON.parse(m![1].replace(/,\s*]/g, "]"));
    };
    const grabStr = (key: string): string => {
      const m = script.match(new RegExp(`${key}:\\s*"([^"]*)"`));
      expect(m, `script is missing ${key}`).not.toBeNull();
      return m![1];
    };
    expect(grab("taskTitles")).toEqual([...EXAMPLE_MANIFEST.taskTitles]);
    expect(grab("roadmapTitles")).toEqual([...EXAMPLE_MANIFEST.roadmapTitles]);
    expect(grab("issueTitles")).toEqual([...EXAMPLE_MANIFEST.issueTitles]);
    expect(grab("riskTitles")).toEqual([...EXAMPLE_MANIFEST.riskTitles]);
    expect(grab("assumptionStatements")).toEqual([...EXAMPLE_MANIFEST.assumptionStatements]);
    expect(grab("dependencyTitles")).toEqual([...EXAMPLE_MANIFEST.dependencyTitles]);
    expect(grabStr("stakeholderName")).toBe(EXAMPLE_MANIFEST.stakeholderName);
    expect(grabStr("stakeholderRole")).toBe(EXAMPLE_MANIFEST.stakeholderRole);
  });
});
