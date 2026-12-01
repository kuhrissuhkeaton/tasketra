// R6: the §1.5 owner mapping, as Kk ratified it (Item 1, option (c)):
// automated exact self-match ONLY (R1); preview-and-confirm for every
// other mapping; R4 (multi-person) and R5 (unmatched/ambiguous) never
// auto-assign. The mapping never writes owner_name — the typed text is
// the record; owner_user_id is the only column a mapping sets.
//
// The preview's unit is the (workspace, distinct string) pair: the same
// string in two workspaces is two different facts. Classification
// follows the plan's priority order (normalisation: trim, collapse
// whitespace, case-insensitive; no fuzzy matching, no first-name-only
// matching). Every confirm writes, per project touched, a
// task_owner_mappings record carrying the exact task ids — the undo and
// audit record — plus the SR-2.3 activity-log entry.

import crypto from "node:crypto";
import { logActivity } from "./activity.ts";
import { displayNameOf } from "./workspaces.ts";

export function normalizeOwnerText(s: string): string {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}

const MULTI_PERSON = /&|\/|,|\+|\s+and\s+/i;

export type MappingKind = "candidate" | "stakeholder" | "multi" | "ambiguous" | "none";

export type MappingPreviewRow = {
  ownerText: string;
  taskCount: number;
  projectNames: string[];
  kind: MappingKind;
  candidate: { userId: string; name: string; rule: string; ruleLabel: string } | null;
  stakeholderName: string | null;
};

const RULE_LABEL: Record<string, string> = {
  R1: "This name exactly matches the project owner's own name or email.",
  R1b: "This name exactly matches a member of this workspace.",
  R2: "This name exactly matches someone added to the project.",
  "R3-member": "A stakeholder with this name has an email that belongs to a member of this workspace.",
};

type RefUser = { id: string; display_name: string | null; email: string };
const nameOf = (u: RefUser) => displayNameOf(u);
const normEq = (a: string, b: string) => normalizeOwnerText(a) === normalizeOwnerText(b);

/** Classifies every unmapped, undecided owner string in one workspace.
 *  Strings with a live (non-reverted) decision stop nagging and are
 *  excluded; strings whose tasks all gained owner_user_id vanish on
 *  their own. */
