import { getDatabase } from '@netlify/database'

const origin = 'https://staging--tasketra-staging.netlify.app'
const fixtureProjects = new Set(['sample', 'customer-portal', 'leadership-summit'])
const validProject = id => fixtureProjects.has(id) || validRegisterId(id)
const validTaskId = id => typeof id === 'string' && /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 2147483647
const roadmapKinds = new Set(['phase', 'milestone', 'release', 'event', 'note'])
const priorProjectStage = new Map([['plan', 'initiate'], ['execute', 'plan'], ['close', 'execute']])
const stages = new Set(['not_started', 'in_progress', 'blocked', 'done'])
const closureKeys = new Set([
  'finalLessons', 'openItemsResolved', 'budgetReconciled', 'stakeholderSignoff', 'documentsArchived',
])
const charterFields = new Set([
  'purpose', 'objectives', 'scope_in', 'scope_out', 'sponsor', 'budget', 'timeline',
  'success', 'pm_authority', 'risks', 'exit_criteria',
])
const levels = new Set(['low', 'medium', 'high'])
const shortText = value => typeof value === 'string' && !!value.trim() && value.length <= 500
const nullableText = value => value === null || (typeof value === 'string' && value.length <= 5000)
const validOwner = value => value === null || (typeof value === 'string' && value.length <= 200)
const oneOf = (...choices) => value => choices.includes(value)
const registerFields = {
  risks: {
    title: shortText, probability: value => levels.has(value), impact: value => levels.has(value),
    owner_name: validOwner, mitigation: nullableText, status: oneOf('open', 'monitoring', 'resolved'),
  },
  issues: {
    title: shortText, severity: oneOf('low', 'medium', 'high', 'critical'),
    owner_name: validOwner, status: oneOf('open', 'in_progress', 'resolved'),
  },
  assumptions: {
    statement: shortText, status: oneOf('unconfirmed', 'confirmed', 'invalidated'),
    owner_name: validOwner, check_by: validDate,
  },
  dependencies: {
    title: shortText, direction: oneOf('internal', 'external'), status: oneOf('blocked', 'in_progress', 'resolved'),
    owner_name: validOwner, description: nullableText, needed_by: validDate,
  },
}

function validRegisterPatch(kind, patch) {
  if (!Object.hasOwn(registerFields, kind) || !patch || typeof patch !== 'object' || Array.isArray(patch)) return false
  const fields = registerFields[kind]
  const entries = Object.entries(patch)
  return entries.length > 0 && entries.every(([key, value]) => Object.hasOwn(fields, key) && fields[key](value))
}

const validRegisterId = value => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
const meetingTypes = new Set(['kickoff', 'status', 'steering', 'retro', 'ccb_review', 'other'])
const textOrNull = (value, limit) => value === null || (typeof value === 'string' && value.length <= limit)
const validActionId = value => typeof value === 'string' && /^[a-z0-9-]{1,80}$/i.test(value)
const validMeetingActions = value => Array.isArray(value) && value.length <= 100 &&
  value.every(item => item && validActionId(item.id) && textWithin(item.text, 300) &&
    typeof item.done === 'boolean' && (item.taskId == null || /^[1-9]\d{0,9}$/.test(item.taskId))) &&
  new Set(value.map(item => item.id)).size === value.length
const textWithin = (value, limit) => typeof value === 'string' && !!value.trim() && value.length <= limit
const meetingFields = {
  title: value => textWithin(value, 200),
  meeting_type: value => meetingTypes.has(value),
  meeting_date: validDate,
  attendees: value => textOrNull(value, 1000),
  notes: value => textOrNull(value, 20000),
  action_items: validMeetingActions,
}
function validMeetingPatch(patch) {
  return patch && typeof patch === 'object' && !Array.isArray(patch) &&
    Object.entries(patch).every(([key, value]) => Object.hasOwn(meetingFields, key) && meetingFields[key](value))
}
const sampleOwners = new Map([['sample-alex', 'Alex Morgan'], ['sample-jordan', 'Jordan Lee']])
let database

