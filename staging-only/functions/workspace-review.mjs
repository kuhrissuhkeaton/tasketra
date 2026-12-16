import { getDatabase } from '@netlify/database'

const origin = 'https://staging--tasketra-staging.netlify.app'
const projectNames = new Map([
  ['sample', 'Clinic construction'],
  ['customer-portal', 'Customer portal'],
  ['leadership-summit', 'Leadership summit'],
])
const stages = new Set(['not_started', 'in_progress', 'blocked', 'done'])
const closureKeys = new Set([
  'finalLessons', 'openItemsResolved', 'budgetReconciled', 'stakeholderSignoff', 'documentsArchived',
])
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
    status: value => stages.has(value),
    description: value => value === null || (typeof value === 'string' && value.length <= 10000),
    owner_name: value => value === null || (typeof value === 'string' && value.length <= 200),
    owner_user_id: value => value === null || value === 'sample-alex',
    due_date: validDate,
    start_date: validDate,
    effort_hours: value => value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10000),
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
    if (body.length > 12000) return response(null, 413)
    try { action = JSON.parse(body) } catch { return response(null, 400) }
    if (!action || typeof action !== 'object') return response(null, 400)
  }

  try {
    const db = database ??= getDatabase()
    if (!action && new URL(request.url).searchParams.get('area') === 'closure') {
      return response(await db.sql`SELECT * FROM review_project_closure ORDER BY project_id`)
    }
    if (!action) {
      return response(await db.sql`SELECT * FROM review_home_tasks ORDER BY id`)
    }

    if (['closure-status', 'closure-notes', 'closure-checklist', 'closure-lesson'].includes(action.type)) {
      if (!projectNames.has(action.projectId)) return response(null, 400)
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
        WHERE completed OR details ? 'status'`
      return response({ ok: true })
    }

    if (action.type === 'create') {
      if (typeof action.title !== 'string' || !action.title.trim() || action.title.length > 300 || !projectNames.has(action.projectId)) {
        return response(null, 400)
      }
      const details = JSON.stringify({ due_date: null, owner_name: null, owner_user_id: null })
      const rows = await db.sql`INSERT INTO review_home_tasks (title, project_name, day_offset, details)
        VALUES (${action.title.trim()}, ${projectNames.get(action.projectId)}, 0, ${details}::jsonb) RETURNING *`
      return response(rows[0], 201)
    }

    if (action.type === 'update') {
      if (typeof action.id !== 'string' || !/^[1-9]\d{0,9}$/.test(action.id) ||
          Number(action.id) > 2147483647 || !validPatch(action.patch)) return response(null, 400)
      const patch = JSON.stringify(action.patch)
      const completed = action.patch.status === undefined ? null : action.patch.status === 'done'
      const rows = await db.sql`UPDATE review_home_tasks
        SET details=details || ${patch}::jsonb,
            completed=COALESCE(${completed}::boolean, completed),
            updated_at=now()
        WHERE id=${Number(action.id)} RETURNING *`
      return rows.length ? response(rows[0]) : response(null, 404)
    }

    return response(null, 400)
  } catch (error) {
    console.error('Review database unavailable', error?.code || error?.name)
    return response(null, 503)
  }
}