export async function classifyWorkspaceOwnerStrings(database: any, workspaceId: string): Promise<MappingPreviewRow[]> {
  const tasks = await database.sql`
    SELECT t.id, t.project_id, t.owner_name, t.stakeholder_id, p.name AS project_name, p.owner_id
    FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE p.workspace_id = ${workspaceId} AND t.deleted_at IS NULL
      AND t.owner_user_id IS NULL AND t.owner_name IS NOT NULL AND btrim(t.owner_name) <> ''
  `;
  if ((tasks as any[]).length === 0) return [];

  const decided = await database.sql`
    SELECT DISTINCT lower(owner_text) AS k FROM task_owner_mappings
    WHERE workspace_id = ${workspaceId} AND reverted_at IS NULL
  `;
  const decidedKeys = new Set((decided as any[]).map((r) => r.k));

  // Reference populations.
  const wsMembers = (await database.sql`
    SELECT u.id, u.display_name, u.email FROM workspace_members wm JOIN users u ON u.id = wm.user_id
    WHERE wm.workspace_id = ${workspaceId} AND wm.status = 'active' AND wm.deleted_at IS NULL
  `) as RefUser[];
  const projectMembers = (await database.sql`
    SELECT DISTINCT u.id, u.display_name, u.email, pm.project_id
    FROM project_members pm JOIN users u ON u.id = pm.user_id
    JOIN projects p ON p.id = pm.project_id
    WHERE p.workspace_id = ${workspaceId} AND pm.status = 'active' AND pm.user_id IS NOT NULL
  `) as (RefUser & { project_id: string })[];
  const owners = (await database.sql`
    SELECT DISTINCT u.id, u.display_name, u.email FROM projects p JOIN users u ON u.id = p.owner_id
    WHERE p.workspace_id = ${workspaceId}
  `) as RefUser[];
  const stakeholderIds = [...new Set((tasks as any[]).map((t) => t.stakeholder_id).filter(Boolean))];
  const stakeholders = stakeholderIds.length
    ? ((await database.sql`
        SELECT id, name, email FROM stakeholders WHERE id = ANY(${stakeholderIds}::uuid[])
      `) as { id: string; name: string; email: string | null }[])
    : [];
  const stakeholderById = new Map(stakeholders.map((s) => [s.id, s]));
  const userById = new Map<string, RefUser>();
  for (const u of [...wsMembers, ...owners]) userById.set(u.id, u);
  for (const pm of projectMembers) userById.set(pm.id, pm);
  const relevantUsers = [...userById.values()];

  // Group tasks by normalized string.
  const groups = new Map<string, { verbatim: string; tasks: any[] }>();
  for (const t of tasks as any[]) {
    const key = normalizeOwnerText(t.owner_name);
    if (decidedKeys.has(key)) continue;
    const g = groups.get(key) ?? { verbatim: t.owner_name as string, tasks: [] as any[] };
    g.tasks.push(t);
    groups.set(key, g);
  }

  const rows: MappingPreviewRow[] = [];
  for (const [key, g] of groups) {
    const projectNames = [...new Set(g.tasks.map((t) => t.project_name))];
    const base = { ownerText: g.verbatim, taskCount: g.tasks.length, projectNames };
    if (MULTI_PERSON.test(g.verbatim)) {
      rows.push({ ...base, kind: "multi", candidate: null, stakeholderName: null });
      continue;
    }
    const candidates = new Map<string, string>(); // userId -> rule (best priority wins)
    const offer = (userId: string, rule: string) => {
      const rank = (r: string) => (r === "R1" ? 0 : r === "R1b" ? 1 : r === "R2" ? 2 : 3);
      const existing = candidates.get(userId);
      if (!existing || rank(rule) < rank(existing)) candidates.set(userId, rule);
    };
    const projectsWithString = new Set(g.tasks.map((t) => t.project_id));
    // R1 — the project owner's own name/email, on their own projects.
    for (const t of g.tasks) {
      const owner = userById.get(t.owner_id);
      if (owner && (normEq(key, nameOf(owner)) || normEq(key, owner.email))) offer(owner.id, "R1");
    }
    // R1b — full display name of an active workspace member; or the
    // email local part of exactly one relevant user.
    for (const m of wsMembers) {
      if (normEq(key, nameOf(m))) offer(m.id, "R1b");
    }
    const localPartMatches = relevantUsers.filter((u) => normalizeOwnerText(u.email.split("@")[0]) === key);
    if (localPartMatches.length === 1) offer(localPartMatches[0].id, "R1b");
    // R2 — display name/email of an active project member on a project
    // where the string appears.
    for (const pm of projectMembers) {
      if (!projectsWithString.has(pm.project_id)) continue;
      if (normEq(key, nameOf(pm)) || normEq(key, pm.email)) offer(pm.id, "R2");
    }
    // R3 — the linked stakeholder's name; its member sub-case when the
    // stakeholder's email belongs to an active workspace member.
    let stakeholderName: string | null = null;
    for (const t of g.tasks) {
      const s = t.stakeholder_id ? stakeholderById.get(t.stakeholder_id) : undefined;
      if (s && normEq(key, s.name)) {
        stakeholderName = s.name;
        if (s.email) {
          const member = wsMembers.find((m) => m.email.toLowerCase() === s.email!.toLowerCase());
          if (member) offer(member.id, "R3-member");
        }
      }
    }

    if (candidates.size === 1) {
      const [userId, rule] = [...candidates.entries()][0];
      const user = userById.get(userId)!;
      rows.push({ ...base, kind: "candidate", candidate: { userId, name: nameOf(user), rule, ruleLabel: RULE_LABEL[rule] }, stakeholderName });
    } else if (candidates.size > 1) {
      rows.push({ ...base, kind: "ambiguous", candidate: null, stakeholderName });
    } else if (stakeholderName) {
      rows.push({ ...base, kind: "stakeholder", candidate: null, stakeholderName });
    } else {
      rows.push({ ...base, kind: "none", candidate: null, stakeholderName: null });
    }
  }
  rows.sort((a, b) => b.taskCount - a.taskCount || a.ownerText.localeCompare(b.ownerText));
  return rows;
}

export type MappingDecision = "member" | "stakeholder" | "text";

/** Applies one Admin decision for one (workspace, string) pair. For
 *  'member', sets owner_user_id on every still-unmapped live task in
 *  the workspace carrying the string; for 'stakeholder'/'text' nothing
 *  is written to tasks — the decision record alone stops the nagging.
 *  Returns the batch id and the number of tasks written. */
