// R6 owner mapping — the automated slice (plan §1.6 step 3, R6-PACKAGE
// §2.7): bucket R1 ONLY. Tasks whose typed owner text matches their
// project's owner's display name or email (after normalisation:
// trim, collapse internal whitespace, case-insensitive) get
// owner_user_id set to that owner. owner_name is never written.
//
// This script is the command-line twin of runAutoSelfMatch in
// netlify/lib/ownerMapping.ts (which the test suite proves). The
// production run happens in the mapping window — after Flip 1, before
// Flip 2 — on an explicit go-ahead, exactly like the R5 backfill:
//   1. Read this file top to bottom.
//   2. node scripts/map-owner-self-match.mjs --target "$CONN"          (dry run)
//   3. node scripts/map-owner-self-match.mjs --target "$CONN" --execute
// Every applied mapping writes one task_owner_mappings row per
// (project, owner text) group sharing one batch_id — that row, with
// its exact task-id list, is the rollback record; undo is
// netlify/lib/ownerMapping.ts undoMapping (or the People view).
// Re-running is a no-op: candidates are only tasks whose owner_user_id
// is still NULL, and groups already decided are skipped.
//
// Output is counts only (SR-7 spirit): how many groups, how many
// tasks, per run — never row contents.

import { randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const execute = args.includes("--execute");
const targetIdx = args.indexOf("--target");
const target = targetIdx >= 0 ? args[targetIdx + 1] : process.env.NETLIFY_DATABASE_URL;
if (!target) {
  console.error("usage: node scripts/map-owner-self-match.mjs --target <connection-string> [--execute]");
  process.exit(2);
}

const { default: pg } = await import("pg");
const client = new pg.Client({ connectionString: target });
await client.connect();

const normalize = (value) => (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

try {
  const { rows: tasks } = await client.query(`
    SELECT t.id AS task_id, t.project_id, t.owner_name,
           p.workspace_id, u.id AS owner_id, u.email AS owner_email, u.display_name AS owner_name_display
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    JOIN users u ON u.id = p.owner_id
    WHERE t.deleted_at IS NULL AND t.owner_user_id IS NULL
      AND t.owner_name IS NOT NULL AND btrim(t.owner_name) <> ''
      AND p.workspace_id IS NOT NULL
    ORDER BY t.project_id, t.id
  `);
  const groups = new Map();
  for (const t of tasks) {
    const key = normalize(t.owner_name);
    const matches = key !== "" && (key === normalize(t.owner_name_display) || key === normalize(t.owner_email));
    if (!matches) continue;
    const groupKey = `${t.project_id}::${key}`;
    if (!groups.has(groupKey)) {
      groups.set(groupKey, {
        workspace_id: t.workspace_id, project_id: t.project_id,
        owner_text: t.owner_name, owner_id: t.owner_id, task_ids: [],
      });
    }
    groups.get(groupKey).task_ids.push(t.task_id);
  }

  // Skip groups already decided (a confirm or an earlier auto run).
  const { rows: decided } = await client.query(
    `SELECT project_id, lower(btrim(owner_text)) AS k FROM task_owner_mappings WHERE reverted_at IS NULL`);
  const decidedKeys = new Set(decided.map((d) => `${d.project_id}::${normalize(d.k)}`));
  const runnable = [...groups.values()].filter((g) => !decidedKeys.has(`${g.project_id}::${normalize(g.owner_text)}`));

  const taskCount = runnable.reduce((n, g) => n + g.task_ids.length, 0);
  console.log(JSON.stringify({
    mode: execute ? "execute" : "dry-run",
    candidateGroups: runnable.length,
    candidateTasks: taskCount,
  }, null, 2));

  if (execute && runnable.length > 0) {
    const batchId = randomUUID();
    for (const g of runnable) {
      await client.query(
        `UPDATE tasks SET owner_user_id = $1 WHERE id = ANY($2::uuid[]) AND owner_user_id IS NULL`,
        [g.owner_id, g.task_ids]);
      await client.query(
        `INSERT INTO task_owner_mappings (batch_id, workspace_id, project_id, owner_text, decision, member_user_id, task_ids)
         VALUES ($1, $2, $3, $4, 'auto_self_match', $5, $6::jsonb)`,
        [batchId, g.workspace_id, g.project_id, g.owner_text, g.owner_id, JSON.stringify(g.task_ids)]);
    }
    console.log(JSON.stringify({ appliedBatch: batchId, appliedGroups: runnable.length, appliedTasks: taskCount }, null, 2));
  }
} finally {
  await client.end();
}
