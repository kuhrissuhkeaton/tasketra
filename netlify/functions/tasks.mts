import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { refuseUnlessRole, taskChangeAction } from "../lib/roles.ts";
import { displayNameOf, resolvePickerOwner } from "../lib/workspaces.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { logActivity, diffSummary } from "../lib/activity.ts";
import { CENTURY_COUNT, CENTURY_SUMMARY } from "../lib/delight.ts";
import { findDescendantIds } from "../lib/taskTree.ts";
import { withSentry } from "../lib/sentry.ts";

const VALID_STATUSES = ["not_started", "in_progress", "blocked", "done"];
const VALID_PRIORITIES = ["low", "medium", "high"];
const TASK_FIELDS = [
  { key: "title", label: "title" },
  { key: "status", label: "status" },
  { key: "owner_name", label: "owner" },
  { key: "start_date", label: "start" },
  { key: "due_date", label: "due" },
  { key: "description", label: "description" },
  { key: "priority", label: "priority" },
  { key: "effort_hours", label: "effort", format: (v: any) => (v === null || v === undefined ? "not set" : `${Number(v)}h`) },
];

/** Effort in hours: null clears it; otherwise a number from 0 to 1000 (the column's CHECK). */
function effortError(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1000) {
    return "effortHours must be a number of hours from 0 to 1000, or null.";
  }
  return null;
}

// A task's optional phase must be a live roadmap item of type 'phase' in the
// same project. Returns an error message, or null when the link is valid.
async function validatePhase(database: ReturnType<typeof db>, phaseId: string, projectId: string): Promise<string | null> {
  const [phase] = await database.sql`
    SELECT project_id, type FROM roadmap_items WHERE id = ${phaseId} AND deleted_at IS NULL
  `;
  if (!phase || phase.project_id !== projectId || phase.type !== "phase") {
    return "Phase not found in this project.";
  }
  return null;
}