export async function confirmMapping(
  database: any,
  params: { workspaceId: string; ownerText: string; decision: MappingDecision; memberUserId: string | null; decidedBy: string }
): Promise<{ batchId: string; tasksWritten: number }> {
  const key = normalizeOwnerText(params.ownerText);
  const tasks = (await database.sql`
    SELECT t.id, t.project_id FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE p.workspace_id = ${params.workspaceId} AND t.deleted_at IS NULL AND t.owner_user_id IS NULL
      AND t.owner_name IS NOT NULL AND lower(regexp_replace(btrim(t.owner_name), '\\s+', ' ', 'g')) = ${key}
  `) as { id: string; project_id: string }[];

  const batchId = crypto.randomUUID();
  const byProject = new Map<string, string[]>();
  for (const t of tasks) {
    const list = byProject.get(t.project_id) ?? [];
    list.push(t.id);
    byProject.set(t.project_id, list);
  }

  let memberName: string | null = null;
  if (params.decision === "member" && params.memberUserId) {
    const [u] = await database.sql`SELECT email, display_name FROM users WHERE id = ${params.memberUserId}`;
    memberName = u ? displayNameOf(u) : null;
    const ids = tasks.map((t) => t.id);
    if (ids.length > 0) {
      await database.sql`
        UPDATE tasks SET owner_user_id = ${params.memberUserId}
        WHERE id = ANY(${ids}::uuid[]) AND owner_user_id IS NULL
      `;
    }
  }

  for (const [projectId, ids] of byProject) {
    const [record] = await database.sql`
      INSERT INTO task_owner_mappings (batch_id, workspace_id, project_id, owner_text, decision, member_user_id, task_ids, decided_by)
      VALUES (${batchId}, ${params.workspaceId}, ${projectId}, ${params.ownerText}, ${params.decision},
              ${params.decision === "member" ? params.memberUserId : null}, ${JSON.stringify(ids)}::jsonb, ${params.decidedBy})
      RETURNING id
    `;
    const summary =
      params.decision === "member"
        ? `Owner name "${params.ownerText}" matched to ${memberName ?? "a member"} (${ids.length} ${ids.length === 1 ? "task" : "tasks"})`
        : params.decision === "stakeholder"
          ? `Owner name "${params.ownerText}" confirmed as a stakeholder, kept as text (${ids.length} ${ids.length === 1 ? "task" : "tasks"})`
          : `Owner name "${params.ownerText}" left as text (${ids.length} ${ids.length === 1 ? "task" : "tasks"})`;
    await logActivity(database, {
      projectId, entityType: "member", entityId: record.id, entityTitle: params.ownerText,
      action: "updated", summary,
    });
  }
  return { batchId, tasksWritten: params.decision === "member" ? tasks.length : 0 };
}

/** Reverses one confirmed batch: nulls owner_user_id on exactly the
 *  recorded task ids (only where they still point at the recorded
 *  member), marks the records reverted, and logs the reversal. */
export async function undoMapping(database: any, params: { batchId: string; actorId: string }): Promise<{ reverted: number }> {
  const records = (await database.sql`
    SELECT * FROM task_owner_mappings WHERE batch_id = ${params.batchId} AND reverted_at IS NULL
  `) as any[];
  for (const rec of records) {
    const ids = Array.isArray(rec.task_ids) ? rec.task_ids : [];
    if (rec.decision === "member" && rec.member_user_id && ids.length > 0) {
      await database.sql`
        UPDATE tasks SET owner_user_id = NULL
        WHERE id = ANY(${ids}::uuid[]) AND owner_user_id = ${rec.member_user_id}
      `;
    }
    await database.sql`UPDATE task_owner_mappings SET reverted_at = now() WHERE id = ${rec.id}`;
    await logActivity(database, {
      projectId: rec.project_id, entityType: "member", entityId: rec.id, entityTitle: rec.owner_text,
      action: "updated",
      summary: `Owner mapping for "${rec.owner_text}" undone (${ids.length} ${ids.length === 1 ? "task" : "tasks"})`,
    });
  }
  return { reverted: records.length };
}

