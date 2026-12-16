import { getDatabase } from '@netlify/database'

const origin = 'https://staging--tasketra-staging.netlify.app'
const projectIds = new Set(['sample', 'customer-portal', 'leadership-summit'])
const projectRoles = new Set(['project_manager', 'team_member', 'stakeholder', 'guest'])
const memberIds = new Set(['sample-jordan', 'sample-casey'])
let database
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

async function readPeople(db) {
  const [workspace, projects] = await Promise.all([
    db.sql`SELECT id, display_name, email, access_role, joined_at FROM review_workspace_members ORDER BY display_name`,
    db.sql`SELECT project_id, member_id, access_role, expires_at FROM review_project_members ORDER BY project_id, member_id`,
  ])
  return reply({ workspace, projects })
}

async function saveRole(db, action) {
  if (!memberIds.has(action.memberId)) return reply(null, 400)
  if (action.type === 'workspace-role') {
    if (action.workspaceId !== 'sample-workspace' || (action.role !== 'admin' && !projectRoles.has(action.role))) return reply(null, 400)
    const rows = await db.sql`UPDATE review_workspace_members SET access_role=${action.role} WHERE id=${action.memberId} RETURNING id`
    return rows.length ? reply({ ok: true }) : reply(null, 404)
  }
  if (action.type !== 'project-role' || !projectIds.has(action.projectId) || !projectRoles.has(action.role)) return reply(null, 400)
  const date = action.expiresAt
  if (action.role === 'guest' && date !== null &&
      (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(date) ||
       !Number.isFinite(new Date(date).getTime()) || new Date(date).getTime() <= Date.now())) return reply(null, 400)
  const rows = await db.sql`UPDATE review_project_members
    SET access_role=${action.role}, expires_at=CASE WHEN ${action.role}='guest'
      THEN COALESCE(${action.role === 'guest' ? date : null}::timestamptz, expires_at, now() + interval '30 days') ELSE NULL END
    WHERE project_id=${action.projectId} AND member_id=${action.memberId} RETURNING member_id`
  return rows.length ? reply({ ok: true }) : reply(null, 404)
}

export default async function reviewPeople(request, context) {
  if (context.site.name !== 'tasketra-staging' || new URL(request.url).origin !== origin) return reply(null, 404)
  if (!['GET', 'POST'].includes(request.method)) return reply(null, 405)
  if (request.method === 'POST' && (request.headers.get('origin') !== origin || request.headers.get('content-type') !== 'application/json')) return reply(null, 403)
  try {
    const db = database ??= getDatabase()
    if (request.method === 'GET') return await readPeople(db)
    const body = await request.text()
    if (body.length > 2000) return reply(null, 413)
    let action
    try { action = JSON.parse(body) } catch { return reply(null, 400) }
    return action && typeof action === 'object' ? await saveRole(db, action) : reply(null, 400)
  } catch (error) {
    console.error('Sample roster unavailable', error?.code || error?.name)
    return reply(null, 503)
  }
}
