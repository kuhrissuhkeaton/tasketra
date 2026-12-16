import { getDatabase } from '@netlify/database'

const origin = 'https://staging--tasketra-staging.netlify.app'
const projectIds = new Set(['sample', 'customer-portal', 'leadership-summit'])
const people = new Set(['sample-alex', 'sample-jordan', 'sample-casey'])
const knownFields = new Set(['name', 'description', 'leadUserId', 'addProjectIds', 'removeProjectIds', 'restore'])
let database
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const validId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
const validName = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 120
const validDescription = value => value === null || (typeof value === 'string' && value.length <= 1000)
const validProjects = list => Array.isArray(list) && list.length <= 100 && list.every(id => projectIds.has(id) || validId(id))

async function list(db) {
  const [programs, budgets] = await Promise.all([
    db.sql`SELECT * FROM review_programs WHERE NOT removed ORDER BY created_at, id`,
    db.sql`SELECT b.project_id,b.total::float8,COALESCE(SUM(s.amount),0)::float8 AS spent
      FROM review_project_budget b LEFT JOIN review_budget_spending s ON s.project_id=b.project_id AND s.deleted_at IS NULL
      GROUP BY b.project_id,b.total`,
  ])
  return reply({ programs, budgets })
}

async function save(db, action) {
  if (action.type === 'create') {
    if (action.workspaceId !== 'sample-workspace' || !validName(action.name) || !validDescription(action.description)) return reply(null, 400)
    const rows = await db.sql`INSERT INTO review_programs (name,description)
      VALUES (${action.name.trim()},${action.description?.trim() || null}) RETURNING *`
    return reply(rows[0], 201)
  }
  if (!validId(action.id)) return reply(null, 400)
  if (action.type === 'delete') {
    const rows = await db.sql`UPDATE review_programs SET removed=true WHERE id=${action.id}::uuid RETURNING id`
    return rows.length ? reply({ ok: true }) : reply(null, 404)
  }
  if (action.type !== 'update' || !action.patch || typeof action.patch !== 'object' || Array.isArray(action.patch)) return reply(null, 400)
  const patch = action.patch
  const { name, description, leadUserId, addProjectIds = [], removeProjectIds = [], restore = false } = patch
  if (Object.keys(patch).some(key => !knownFields.has(key)) ||
      (name !== undefined && !validName(name)) ||
      (description !== undefined && !validDescription(description)) ||
      (leadUserId != null && !people.has(leadUserId)) ||
      !validProjects(addProjectIds) || !validProjects(removeProjectIds) ||
      typeof restore !== 'boolean') return reply(null, 400)
  const add = JSON.stringify(addProjectIds)
  const remove = JSON.stringify(removeProjectIds)
  if (addProjectIds.length) {
    const existing = await db.sql`SELECT project_id FROM review_project_closure WHERE ${add}::jsonb ? project_id`
    if (existing.length !== new Set(addProjectIds).size) return reply(null, 400)
  }
  const rows = await db.sql`UPDATE review_programs SET
      name=COALESCE(${name?.trim() ?? null},name),
      description=CASE WHEN ${Object.hasOwn(patch, 'description')} THEN ${description?.trim() || null} ELSE description END,
      lead_id=CASE WHEN ${Object.hasOwn(patch, 'leadUserId')} THEN ${leadUserId ?? null} ELSE lead_id END,
      project_ids=ARRAY(
        SELECT item FROM unnest(project_ids || ARRAY(SELECT jsonb_array_elements_text(${add}::jsonb))) WITH ORDINALITY AS combined(item,ord)
        WHERE NOT (${remove}::jsonb ? item) GROUP BY item ORDER BY min(ord)
      ),
      removed=CASE WHEN ${restore} THEN false ELSE removed END
    WHERE id=${action.id}::uuid AND (NOT removed OR ${restore}) RETURNING *`
  return rows.length ? reply(rows[0]) : reply(null, 404)
}

export default async function reviewPrograms(request, context) {
  if (context.site.name !== 'tasketra-staging' || new URL(request.url).origin !== origin) return reply(null, 404)
  if (!['GET', 'POST'].includes(request.method)) return reply(null, 405)
  if (request.method === 'POST' && (request.headers.get('origin') !== origin || request.headers.get('content-type') !== 'application/json')) return reply(null, 403)
  try {
    const db = database ??= getDatabase()
    if (request.method === 'GET') return await list(db)
    const body = await request.text()
    if (body.length > 5000) return reply(null, 413)
    let action
    try { action = JSON.parse(body) } catch { return reply(null, 400) }
    return action && typeof action === 'object' ? await save(db, action) : reply(null, 400)
  } catch (error) {
    console.error('Sample programs unavailable', error?.code || error?.name)
    return reply(null, 503)
  }
}