function response(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

function validDate(value) {
  if (value === null) return true
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return false
  const checks = {
    title: value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 300,
    status: value => stages.has(value),
    description: value => value === null || (typeof value === 'string' && value.length <= 10000),
    owner_name: value => value === null || (typeof value === 'string' && value.length <= 200),
    owner_user_id: value => value === null || sampleOwners.has(value),
    due_date: validDate,
    start_date: validDate,
    priority: value => value === null || levels.has(value),
    effort_hours: value => value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10000),
    roadmap_item_id: value => value === null || (typeof value === 'string' && /^[a-z0-9-]{1,90}$/i.test(value)),
  }
  const entries = Object.entries(patch)
  return entries.length > 0 && entries.every(([key, value]) => Object.hasOwn(checks, key) && checks[key](value))
}

export default async function review(request, context) {
  if (context.site.name !== 'tasketra-staging' || new URL(request.url).origin !== origin) return response(null, 404)
  if (!['GET', 'POST'].includes(request.method)) return response(null, 405)
  let action
  if (request.method === 'POST') {
    if (request.headers.get('origin') !== origin || request.headers.get('content-type') !== 'application/json') return response(null, 403)
    const body = await request.text()
    if (body.length > 60000) return response(null, 413)
    try { action = JSON.parse(body) } catch { return response(null, 400) }
    if (!action || typeof action !== 'object') return response(null, 400)
  }

  try {
    const db = database ??= getDatabase()
    const area = new URL(request.url).searchParams.get('area')
    if (!action && area === 'task-dependencies') {
      const projectId = new URL(request.url).searchParams.get('project')
      if (!validProject(projectId)) return response(null, 404)
      return response(await db.sql`SELECT link.id::text, waiting.id::text AS task_id, prerequisite.id::text AS depends_on_task_id,
          waiting.title AS task_title, prerequisite.title AS depends_on_title
        FROM review_task_dependencies link
        JOIN review_home_tasks waiting ON waiting.id=link.task_id AND waiting.deleted_at IS NULL
        JOIN review_home_tasks prerequisite ON prerequisite.id=link.depends_on_task_id AND prerequisite.deleted_at IS NULL
        WHERE link.project_id=${projectId} ORDER BY waiting.id, prerequisite.id`)
    }
    if (!action && area === 'trash') {
      const projectId = new URL(request.url).searchParams.get('project')
      if (!validProject(projectId)) return response(null, 404)
      return response(await db.sql`SELECT 'task' AS entity_type, id::text AS id, title, deleted_at
        FROM review_home_tasks WHERE project_id=${projectId} AND in_project_trash AND deleted_at IS NOT NULL
        ORDER BY deleted_at DESC`)
    }
    if (!action && area === 'status') {
      const projectId = new URL(request.url).searchParams.get('project')
      if (!validProject(projectId)) return response(null, 404)
      return response(await db.sql`SELECT id::text AS id, body, health, kind, created_at
        FROM review_project_status_updates WHERE project_id=${projectId}
        ORDER BY created_at DESC, id DESC LIMIT 100`)
    }
    if (!action && area === 'meetings') {
      const projectId = new URL(request.url).searchParams.get('project')
      if (!validProject(projectId)) return response(null, 404)
      return response(await db.sql`SELECT * FROM review_project_meetings WHERE project_id=${projectId} AND NOT removed ORDER BY created_at DESC`)
    }
    if (!action && area === 'register') {
      return response(await db.sql`SELECT * FROM review_project_register WHERE NOT removed ORDER BY created_at, id`)
    }
    if (!action && area === 'closure') {
      return response(await db.sql`SELECT * FROM review_project_closure ORDER BY project_id`)
    }
    if (!action) {
      return response(await db.sql`SELECT * FROM review_home_tasks WHERE deleted_at IS NULL ORDER BY id`)
    }

    if (action.type === 'meeting-add') {
      const { projectId, patch } = action
      if (!validProject(projectId) || !validMeetingPatch(patch) || !Object.hasOwn(patch, 'title') || !Object.hasOwn(patch, 'meeting_type')) return response(null, 400)
      const details = JSON.stringify({ action_items: [], ...patch })
      const rows = await db.sql`INSERT INTO review_project_meetings (project_id,details)
        VALUES (${projectId},${details}::jsonb) RETURNING *`
      return response(rows[0], 201)
    }

    if (action.type === 'meeting-edit') {
      if (!validRegisterId(action.id) || !validMeetingPatch(action.patch)) return response(null, 400)
      // Keep task links written by a conversion while a meeting tab was open.
      const details = JSON.stringify(action.patch)
      const rows = await db.sql`UPDATE review_project_meetings
        SET details=CASE WHEN ${details}::jsonb ? 'action_items' THEN
          jsonb_set(details || ${details}::jsonb, '{action_items}', COALESCE((
            SELECT jsonb_agg(incoming.item || CASE WHEN previous.item ? 'taskId'
              THEN jsonb_build_object('taskId', previous.item->'taskId') ELSE '{}'::jsonb END ORDER BY incoming.ord)
            FROM jsonb_array_elements(${details}::jsonb->'action_items') WITH ORDINALITY AS incoming(item,ord)
            LEFT JOIN LATERAL (
              SELECT item FROM jsonb_array_elements(details->'action_items') AS previous(item)
              WHERE previous.item->>'id'=incoming.item->>'id'
            ) AS previous ON true
          ), '[]'::jsonb)) ELSE details || ${details}::jsonb END, updated_at=now()
        WHERE id=${action.id}::uuid AND NOT removed RETURNING *`
      return rows.length ? response(rows[0]) : response(null, 404)
    }

    if (action.type === 'meeting-visibility') {
      if (!validRegisterId(action.id) || typeof action.removed !== 'boolean') return response(null, 400)
      const rows = await db.sql`UPDATE review_project_meetings SET removed=${action.removed}, updated_at=now()
        WHERE id=${action.id}::uuid RETURNING id`
      return rows.length ? response({ ok: true }) : response(null, 404)
    }

    if (action.type === 'meeting-task') {
      const { meetingId, projectId, actionId, ownerId, ownerName, dueDate } = action
      if (!validRegisterId(meetingId) || !validProject(projectId) || !validActionId(actionId)
          || !validDate(dueDate) || (ownerId !== null && !sampleOwners.has(ownerId))
          || (ownerId === null ? ownerName !== null : ownerName !== sampleOwners.get(ownerId))) return response(null, 400)
      const taskDetails = JSON.stringify({ due_date: dueDate, owner_name: ownerName, owner_user_id: ownerId })
      const rows = await db.sql`WITH meeting AS MATERIALIZED (
          SELECT id,details FROM review_project_meetings WHERE id=${meetingId}::uuid AND project_id=${projectId} AND NOT removed FOR UPDATE
        ), picked AS (
          SELECT item, ord FROM meeting CROSS JOIN LATERAL jsonb_array_elements(meeting.details->'action_items') WITH ORDINALITY AS actions(item,ord)
          WHERE item->>'id'=${actionId} AND item->>'taskId' IS NULL AND item->>'done'='false'
        ), inserted AS (
          INSERT INTO review_home_tasks (project_id,title,project_name,day_offset,details)
          SELECT project.project_id,picked.item->>'text',project.project_name,0,${taskDetails}::jsonb
          FROM picked CROSS JOIN review_project_closure project WHERE project.project_id=${projectId} RETURNING id
        )
        UPDATE review_project_meetings AS target
        SET details=jsonb_set(target.details,ARRAY['action_items',(picked.ord - 1)::text,'taskId'],to_jsonb(inserted.id::text)), updated_at=now()
        FROM meeting,picked,inserted
        WHERE target.id=meeting.id
        RETURNING inserted.id::text AS task_id`
      return rows.length ? response(rows[0], 201) : response(null, 409)
    }

    if (action.type === 'undo-meeting-task') {
      const { meetingId, actionId, taskId } = action
      if (!validRegisterId(meetingId) || !validActionId(actionId) || typeof taskId !== 'string' ||
          !/^[1-9]\d{0,9}$/.test(taskId) || Number(taskId) > 2147483647) return response(null, 400)
      const rows = await db.sql`WITH meeting AS MATERIALIZED (
          SELECT id,details FROM review_project_meetings WHERE id=${meetingId}::uuid AND NOT removed FOR UPDATE
        ), picked AS (
          SELECT ord FROM meeting CROSS JOIN LATERAL jsonb_array_elements(meeting.details->'action_items') WITH ORDINALITY AS actions(item,ord)
          WHERE item->>'id'=${actionId} AND item->>'taskId'=${taskId}
        ), unlinked AS (
          UPDATE review_project_meetings AS target
          SET details=target.details #- ARRAY['action_items',(picked.ord - 1)::text,'taskId'], updated_at=now()
          FROM meeting,picked WHERE target.id=meeting.id RETURNING target.id
        )
        UPDATE review_home_tasks SET deleted_at=now()
        WHERE id=${Number(taskId)} AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM unlinked) RETURNING id`
      return rows.length ? response({ ok: true }) : response(null, 409)
    }

    if (action.type === 'meeting-decision') {
      const { meetingId, projectId, sentence } = action
      if (!validRegisterId(meetingId) || !validProject(projectId) || !textWithin(sentence, 300)) return response(null, 400)
      const details = JSON.stringify({ title: sentence.trim(), status: 'resolved', responder_name: 'Alex Morgan', outcome_confirmed_at: new Date().toISOString() })
      const rows = await db.sql`INSERT INTO review_project_register (project_id,kind,details)
        SELECT project_id,'decisions',${details}::jsonb || jsonb_build_object('meeting',jsonb_build_object('id',id,'title',details->>'title','date',details->>'meeting_date'))
        FROM review_project_meetings WHERE id=${meetingId}::uuid AND project_id=${projectId} AND NOT removed RETURNING *`
      return rows.length ? response(rows[0], 201) : response(null, 404)
    }

    if (action.type === 'remove-meeting-decision') {
      if (!validRegisterId(action.id)) return response(null, 400)
      const rows = await db.sql`UPDATE review_project_register SET removed=true, updated_at=now()
        WHERE id=${action.id}::uuid AND kind='decisions' AND details ? 'meeting' RETURNING id`
      return rows.length ? response({ ok: true }) : response(null, 404)
    }

    if (action.type === 'register-add') {
      if (!validProject(action.projectId) || !validRegisterPatch(action.kind, action.patch)
          || !shortText(action.kind === 'assumptions' ? action.patch.statement : action.patch.title)) return response(null, 400)
      const rows = await db.sql`INSERT INTO review_project_register (project_id,kind,details)
        VALUES (${action.projectId},${action.kind},${JSON.stringify(action.patch)}::jsonb) RETURNING *`
      return response(rows[0], 201)
    }
    if (action.type === 'register-edit') {
      if (!validRegisterId(action.id) || !validRegisterPatch(action.kind, action.patch)) return response(null, 400)
      const rows = await db.sql`UPDATE review_project_register SET details=details || ${JSON.stringify(action.patch)}::jsonb, updated_at=now()
        WHERE id=${action.id}::uuid AND kind=${action.kind} AND NOT removed RETURNING *`
      return rows.length ? response(rows[0]) : response(null, 404)
    }
    if (action.type === 'dependency-visibility') {
      if (!validRegisterId(action.id) || typeof action.removed !== 'boolean') return response(null, 400)
      const rows = await db.sql`UPDATE review_project_register SET removed=${action.removed}, updated_at=now()
        WHERE id=${action.id}::uuid AND kind='dependencies' RETURNING id`
      return rows.length ? response({ ok: true }) : response(null, 404)
    }
    if (action.type === 'decision-add') {
      const { projectId, title, context, options, deadline = null } = action
      if (!validProject(projectId) || !shortText(title) || title.trim().length > 200
          || !nullableText(context) || (context?.length ?? 0) > 2000 || !validDate(deadline)
          || !Array.isArray(options) || options.length < 2 || options.length > 20
          || options.some(option => !shortText(option))
          || new Set(options.map(option => option.trim())).size !== options.length) return response(null, 400)
      const details = { title: title.trim(), context: context?.trim() || null, options: options.map(option => option.trim()),
        deadline, status: 'open' }
      const rows = await db.sql`INSERT INTO review_project_register (project_id,kind,details)
        SELECT project_id,'decisions',${JSON.stringify(details)}::jsonb
        FROM review_project_closure WHERE project_id=${projectId} AND closed_at IS NULL RETURNING *`
      return rows.length ? response(rows[0], 201) : response(null, 409)
    }

    if (action.type === 'decision-outcome') {
      if (!validRegisterId(action.id) || (action.choice !== null && !shortText(action.choice))) return response(null, 400)
      let meeting = null
      if (action.meetingId != null) {
        if (!validRegisterId(action.meetingId)) return response(null, 400)
        const rows = await db.sql`SELECT m.id,m.details->>'title' AS title,m.details->>'meeting_date' AS date
          FROM review_project_meetings m JOIN review_project_register r ON r.project_id=m.project_id
          WHERE m.id=${action.meetingId}::uuid AND r.id=${action.id}::uuid AND NOT m.removed`
        if (!rows.length) return response(null, 404)
        meeting = rows[0]
      }
      const patch = action.choice === null ? { status: 'open', chosen_option: null, outcome_confirmed_at: null, responder_name: null, meeting: null }
        : { status: 'resolved', chosen_option: action.choice, outcome_confirmed_at: new Date().toISOString(), responder_name: 'Alex Morgan', ...(meeting ? { meeting } : {}) }
      const rows = await db.sql`UPDATE review_project_register SET details=details || ${JSON.stringify(patch)}::jsonb, updated_at=now()
        WHERE id=${action.id}::uuid AND kind='decisions' AND NOT removed
          AND (${action.choice}::text IS NULL OR details->'options' ? ${action.choice}::text) RETURNING id`
      return rows.length ? response({ ok: true }) : response(null, 404)
    }

    if (action.type === 'project-advance') {
      const { projectId, stage } = action
      const previous = priorProjectStage.get(stage)
      if (!validProject(projectId) || !previous) return response(null, 400)
      const rows = await db.sql`UPDATE review_project_closure SET start_stage=${stage}
        WHERE project_id=${projectId} AND closed_at IS NULL AND start_stage IN (${previous}, ${stage})
        RETURNING project_id`
      return rows.length ? response({ ok: true }) : response(null, 409)
    }

    if (action.type === 'project-rename') {
      const { projectId, name } = action
      if (!validProject(projectId) || typeof name !== 'string' || !name.trim() || name.trim().length > 200) return response(null, 400)
      const rows = await db.sql`WITH renamed AS (
        UPDATE review_project_closure SET project_name=${name.trim()}
        WHERE project_id=${projectId} AND closed_at IS NULL RETURNING project_id, project_name
      ), tasks AS (
        UPDATE review_home_tasks task SET project_name=renamed.project_name
        FROM renamed WHERE task.project_id=renamed.project_id
      )
      SELECT project_name FROM renamed`
      return rows.length ? response({ name: rows[0].project_name }) : response(null, 409)
    }

    if (action.type === 'status-post') {
      const { projectId, body, health, kind } = action
      if (!validProject(projectId) || typeof body !== 'string' || !body.trim() || body.length > 10000
          || ![null, 'on_track', 'at_risk', 'off_track'].includes(health)
          || !['checkin', 'report'].includes(kind)) return response(null, 400)
      const rows = await db.sql`INSERT INTO review_project_status_updates (project_id, body, health, kind)
        SELECT project_id, ${body.trim()}, ${health}, ${kind} FROM review_project_closure
        WHERE project_id=${projectId} AND closed_at IS NULL RETURNING id::text AS id, body, health, kind, created_at`
      return rows.length ? response({ statusUpdate: rows[0] }, 201) : response(null, 409)
    }

    if (action.type === 'charter-save') {
      const { projectId, charter } = action
      if (!validProject(projectId) || !charter || typeof charter !== 'object' || Array.isArray(charter)) return response(null, 400)
      if (Object.entries(charter).some(([key, value]) =>
        !charterFields.has(key) || typeof value !== 'string' || !value.trim() || value.length > 5000
      )) return response(null, 400)
      const rows = await db.sql`UPDATE review_project_closure SET charter=${JSON.stringify(charter)}::jsonb
        WHERE project_id=${projectId} AND closed_at IS NULL RETURNING charter`
      return rows.length ? response(rows[0]) : response(null, 409)
    }

    if (['closure-status', 'closure-notes', 'closure-checklist', 'closure-lesson'].includes(action.type)) {
      if (!validProject(action.projectId)) return response(null, 400)
      if (action.type === 'closure-status') {
        if (typeof action.closed !== 'boolean') return response(null, 400)
        await db.sql`UPDATE review_project_closure
          SET closed_at=CASE WHEN ${action.closed} THEN COALESCE(closed_at, now()) ELSE NULL END
          WHERE project_id=${action.projectId}`
      } else if (action.type === 'closure-notes') {
        if (typeof action.notes !== 'string' || action.notes.length > 5000) return response(null, 400)
        const rows = await db.sql`UPDATE review_project_closure SET notes=${action.notes}
          WHERE project_id=${action.projectId} AND closed_at IS NULL RETURNING project_id`
        if (!rows.length) return response(null, 409)
      } else if (action.type === 'closure-checklist') {
        if (!action.checklist || typeof action.checklist !== 'object' || Array.isArray(action.checklist)
            || Object.entries(action.checklist).some(([key, value]) => !closureKeys.has(key) || typeof value !== 'boolean')) return response(null, 400)
        const rows = await db.sql`UPDATE review_project_closure SET checklist=checklist || ${JSON.stringify(action.checklist)}::jsonb
          WHERE project_id=${action.projectId} AND closed_at IS NULL RETURNING project_id`
        if (!rows.length) return response(null, 409)
      } else {
        if (typeof action.summary !== 'string' || !action.summary.trim() || action.summary.length > 500) return response(null, 400)
        const rows = await db.sql`UPDATE review_project_closure SET lessons=lessons || jsonb_build_array(${action.summary.trim()}::text)
          WHERE project_id=${action.projectId} AND closed_at IS NULL RETURNING project_id`
        if (!rows.length) return response(null, 409)
      }
      return response({ ok: true })
    }

    if (action.type === 'reset-statuses') {
      await db.sql`UPDATE review_home_tasks
        SET completed=false, details=details - 'status', updated_at=now()
        WHERE deleted_at IS NULL AND (completed OR details ? 'status')`
      return response({ ok: true })
    }

    if (action.type === 'create') {
      if (typeof action.title !== 'string' || !action.title.trim() || action.title.length > 300 || !validProject(action.projectId)) {
        return response(null, 400)
      }
      const { parentTaskId } = action
      if (parentTaskId != null) {
        if (!validTaskId(parentTaskId)) return response(null, 400)
        const stepDetails = JSON.stringify({ due_date: null, owner_name: null, owner_user_id: null, parent_task_id: parentTaskId })
        // A parent with steps cannot be trashed while its checklist is active.
        const steps = await db.sql`WITH parent AS (
          UPDATE review_home_tasks AS task
          SET details=task.details || '{"has_steps":true}'::jsonb
          FROM review_project_closure project
          WHERE task.id=${Number(parentTaskId)} AND task.project_id=${action.projectId}
            AND project.project_id=task.project_id AND project.closed_at IS NULL
            AND task.deleted_at IS NULL AND task.details->>'parent_task_id' IS NULL
          RETURNING project.project_id, project.project_name
        )
        INSERT INTO review_home_tasks (project_id,title,project_name,day_offset,details)
        SELECT project_id,${action.title.trim()},project_name,0,${stepDetails}::jsonb FROM parent
        RETURNING *`
        return steps.length ? response(steps[0], 201) : response(null, 409)
      }

      const details = JSON.stringify({ due_date: null, owner_name: null, owner_user_id: null })
      const rows = await db.sql`INSERT INTO review_home_tasks (project_id,title,project_name,day_offset,details)
        SELECT project_id,${action.title.trim()},project_name,0,${details}::jsonb
        FROM review_project_closure WHERE project_id=${action.projectId} RETURNING *`
      return rows.length ? response(rows[0], 201) : response(null, 404)
    }

    if (action.type === 'roadmap-add' || action.type === 'roadmap-edit') {
      const { type, title, status, startDate = null, endDate = null, description = '' } = action.item ?? {}
      if (!roadmapKinds.has(type) || typeof title !== 'string' || !title.trim() || title.trim().length > 200
          || !stages.has(status) || !validDate(startDate) || !validDate(endDate)
          || (startDate && endDate && startDate > endDate)
          || typeof description !== 'string' || description.length > 4000) return response(null, 400)
      const patch = { type, title: title.trim(), status, start_date: startDate, end_date: endDate,
        description: description.trim() || null, updated_at: new Date().toISOString() }

      if (action.type === 'roadmap-add') {
        if (!validProject(action.projectId)) return response(null, 400)
        const item = { ...patch, id: crypto.randomUUID(), created_at: patch.updated_at, created_by: null, swimlane: '' }
        const rows = await db.sql`UPDATE review_project_closure SET roadmap=roadmap || jsonb_build_array(${JSON.stringify(item)}::jsonb)
          WHERE project_id=${action.projectId} AND closed_at IS NULL RETURNING project_id`
        return rows.length ? response({ item }, 201) : response(null, 409)
      }

      if (typeof action.id !== 'string' || !/^[a-z0-9-]{1,90}$/i.test(action.id)) return response(null, 400)
      const rows = await db.sql`WITH matched AS (
        SELECT project_id, (ord - 1)::integer AS position
        FROM review_project_closure
        CROSS JOIN LATERAL jsonb_array_elements(roadmap) WITH ORDINALITY AS entries(item, ord)
        WHERE item->>'id'=${action.id} AND item->>'type'=${type}
      )
      UPDATE review_project_closure project
      SET roadmap=jsonb_set(project.roadmap, ARRAY[matched.position::text],
        (project.roadmap->matched.position) || ${JSON.stringify(patch)}::jsonb)
      FROM matched
      WHERE project.project_id=matched.project_id AND project.closed_at IS NULL
      RETURNING project.roadmap->matched.position AS item`
      return rows.length ? response(rows[0]) : response(null, 409)
    }

    if (action.type === 'schedule-dates') {
      const { projectId, dates, today } = action
      if (!validProject(projectId) || !today || !validDate(today) || !Array.isArray(dates)
          || dates.length === 0 || dates.length > 300
          || dates.some(item => !item || !validTaskId(item.id)
            || ![item.fromStart, item.fromDue, item.toStart, item.toDue].every(validDate)
            || (item.toStart && item.toDue && item.toStart > item.toDue))
          || new Set(dates.map(item => item.id)).size !== dates.length) return response(null, 400)

      const rows = await db.sql`WITH requested AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(dates)}::jsonb)
        AS changes(id integer, "fromStart" text, "fromDue" text, "toStart" text, "toDue" text)
      ), active_project AS MATERIALIZED (
        SELECT project_id FROM review_project_closure
        WHERE project_id=${projectId} AND closed_at IS NULL FOR UPDATE
      ), locked AS MATERIALIZED (
        SELECT task.id, task.details->>'start_date' AS current_start,
          CASE WHEN task.details ? 'due_date' THEN task.details->>'due_date'
            ELSE to_char(${today}::date + task.day_offset, 'YYYY-MM-DD') END AS current_due,
          requested."fromStart", requested."fromDue", requested."toStart", requested."toDue"
        FROM review_home_tasks task
        JOIN active_project ON active_project.project_id=task.project_id
        JOIN requested ON requested.id=task.id
        WHERE task.deleted_at IS NULL
        ORDER BY task.id FOR UPDATE OF task
      ), applied AS (
        UPDATE review_home_tasks task
        SET details=task.details || jsonb_build_object('start_date', locked."toStart", 'due_date', locked."toDue"),
            updated_at=now()
        FROM locked WHERE task.id=locked.id AND (
          SELECT count(*) FROM locked
          WHERE (current_start IS NOT DISTINCT FROM "fromStart" AND current_due IS NOT DISTINCT FROM "fromDue")
             OR (current_start IS NOT DISTINCT FROM "toStart" AND current_due IS NOT DISTINCT FROM "toDue")
        ) = (SELECT count(*) FROM requested)
        RETURNING task.id
      )
      SELECT count(*)::integer AS count FROM applied`
      return rows[0].count === dates.length ? response({ ok: true }) : response(null, 409)
    }

    if (action.type === 'task-dependency-add') {
      const { projectId, taskId, dependsOnTaskId } = action
      if (!validProject(projectId) || !validTaskId(taskId) || !validTaskId(dependsOnTaskId)) return response(null, 400)
      const rows = await db.sql`SELECT * FROM add_review_task_dependency(${projectId}, ${Number(taskId)}, ${Number(dependsOnTaskId)})`
      return rows.length ? response({ link: rows[0] }, 201) : response(null, 409)
    }

    if (action.type === 'task-dependency-remove') {
      if (!validRegisterId(action.id)) return response(null, 400)
      await db.sql`DELETE FROM review_task_dependencies link USING review_project_closure project
        WHERE link.id=${action.id}::uuid AND project.project_id=link.project_id AND project.closed_at IS NULL`
      return response({ ok: true })
    }

    if (action.type === 'task-trash' || action.type === 'task-restore') {
      if (typeof action.id !== 'string' || !/^[1-9]\d{0,9}$/.test(action.id)
          || Number(action.id) > 2147483647) return response(null, 400)
      const id = Number(action.id)
      const removing = action.type === 'task-trash'
      const rows = await db.sql`UPDATE review_home_tasks AS task
        SET deleted_at=CASE WHEN ${removing} THEN now() ELSE NULL END, in_project_trash=${removing}
        FROM review_project_closure project
        WHERE task.id=${id} AND project.project_id=task.project_id AND project.closed_at IS NULL
          AND (
            (${removing} AND task.deleted_at IS NULL AND NOT (task.details @> '{"has_steps":true}'::jsonb) AND NOT EXISTS (
              SELECT 1 FROM review_home_tasks child
              WHERE child.project_id=task.project_id AND child.deleted_at IS NULL
                AND child.details->>'parent_task_id'=task.id::text
            )) OR (NOT ${removing} AND task.in_project_trash AND task.deleted_at IS NOT NULL)
          )
        RETURNING task.id`
      return rows.length ? response({ ok: true }) : response(null, 409)
    }

    if (action.type === 'update') {
      if (typeof action.id !== 'string' || !/^[1-9]\d{0,9}$/.test(action.id) ||
          Number(action.id) > 2147483647 || !validPatch(action.patch)) return response(null, 400)
      if (Object.hasOwn(action.patch, 'roadmap_item_id')) {
        const phaseId = action.patch.roadmap_item_id
        if (Object.keys(action.patch).length !== 1) return response(null, 400)
        const rows = await db.sql`UPDATE review_home_tasks AS task
          SET details=task.details || ${JSON.stringify(action.patch)}::jsonb, updated_at=now()
          FROM review_project_closure AS project
          WHERE task.id=${Number(action.id)} AND task.deleted_at IS NULL
            AND project.project_id=task.project_id AND project.closed_at IS NULL
            AND (${phaseId}::text IS NULL OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(project.roadmap) AS phase(item)
              WHERE phase.item->>'id'=${phaseId}::text AND phase.item->>'type'='phase'
            ))
          RETURNING task.*`
        return rows.length ? response(rows[0]) : response(null, 409)
      }
      const { title, ...details } = action.patch
      const patch = JSON.stringify(details)
      const completed = action.patch.status === undefined ? null : action.patch.status === 'done'
      const rows = await db.sql`UPDATE review_home_tasks
        SET details=details || ${patch}::jsonb,
            title=COALESCE(${title?.trim() ?? null}::text, title),
            completed=COALESCE(${completed}::boolean, completed),
            updated_at=now()
        WHERE id=${Number(action.id)} AND deleted_at IS NULL RETURNING *`
      return rows.length ? response(rows[0]) : response(null, 404)
    }

    return response(null, 400)
  } catch (error) {
    console.error('Review database unavailable', error?.code || error?.name)
    return response(null, 503)
  }
}