// v162 (F-11): a task's optional stakeholder owner -- the role or named
// stakeholder the work belongs to, via the stakeholder_id column that has
// existed since the init migration -- must be a live stakeholder of the
// same project, the same rule validatePhase applies to phases. Until now
// the column was accepted unvalidated (and the UI never set it at all).
async function validateStakeholder(database: ReturnType<typeof db>, stakeholderId: string, projectId: string): Promise<string | null> {
  const [stakeholder] = await database.sql`
    SELECT project_id FROM stakeholders WHERE id = ${stakeholderId} AND deleted_at IS NULL
  `;
  if (!stakeholder || stakeholder.project_id !== projectId) {
    return "Stakeholder not found in this project.";
  }
  return null;
}

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  const database = db();

  // v219: a paused (read-only) workspace can view and export, never write.
  if (req.method !== "GET" && !(await canWrite(database, userId))) {
    return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  }
  const url = new URL(req.url);

  if (req.method === "GET") {
    const projectId = url.searchParams.get("projectId");
    if (!projectId) return json({ error: "projectId required" }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });

    const tasks = await database.sql`
      SELECT id, title, description, status, owner_name, owner_user_id, start_date, due_date, stakeholder_id, parent_task_id, roadmap_item_id, priority, effort_hours::float8 AS effort_hours, created_at, updated_at,
        (SELECT count(*)::int FROM task_task_links WHERE task_id = tasks.id) AS depends_on_count,
        (SELECT count(*)::int FROM task_task_links WHERE depends_on_task_id = tasks.id) AS blocks_count
      FROM tasks WHERE project_id = ${projectId} AND deleted_at IS NULL
      ORDER BY
        CASE status WHEN 'blocked' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'not_started' THEN 2 ELSE 3 END,
        due_date NULLS LAST
    `;
    return json({ tasks });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null) as any;
    const projectId = body?.projectId;
    const title = (body?.title || "").trim();
    if (!projectId || !title) return json({ error: "projectId and title are required." }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }
    if (body?.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }

    if (body?.priority && !VALID_PRIORITIES.includes(body.priority)) {
      return json({ error: "Invalid priority." }, { status: 400 });
    }
    const effortHours = body?.effortHours ?? null;
    const postEffortError = effortError(effortHours);
    if (postEffortError) return json({ error: postEffortError }, { status: 400 });

    const parentTaskId = body?.parentTaskId || null;
    if (parentTaskId) {
      const [parent] = await database.sql`SELECT project_id FROM tasks WHERE id = ${parentTaskId}`;
      if (!parent || parent.project_id !== projectId) {
        return json({ error: "Parent task not found in this project." }, { status: 400 });
      }
    }

    const phaseId = body?.phaseId || null;
    if (phaseId) {
      const phaseError = await validatePhase(database, phaseId, projectId);
      if (phaseError) return json({ error: phaseError }, { status: 400 });
    }

    const stakeholderId = body?.stakeholderId || null;
    if (stakeholderId) {
      const stakeholderError = await validateStakeholder(database, stakeholderId, projectId);
      if (stakeholderError) return json({ error: stakeholderError }, { status: 400 });
    }

    const status = VALID_STATUSES.includes(body?.status) ? body.status : "not_started";

    // R6 (§2.5): the picker may name a real person. ownerUserId is
    // validated against the project's workspace; the display name is
    // dual-written into owner_name so every text-era surface (and a
    // rollback to legacy) still reads the same name.
    let ownerUserId: string | null = null;
    let ownerName: string | null = body?.ownerName || null;
    if (typeof body?.ownerUserId === "string" && body.ownerUserId) {
      const person = await resolvePickerOwner(database, projectId, body.ownerUserId);
      if (!person) {
        return json({ error: "That person isn't a member of this project's workspace." }, { status: 400 });
      }
      ownerUserId = person.id;
      ownerName = displayNameOf(person);
    }

    const [task] = await database.sql`
      INSERT INTO tasks (project_id, title, description, owner_name, owner_user_id, start_date, due_date, stakeholder_id, parent_task_id, roadmap_item_id, status, priority, effort_hours)
      VALUES (${projectId}, ${title}, ${body?.description || null}, ${ownerName}, ${ownerUserId}, ${body?.startDate || null}, ${body?.dueDate || null}, ${stakeholderId}, ${parentTaskId}, ${phaseId}, ${status}, ${body?.priority || null}, ${effortHours})
      RETURNING id, title, description, status, owner_name, owner_user_id, start_date, due_date, stakeholder_id, parent_task_id, roadmap_item_id, priority, effort_hours::float8 AS effort_hours, created_at, updated_at
    `;
    await logActivity(database, { projectId, entityType: "task", entityId: task.id, entityTitle: task.title, action: "created" });
    return json({ task }, { status: 201 });
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT * FROM tasks WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    // Five roles: a Team member may change the status, notes and hours of
    // their own task; any other change needs a Project manager.
    {
      const action = body.restore ? "edit_plan" : taskChangeAction(userId, { owner_user_id: (existing.owner_user_id as string | null) ?? null }, Object.keys(body));
      const refused = await refuseUnlessRole(userId, existing.project_id, action);
      if (refused) return refused;
    }

    if (body.restore) {
      // Wave 2 (M4): restore brings back what the delete took -- the task
      // plus exactly the descendants deleted with it. One delete stamps a
      // single transaction timestamp on the whole subtree, so the rows to
      // revive are the subtree rows whose deleted_at equals this task's
      // own. A sub-task deleted individually earlier carries an earlier
      // timestamp and stays in Trash. The comparison happens in SQL (the
      // subquery reads this task's stored deleted_at) so no timestamp ever
      // round-trips through JS, where it would lose precision. The CTE
      // walks the whole subtree regardless of state, like the delete's;
      // the timestamp filter picks the rows. Restoring a live task matches
      // nothing (its deleted_at is NULL, and NULL never equals NULL here).
      await database.sql`
        UPDATE tasks SET deleted_at = NULL
        WHERE id IN (
          WITH RECURSIVE d AS (
            SELECT id, deleted_at FROM tasks WHERE id = ${id}
            UNION ALL
            SELECT t.id, t.deleted_at FROM tasks t JOIN d ON t.parent_task_id = d.id
          )
          SELECT id FROM d
          WHERE d.deleted_at = (SELECT t0.deleted_at FROM tasks t0 WHERE t0.id = ${id})
        )
      `;
      await logActivity(database, { projectId: existing.project_id, entityType: "task", entityId: id, entityTitle: existing.title, action: "restored" });
      return json({ ok: true });
    }

    if (body.status && !VALID_STATUSES.includes(body.status)) {
      return json({ error: "Invalid status." }, { status: 400 });
    }

    // priority is set-or-clear like phaseId: a value sets it, an explicit null
    // clears it, and leaving the key out changes nothing.
    const hasPriority = "priority" in body;
    const nextPriority: string | null = hasPriority ? (body.priority || null) : null;
    if (hasPriority && nextPriority && !VALID_PRIORITIES.includes(nextPriority)) {
      return json({ error: "Invalid priority." }, { status: 400 });
    }

    // effortHours (redesign) is set-or-clear like priority: a number of
    // hours sets it, an explicit null clears it ("not estimated"), and
    // leaving the key out changes nothing. 0 is a real estimate, not a clear.
    const hasEffort = "effortHours" in body;
    const nextEffort: number | null = hasEffort ? (body.effortHours ?? null) : null;
    const patchEffortError = hasEffort ? effortError(nextEffort) : null;
    if (patchEffortError) return json({ error: patchEffortError }, { status: 400 });

    // Wave 2 (M5): start_date, due_date, owner_name, description and
    // parent_task_id join phase/stakeholder/priority in the set-or-clear
    // family (v162): a value sets the field, an explicit null clears it,
    // and leaving the key out changes nothing. The COALESCE these fields
    // used before made null mean "keep", so a date or owner, once set,
    // could never be removed -- and a task could never be un-parented.
    const hasStartDate = "startDate" in body;
    const nextStartDate: string | null = hasStartDate ? (body.startDate || null) : null;
    const hasDueDate = "dueDate" in body;
    const nextDueDate: string | null = hasDueDate ? (body.dueDate || null) : null;
    const hasOwnerName = "ownerName" in body;
    const nextOwnerName: string | null = hasOwnerName ? (body.ownerName || null) : null;
    const hasDescription = "description" in body;
    const nextDescription: string | null = hasDescription ? (body.description || null) : null;
    const hasParent = "parentTaskId" in body;
    const nextParentId: string | null = hasParent ? (body.parentTaskId || null) : null;

    if (nextParentId) {
      if (nextParentId === id) {
        return json({ error: "A task can't be its own sub-task." }, { status: 400 });
      }
      const [parent] = await database.sql`SELECT project_id FROM tasks WHERE id = ${nextParentId}`;
      if (!parent || parent.project_id !== existing.project_id) {
        return json({ error: "Parent task not found in this project." }, { status: 400 });
      }
      // Cycle guard: the proposed new parent can't be a descendant of this task.
      // Algorithm (findDescendantIds) is unit tested in lib/__tests__/taskTree.test.ts.
      const allTasks = await database.sql`
        SELECT id, parent_task_id FROM tasks WHERE project_id = ${existing.project_id} AND deleted_at IS NULL
      ` as unknown as { id: string; parent_task_id: string | null }[];
      if (findDescendantIds(allTasks, id).has(nextParentId)) {
        return json({ error: "Can't move a task under one of its own sub-tasks." }, { status: 400 });
      }
    }

    // phaseId is set-or-clear: a string links the task to that phase, an
    // explicit null unlinks it, and leaving the key out changes nothing (the
    // COALESCE pattern used by the other fields can't express "clear").
    const hasPhase = "phaseId" in body;
    const nextPhaseId: string | null = hasPhase ? (body.phaseId || null) : null;
    if (hasPhase && nextPhaseId) {
      const phaseError = await validatePhase(database, nextPhaseId, existing.project_id);
      if (phaseError) return json({ error: phaseError }, { status: 400 });
    }

    // stakeholderId (v162, F-11) is set-or-clear exactly like phaseId: a
    // string assigns the task to that stakeholder or role, an explicit
    // null unassigns it, and leaving the key out changes nothing. Before
    // v162 the PATCH ignored the key entirely, so the link could never be
    // changed after creation.
    const hasStakeholder = "stakeholderId" in body;
    const nextStakeholderId: string | null = hasStakeholder ? (body.stakeholderId || null) : null;
    if (hasStakeholder && nextStakeholderId) {
      const stakeholderError = await validateStakeholder(database, nextStakeholderId, existing.project_id);
      if (stakeholderError) return json({ error: stakeholderError }, { status: 400 });
    }

    // R6 (§2.5): ownerUserId joins the set-or-clear family, with the
    // picker's dual-write rules:
    //  · a person pick sets owner_user_id AND dual-writes owner_name to
    //    their current display name (it wins over any ownerName sent
    //    alongside);
    //  · ownerUserId: null (Unassigned) clears the link, and clears the
    //    name too unless ownerName is also sent;
    //  · a text-only ownerName write supersedes any existing link —
    //    "Someone else…" is recorded by name only, so the link clears.
    const hasOwnerUser = "ownerUserId" in body;
    const nextOwnerUserId: string | null = hasOwnerUser ? (body.ownerUserId || null) : null;
    let dualWrittenName: string | null = null;
    if (hasOwnerUser && nextOwnerUserId) {
      const person = await resolvePickerOwner(database, existing.project_id, nextOwnerUserId);
      if (!person) {
        return json({ error: "That person isn't a member of this project's workspace." }, { status: 400 });
      }
      dualWrittenName = displayNameOf(person);
    }
    const hasEffectiveOwner = hasOwnerName || hasOwnerUser;
    const effectiveOwnerName: string | null = nextOwnerUserId
      ? dualWrittenName
      : hasOwnerName
        ? nextOwnerName
        : null;
    const effectiveOwnerUserId: string | null = nextOwnerUserId;

    const [task] = await database.sql`
      UPDATE tasks SET
        title = COALESCE(${body.title ?? null}, title),
        description = CASE WHEN ${hasDescription} THEN ${nextDescription} ELSE description END,
        status = COALESCE(${body.status ?? null}, status),
        owner_name = CASE WHEN ${hasEffectiveOwner} THEN ${effectiveOwnerName} ELSE owner_name END,
        owner_user_id = CASE WHEN ${hasEffectiveOwner} THEN ${effectiveOwnerUserId}::uuid ELSE owner_user_id END,
        start_date = CASE WHEN ${hasStartDate} THEN ${nextStartDate} ELSE start_date END,
        due_date = CASE WHEN ${hasDueDate} THEN ${nextDueDate} ELSE due_date END,
        parent_task_id = CASE WHEN ${hasParent} THEN ${nextParentId}::uuid ELSE parent_task_id END,
        roadmap_item_id = CASE WHEN ${hasPhase} THEN ${nextPhaseId}::uuid ELSE roadmap_item_id END,
        stakeholder_id = CASE WHEN ${hasStakeholder} THEN ${nextStakeholderId}::uuid ELSE stakeholder_id END,
        priority = CASE WHEN ${hasPriority} THEN ${nextPriority}::text ELSE priority END,
        effort_hours = CASE WHEN ${hasEffort} THEN ${nextEffort}::numeric ELSE effort_hours END,
        updated_at = now()
      WHERE id = ${id}
      RETURNING id, title, description, status, owner_name, owner_user_id, start_date, due_date, stakeholder_id, parent_task_id, roadmap_item_id, priority, effort_hours::float8 AS effort_hours, created_at, updated_at
    `;

    const summary = diffSummary(existing, {
      title: body.title, status: body.status,
      owner_name: hasEffectiveOwner ? effectiveOwnerName : undefined,
      start_date: hasStartDate ? nextStartDate : undefined,
      due_date: hasDueDate ? nextDueDate : undefined,
      description: hasDescription ? nextDescription : undefined,
      priority: hasPriority ? nextPriority : undefined,
      effort_hours: hasEffort ? nextEffort : undefined,
    }, TASK_FIELDS);
    await logActivity(database, { projectId: existing.project_id, entityType: "task", entityId: id, entityTitle: task.title, action: "updated", summary });

    // v163, Egg 10 (Century): the completion that takes a project to
    // exactly 100 done tasks earns one quiet Feed entry, written as a
    // project activity row (a task row would be filtered out of the Feed
    // as a duplicate of the derived task branch). The count is live
    // tasks currently done, so un-completing and re-completing the 100th
    // task would write the entry again -- the moment genuinely recurs.
    if (existing.status !== "done" && task.status === "done") {
      const [count] = await database.sql`
        SELECT count(*)::int AS n FROM tasks
        WHERE project_id = ${existing.project_id} AND status = 'done' AND deleted_at IS NULL
      `;
      if (count?.n === CENTURY_COUNT) {
        const [project] = await database.sql`SELECT name FROM projects WHERE id = ${existing.project_id}`;
        await logActivity(database, { projectId: existing.project_id, entityType: "project", entityId: existing.project_id, entityTitle: project?.name ?? null, action: "updated", summary: CENTURY_SUMMARY });
      }
    }

    return json({ task });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, title FROM tasks WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    // Cascade: deleting a task hides its whole sub-tree, not just the one row.
    // This recursive CTE implements the same "walk down from id" contract as
    // findDescendantIds (lib/taskTree.ts, unit tested), kept as raw SQL here
    // since it's a single proven bulk UPDATE rather than a row-by-row loop.
    // Wave 2 (M4): only rows not already deleted are stamped. A sub-task
    // deleted individually earlier keeps its own earlier timestamp, which
    // is what lets restore tell "deleted with this parent" apart from
    // "deleted on its own, before" (see the restore branch in PATCH).
    await database.sql`
      UPDATE tasks SET deleted_at = now()
      WHERE deleted_at IS NULL AND (id = ${id} OR id IN (
        WITH RECURSIVE d AS (
          SELECT id FROM tasks WHERE parent_task_id = ${id}
          UNION ALL
          SELECT t.id FROM tasks t JOIN d ON t.parent_task_id = d.id
        )
        SELECT id FROM d
      ))
    `;
    await logActivity(database, { projectId: existing.project_id, entityType: "task", entityId: id, entityTitle: existing.title, action: "deleted" });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/tasks" };
