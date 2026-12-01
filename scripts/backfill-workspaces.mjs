#!/usr/bin/env node
// backfill-workspaces.mjs — the R5 data backfill (Step 1 Foundation Plan
// §1.6 step 2; R5-PACKAGE §4, step M2). Deliberately NOT a Netlify
// migration file: it is a data-only, idempotent, re-runnable job, so it
// can be counted and verified, and re-run safely — a second run must
// change zero rows, and this script prints the changed-row total so the
// operator (and the test suite) can prove it.
//
// What it does, in order, in one transaction:
//   1. One workspace per users row (created_by = the user, name NULL).
//      Guarded by NOT EXISTS so a re-run never creates a second one.
//   2. The creator's membership (role admin, status active, joined now).
//   3. projects.workspace_id stamped from projects.owner_id.
//   4. project_members copied up into each project owner's workspace,
//      deduped by the schema's partial unique indexes (active rows keyed
//      by user_id, invited rows by invited_email; statuses and the
//      invited/joined timestamps are copied verbatim). project_members
//      itself is read-only here — it stays the live access layer
//      through Step 1.
//   5. projects.is_example backfilled for seeded example projects, using
//      the exact title-manifest match the example-data clear endpoint
//      uses (EXAMPLE_MANIFEST + the 10-minute seed window around the
//      project's own creation; a project counts as seeded when at least
//      one live manifest row matches inside that window).
// Then a reconciliation battery asserts the result against the source
// counts; any failure rolls the transaction back and fails the run.
//
// Nothing in the application reads the data this writes (R5 ships no
// reader); access re-pointing is R6. Output discipline: counts and
// workspace ids only — never names, emails, or row contents.
//
// Usage:
//   BACKFILL_DATABASE_URL=<postgres-url> node scripts/backfill-workspaces.mjs
//   node scripts/backfill-workspaces.mjs --target <postgres-url>
//
// Exit codes: 0 = PASS · 1 = reconciliation FAIL (rolled back) ·
//             2 = usage error · 3 = infrastructure error.

import pg from "pg";

// MIRROR of EXAMPLE_MANIFEST in netlify/lib/exampleData.ts — the seeder
// and the clear endpoint read that constant; this script is plain .mjs
// and cannot import the TypeScript module, so the titles are copied
// here. The R5 test suite (netlify/lib/__tests__/workspaces-r5.test.ts)
// asserts this copy and the source manifest agree exactly — if you
// change a seeded title, change it there and this mirror will fail a
// test until it is updated too.
const EXAMPLE_MANIFEST = {
  stakeholderName: "Alex Rivera",
  stakeholderRole: "Marketing Director",
  taskTitles: [
    "Kickoff meeting with stakeholders",
    "Draft project charter",
    "Gather requirements from stakeholders",
    "Interview the marketing team",
    "Interview the sales team",
    "Build wireframes",
    "QA pass before launch",
  ],
  roadmapTitles: ["Discovery", "Design sign-off", "Launch"],
  issueTitles: ["Hosting vendor hasn't confirmed the migration window"],
  riskTitles: ["Content team may miss the copy deadline"],
  assumptionStatements: ["Legal review will take no more than 3 business days"],
  dependencyTitles: ["Waiting on brand guidelines from the design agency"],
};
const SEED_WINDOW_MINUTES = 10; // matches SEED_WINDOW_MS in example-data.mts

function fail(code, message) {
  console.error(`ERROR: ${message}`);
  process.exit(code);
}

function parseTarget(argv) {
  let target = process.env.BACKFILL_DATABASE_URL || process.env.DATABASE_URL || null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--target") target = argv[++i];
    else fail(2, `unknown argument: ${argv[i]}`);
  }
  if (!target) {
    fail(2, "usage: BACKFILL_DATABASE_URL=<postgres-url> node scripts/backfill-workspaces.mjs [--target <postgres-url>]");
  }
  return target;
}