/** The Sorted list: live decisions for a workspace, grouped by batch. */
export async function listMappingDecisions(database: any, workspaceId: string) {
  const rows = (await database.sql`
    SELECT m.batch_id, m.owner_text, m.decision, m.member_user_id, m.task_ids, m.decided_at,
           u.display_name AS member_display_name, u.email AS member_email,
           d.display_name AS decider_display_name, d.email AS decider_email,
           p.name AS project_name
    FROM task_owner_mappings m
    LEFT JOIN users u ON u.id = m.member_user_id
    LEFT JOIN users d ON d.id = m.decided_by
    JOIN projects p ON p.id = m.project_id
    WHERE m.workspace_id = ${workspaceId} AND m.reverted_at IS NULL
    ORDER BY m.decided_at DESC
  `) as any[];
  const batches = new Map<string, any>();
  for (const r of rows) {
    const b = batches.get(r.batch_id) ?? {
      batchId: r.batch_id,
      ownerText: r.owner_text,
      decision: r.decision,
      memberName: r.member_user_id ? displayNameOf({ display_name: r.member_display_name, email: r.member_email ?? "" }) : null,
      decidedByName: r.decided_by ? displayNameOf({ display_name: r.decider_display_name, email: r.decider_email ?? "" }) : null,
      decidedAt: r.decided_at,
      taskCount: 0,
      projectNames: [] as string[],
    };
    b.taskCount += Array.isArray(r.task_ids) ? r.task_ids.length : 0;
    if (!b.projectNames.includes(r.project_name)) b.projectNames.push(r.project_name);
    batches.set(r.batch_id, b);
  }
  return [...batches.values()];
}

/** The R1 automation (plan §1.6 step 5, Item 1(c)): fills owner_user_id
 *  ONLY where a task's typed owner exactly matches its own project
 *  owner's display name or email — a person matching their own name in
 *  their own project. Fills only NULLs, records every touched id in
 *  task_owner_mappings (decision 'auto_self_match'), and is re-runnable:
 *  a second run finds nothing left to do. dryRun reports without
 *  writing. Used by scripts/map-owner-self-match.mjs and by the tests;
 *  it is NEVER run against production by the build. */
export async function runAutoSelfMatch(
  database: any,
  opts: { dryRun?: boolean } = {}
): Promise<{ tasksMatched: number; taskIds: string[] }> {
  const rows = (await database.sql`
    SELECT t.id, t.project_id, t.owner_name, p.workspace_id, p.owner_id,
           u.display_name AS owner_display_name, u.email AS owner_email
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    JOIN users u ON u.id = p.owner_id
    WHERE t.deleted_at IS NULL AND t.owner_user_id IS NULL
      AND t.owner_name IS NOT NULL AND btrim(t.owner_name) <> ''
      AND p.workspace_id IS NOT NULL
  `) as any[];
  const matched = rows.filter(
    (r) => normEq(normalizeOwnerText(r.owner_name), r.owner_display_name ?? "") || normEq(normalizeOwnerText(r.owner_name), r.owner_email)
  );
  // normEq above re-normalizes an already-normalized string — harmless,
  // and keeps the comparison in exactly one place.
  if (opts.dryRun || matched.length === 0) {
    return { tasksMatched: matched.length, taskIds: matched.map((r) => r.id) };
  }
  const batchId = crypto.randomUUID();
  const byProject = new Map<string, { workspaceId: string; ownerId: string; ids: string[]; text: string }>();
  for (const r of matched) {
    const groupKey = `${r.project_id}:${normalizeOwnerText(r.owner_name)}`;
    const entry = byProject.get(groupKey) ?? { workspaceId: r.workspace_id as string, ownerId: r.owner_id as string, ids: [] as string[], text: r.owner_name as string };
    entry.ids.push(r.id);
    byProject.set(groupKey, entry);
  }
  for (const [groupKey, entry] of byProject) {
    const projectId = groupKey.split(":")[0];
    await database.sql`
      UPDATE tasks SET owner_user_id = ${entry.ownerId}
      WHERE id = ANY(${entry.ids}::uuid[]) AND owner_user_id IS NULL
    `;
    await database.sql`
      INSERT INTO task_owner_mappings (batch_id, workspace_id, project_id, owner_text, decision, member_user_id, task_ids, decided_by)
      VALUES (${batchId}, ${entry.workspaceId}, ${projectId}, ${entry.text}, 'auto_self_match', ${entry.ownerId}, ${JSON.stringify(entry.ids)}::jsonb, NULL)
    `;
  }
  return { tasksMatched: matched.length, taskIds: matched.map((r) => r.id) };
}
