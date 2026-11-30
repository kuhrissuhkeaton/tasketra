#!/usr/bin/env node
// widening-report.mjs — the R5 access-widening report generator (Step 1
// Foundation Plan §1.6 step 3; R5-PACKAGE §4, step M3). READ-ONLY: it
// opens a read-only transaction and writes nothing. Run it against the
// backfilled data (scripts/backfill-workspaces.mjs) to produce the
// human gate for R6: R6's access rule (active workspace member OR legacy
// active project_member) is a superset of today's, and this report
// names, per workspace, every person whose project visibility would
// grow when that rule takes over — plus every person who belongs to
// more than one workspace, and the reconciled counts.
//
// Persons are identified by email and projects by name: this is an
// internal operator report for the founder's gate decision, generated
// from data she already administers. It is never member-facing.
//
// Usage:
//   BACKFILL_DATABASE_URL=<postgres-url> node scripts/widening-report.mjs
//   node scripts/widening-report.mjs --target <postgres-url>
//
// Output: markdown on stdout. Exit codes: 0 = report produced ·
//         2 = usage error · 3 = infrastructure error.

import pg from "pg";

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
    fail(2, "usage: BACKFILL_DATABASE_URL=<postgres-url> node scripts/widening-report.mjs [--target <postgres-url>]");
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

  try {
    await client.query("BEGIN TRANSACTION READ ONLY");

    const totals = (
      await client.query(
        `SELECT (SELECT count(*)::int FROM users) AS users,
                (SELECT count(*)::int FROM workspaces) AS workspaces,
                (SELECT count(*)::int FROM projects) AS projects,
                (SELECT count(*)::int FROM project_members) AS project_members,
                (SELECT count(*)::int FROM workspace_members) AS workspace_members,
                (SELECT count(*)::int FROM projects WHERE workspace_id IS NULL) AS unstamped_projects`
      )
    ).rows[0];

    const workspaces = (
      await client.query(
        `SELECT w.id, w.created_by, u.email AS creator_email
         FROM workspaces w JOIN users u ON u.id = w.created_by
         ORDER BY u.email, w.id`
      )
    ).rows;

    const out = [];
    out.push("# Access-widening report (R5 · M3)");
    out.push("");
    out.push(
      "Generated from the R5 backfill. R6's access rule — active workspace member of the project's workspace, OR legacy active project_member — " +
        "widens visibility exactly where this report says it does, and nowhere else. A person gains a project when they are an active member of its " +
        "workspace but not an active project_member of that project today."
    );
    out.push("");
    out.push("## Reconciled counts");
    out.push("");
    out.push(`- Users: ${totals.users}`);
    out.push(`- Workspaces: ${totals.workspaces}`);
    out.push(`- Projects: ${totals.projects} (${totals.unstamped_projects} without a workspace)`);
    out.push(`- project_members rows (source): ${totals.project_members}`);
    out.push(`- workspace_members rows (backfilled): ${totals.workspace_members}`);
    out.push("");

    let totalGainers = 0;
    out.push("## Per-workspace widening");
    out.push("");

    for (const ws of workspaces) {
      const projects = (
        await client.query(
          `SELECT id, name FROM projects WHERE workspace_id = $1 ORDER BY name`,
          [ws.id]
        )
      ).rows;

      // Active workspace members (not the creator) and, per person, the
      // workspace projects they cannot already see as owner/active
      // project_member.
      const gainers = (
        await client.query(
          `SELECT wm.user_id, u.email,
                  (SELECT count(*)::int FROM projects p
                    WHERE p.workspace_id = wm.workspace_id
                      AND p.owner_id != wm.user_id
                      AND NOT EXISTS (SELECT 1 FROM project_members pm
                                      WHERE pm.project_id = p.id AND pm.user_id = wm.user_id AND pm.status = 'active')
                  ) AS gained_count
           FROM workspace_members wm JOIN users u ON u.id = wm.user_id
           WHERE wm.workspace_id = $1 AND wm.status = 'active' AND wm.user_id IS NOT NULL
             AND wm.user_id != $2
           ORDER BY u.email`,
          [ws.id, ws.created_by]
        )
      ).rows;

      // Invited (not yet active) workspace members: no widening until
      // they activate, listed so the pending shape is visible too.
      const pending = (
        await client.query(
          `SELECT COALESCE(u.email, wm.invited_email) AS email
           FROM workspace_members wm LEFT JOIN users u ON u.id = wm.user_id
           WHERE wm.workspace_id = $1 AND wm.status = 'invited'
           ORDER BY email`,
          [ws.id]
        )
      ).rows;

      out.push(`### Workspace ${ws.id} — created by ${ws.creator_email}`);
      out.push("");
      out.push(`Projects (${projects.length}): ${projects.length ? projects.map((p) => p.name).join(", ") : "none"}`);
      const widening = gainers.filter((g) => g.gained_count > 0);
      if (widening.length === 0) {
        out.push("Widening at R6: **none** — every active member already sees every project here, or there are no other members.");
      } else {
        out.push("Widening at R6:");
        for (const g of widening) {
          totalGainers++;
          const gained = (
            await client.query(
              `SELECT p.name FROM projects p
               WHERE p.workspace_id = $1 AND p.owner_id != $2
                 AND NOT EXISTS (SELECT 1 FROM project_members pm
                                 WHERE pm.project_id = p.id AND pm.user_id = $2 AND pm.status = 'active')
               ORDER BY p.name`,
              [ws.id, g.user_id]
            )
          ).rows;
          out.push(`- ${g.email} gains visibility of ${g.gained_count} additional project(s): ${gained.map((r) => r.name).join(", ")}`);
        }
      }
      if (pending.length > 0) {
        out.push(
          `Invited, not yet active (${pending.length}): ${pending.map((r) => r.email).join(", ")} — no widening unless and until each activates, and then only as listed above would apply.`
        );
      }
      out.push("");
    }

    // Multi-workspace people: active in more than one workspace.
    const multi = (
      await client.query(
        `SELECT u.email, count(DISTINCT wm.workspace_id)::int AS workspace_count
         FROM workspace_members wm JOIN users u ON u.id = wm.user_id
         WHERE wm.status = 'active' AND wm.user_id IS NOT NULL
         GROUP BY u.email HAVING count(DISTINCT wm.workspace_id) > 1
         ORDER BY workspace_count DESC, u.email`
      )
    ).rows;

    out.push("## Multi-workspace people");
    out.push("");
    if (multi.length === 0) {
      out.push("None — every active member belongs to exactly one workspace.");
    } else {
      for (const m of multi) out.push(`- ${m.email}: active in ${m.workspace_count} workspaces`);
    }
    out.push("");
    out.push(`Total people whose visibility widens at R6: ${totalGainers} (counted per workspace).`);
    out.push("");

    await client.query("ROLLBACK"); // read-only; nothing to commit
    console.log(out.join("\n"));
    process.exit(0);
  } catch (err) {
    fail(3, `report failed: ${err.message}`);
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((err) => fail(3, `unexpected error: ${err.message}`));