async function main() {
  const target = parseTarget(process.argv.slice(2));
  const client = new pg.Client({ connectionString: target });
  try {
    await client.connect();
  } catch (err) {
    fail(3, `could not connect to the target database: ${err.message}`);
  }

  let changed = 0;
  const step = (label, n) => {
    changed += n;
    console.log(`${label}: ${n}`);
  };

  try {
    await client.query("BEGIN");

    // 1 · one workspace per user
    const ws = await client.query(
      `INSERT INTO workspaces (created_by)
       SELECT u.id FROM users u
       WHERE NOT EXISTS (SELECT 1 FROM workspaces w WHERE w.created_by = u.id)`
    );
    step("workspaces created", ws.rowCount);

    // 2 · creator memberships (admin, active)
    const creators = await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
       SELECT w.id, w.created_by, 'admin', 'active', now() FROM workspaces w
       ON CONFLICT (workspace_id, user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL DO NOTHING`
    );
    // R6 note: the conflict predicates name deleted_at IS NULL because
    // R6 rebuilt the partial unique indexes to cover live rows only
    // (soft removal). The backfill only ever inserts fresh rows, so its
    // semantics are unchanged.
    step("creator memberships created", creators.rowCount);

    // 3 · stamp projects with their owner's workspace (the earliest one,
    // should history ever hold more than one per user)
    const stamped = await client.query(
      `UPDATE projects p
       SET workspace_id = (
         SELECT w.id FROM workspaces w WHERE w.created_by = p.owner_id
         ORDER BY w.created_at, w.id LIMIT 1
       )
       WHERE p.workspace_id IS NULL`
    );
    step("projects stamped with workspace_id", stamped.rowCount);

    // 4a · copy project_members — rows keyed by user_id
    const copiedUsers = await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, invited_at, joined_at)
       SELECT p.workspace_id, pm.user_id, pm.invited_email, 'member', pm.status, pm.invited_at, pm.joined_at
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       WHERE pm.user_id IS NOT NULL AND p.workspace_id IS NOT NULL
       ON CONFLICT (workspace_id, user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL DO NOTHING`
    );
    step("member rows copied (user-keyed)", copiedUsers.rowCount);

    // 4b · copy project_members — invited rows keyed by invited_email
    const copiedEmails = await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, invited_at, joined_at)
       SELECT p.workspace_id, NULL, pm.invited_email, 'member', pm.status, pm.invited_at, pm.joined_at
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       WHERE pm.user_id IS NULL AND pm.invited_email IS NOT NULL AND p.workspace_id IS NOT NULL
       ON CONFLICT (workspace_id, invited_email) WHERE invited_email IS NOT NULL AND deleted_at IS NULL DO NOTHING`
    );
    step("member rows copied (email-keyed)", copiedEmails.rowCount);

    // 4c · degenerate source rows (no user, no email) cannot be keyed —
    // counted, never silently dropped from the log.
    const skipped = await client.query(
      `SELECT count(*)::int AS n FROM project_members WHERE user_id IS NULL AND invited_email IS NULL`
    );
    console.log(`member rows skipped (no user_id and no invited_email): ${skipped.rows[0].n}`);

    // 5 · is_example via the title-manifest match (see header)
    const example = await client.query(
      `UPDATE projects p SET is_example = true
       WHERE p.is_example = false AND (
         EXISTS (SELECT 1 FROM tasks r WHERE r.project_id = p.id AND r.deleted_at IS NULL
                 AND r.title = ANY($1) AND r.created_at >= p.created_at AND r.created_at <= p.created_at + interval '${SEED_WINDOW_MINUTES} minutes')
         OR EXISTS (SELECT 1 FROM roadmap_items r WHERE r.project_id = p.id AND r.deleted_at IS NULL
                 AND r.title = ANY($2) AND r.created_at >= p.created_at AND r.created_at <= p.created_at + interval '${SEED_WINDOW_MINUTES} minutes')
         OR EXISTS (SELECT 1 FROM issues r WHERE r.project_id = p.id AND r.deleted_at IS NULL
                 AND r.title = ANY($3) AND r.created_at >= p.created_at AND r.created_at <= p.created_at + interval '${SEED_WINDOW_MINUTES} minutes')
         OR EXISTS (SELECT 1 FROM risks r WHERE r.project_id = p.id AND r.deleted_at IS NULL
                 AND r.title = ANY($4) AND r.created_at >= p.created_at AND r.created_at <= p.created_at + interval '${SEED_WINDOW_MINUTES} minutes')
         OR EXISTS (SELECT 1 FROM assumptions r WHERE r.project_id = p.id AND r.deleted_at IS NULL
                 AND r.statement = ANY($5) AND r.created_at >= p.created_at AND r.created_at <= p.created_at + interval '${SEED_WINDOW_MINUTES} minutes')
         OR EXISTS (SELECT 1 FROM dependencies r WHERE r.project_id = p.id AND r.deleted_at IS NULL
                 AND r.title = ANY($6) AND r.created_at >= p.created_at AND r.created_at <= p.created_at + interval '${SEED_WINDOW_MINUTES} minutes')
         OR EXISTS (SELECT 1 FROM stakeholders r WHERE r.project_id = p.id AND r.deleted_at IS NULL
                 AND r.name = $7 AND r.role = $8 AND r.created_at >= p.created_at AND r.created_at <= p.created_at + interval '${SEED_WINDOW_MINUTES} minutes')
       )`,
      [
        EXAMPLE_MANIFEST.taskTitles,
        EXAMPLE_MANIFEST.roadmapTitles,
        EXAMPLE_MANIFEST.issueTitles,
        EXAMPLE_MANIFEST.riskTitles,
        EXAMPLE_MANIFEST.assumptionStatements,
        EXAMPLE_MANIFEST.dependencyTitles,
        EXAMPLE_MANIFEST.stakeholderName,
        EXAMPLE_MANIFEST.stakeholderRole,
      ]
    );
    step("projects marked is_example", example.rowCount);

    // ---- Reconciliation battery -------------------------------------------
    let failures = 0;
    const check = async (label, sql, params = []) => {
      const res = await client.query(sql, params);
      const n = res.rows[0].n;
      console.log(`${n === 0 ? "PASS" : "FAIL"} reconcile ${label}: ${n}`);
      if (n !== 0) failures++;
      return n;
    };

    await check(
      "users without a workspace",
      `SELECT count(*)::int AS n FROM users u
       WHERE NOT EXISTS (SELECT 1 FROM workspaces w WHERE w.created_by = u.id)`
    );
    await check(
      "projects left with workspace_id NULL",
      `SELECT count(*)::int AS n FROM projects WHERE workspace_id IS NULL`
    );
    await check(
      "projects whose workspace was not created by their owner",
      `SELECT count(*)::int AS n FROM projects p
       JOIN workspaces w ON w.id = p.workspace_id
       WHERE w.created_by != p.owner_id`
    );
    await check(
      "source member pairs (user-keyed) missing from workspace_members",
      `SELECT count(*)::int AS n FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       WHERE pm.user_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM workspace_members wm
         WHERE wm.workspace_id = p.workspace_id AND wm.user_id = pm.user_id
       )`
    );
    await check(
      "source member pairs (email-keyed) missing from workspace_members",
      `SELECT count(*)::int AS n FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       WHERE pm.user_id IS NULL AND pm.invited_email IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM workspace_members wm
         WHERE wm.workspace_id = p.workspace_id AND wm.invited_email = pm.invited_email
       )`
    );
    await check(
      "users who are not an active admin member of their own workspace",
      `SELECT count(*)::int AS n FROM workspaces w
       WHERE NOT EXISTS (
         SELECT 1 FROM workspace_members wm
         WHERE wm.workspace_id = w.id AND wm.user_id = w.created_by
           AND wm.role = 'admin' AND wm.status = 'active'
       )`
    );

    // Per-workspace counts against source counts (ids and counts only).
    const perWorkspace = await client.query(
      `SELECT w.id,
              (SELECT count(*)::int FROM projects p WHERE p.workspace_id = w.id) AS projects,
              (SELECT count(*)::int FROM workspace_members wm WHERE wm.workspace_id = w.id) AS members,
              (SELECT count(DISTINCT pm.user_id)::int FROM project_members pm
                 JOIN projects p ON p.id = pm.project_id
                WHERE p.workspace_id = w.id AND pm.user_id IS NOT NULL) AS source_user_pairs,
              (SELECT count(DISTINCT pm.invited_email)::int FROM project_members pm
                 JOIN projects p ON p.id = pm.project_id
                WHERE p.workspace_id = w.id AND pm.user_id IS NULL AND pm.invited_email IS NOT NULL) AS source_email_pairs
       FROM workspaces w ORDER BY w.created_at, w.id`
    );
    for (const row of perWorkspace.rows) {
      console.log(
        `workspace ${row.id}: projects ${row.projects}, members ${row.members} (source pairs: ${row.source_user_pairs} user-keyed, ${row.source_email_pairs} email-keyed, plus the creator)`
      );
    }

    const totals = await client.query(
      `SELECT (SELECT count(*)::int FROM users) AS users,
              (SELECT count(*)::int FROM workspaces) AS workspaces,
              (SELECT count(*)::int FROM projects) AS projects,
              (SELECT count(*)::int FROM projects WHERE workspace_id IS NOT NULL) AS projects_stamped,
              (SELECT count(*)::int FROM workspace_members) AS workspace_members,
              (SELECT count(*)::int FROM projects WHERE is_example) AS example_projects`
    );
    const t = totals.rows[0];
    console.log(
      `totals: users ${t.users}, workspaces ${t.workspaces}, projects ${t.projects} (stamped ${t.projects_stamped}), workspace_members ${t.workspace_members}, example projects ${t.example_projects}`
    );
    if (t.projects !== t.projects_stamped) {
      console.log("FAIL reconcile totals: projects != projects stamped");
      failures++;
    }

    if (failures > 0) {
      await client.query("ROLLBACK");
      console.log(`BACKFILL: FAIL (${failures} reconciliation check(s) failed — transaction rolled back)`);
      process.exit(1);
    }
    await client.query("COMMIT");
    console.log(`BACKFILL: PASS — changed ${changed} rows`);
    process.exit(0);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    fail(3, `backfill failed and was rolled back: ${err.message}`);
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((err) => fail(3, `unexpected error: ${err.message}`));
