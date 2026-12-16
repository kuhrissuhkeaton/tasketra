import { getDatabase } from '@netlify/database'

const origin = 'https://staging--tasketra-staging.netlify.app'
const projectIds = new Set(['sample', 'customer-portal', 'leadership-summit'])
const projectRoles = new Set(['project_manager', 'team_member', 'stakeholder', 'guest'])
const memberIds = new Set(['sample-jordan', 'sample-casey'])
const isProjectId = value => projectIds.has(value) || (typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
let database
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

async function readPeople(db) {
  const [workspace, projects, invites] = await Promise.all([
    db.sql`SELECT id, display_name, email, access_role, joined_at FROM review_workspace_members ORDER BY display_name`,
    db.sql`SELECT project_id, member_id, access_role, expires_at FROM review_project_members ORDER BY project_id, member_id`,
    db.sql`SELECT id,scope_id,email,access_role,access_expires_at,invited_at,
      invited_at + interval '7 days' AS expires_at
      FROM review_people_invites WHERE revoked_at IS NULL ORDER BY invited_at DESC`,
  ])
  return reply({ workspace, projects, invites })
}

async function saveInvite(db, action) {
  const workspace = action.scopeId === 'sample-workspace'
  if (!workspace && !isProjectId(action.scopeId)) return reply(null, 400)
  if (action.type === 'invite-withdraw') {
    if (typeof action.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(action.id)) return reply(null, 400)
    const rows = await db.sql`UPDATE review_people_invites SET revoked_at=now()
      WHERE id=${action.id}::uuid AND scope_id=${action.scopeId} AND revoked_at IS NULL RETURNING id`
    return rows.length ? reply({ ok: true }) : reply(null, 404)
  }

  const email = typeof action.email === 'string' ? action.email.trim().toLowerCase() : ''
  if (email.length > 160 || !/^[a-z0-9._+%-]+@example\.invalid$/.test(email) ||
      (!projectRoles.has(action.role) && !(workspace && action.role === 'admin'))) return reply(null, 400)
  const expires = !workspace && action.role === 'guest' ? action.expiresAt : null
  if (!workspace && action.role === 'guest' &&
      (typeof expires !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(expires) ||
      !Number.isFinite(Date.parse(expires)) || Date.parse(expires) <= Date.now())) return reply(null, 400)
  const rows = await db.sql`INSERT INTO review_people_invites (scope_id,email,access_role,access_expires_at)
    SELECT ${action.scopeId},${email},${action.role},${expires}::timestamptz
    WHERE (${workspace} OR EXISTS (SELECT 1 FROM review_project_closure WHERE project_id=${action.scopeId}))
    AND NOT EXISTS (
      SELECT 1 FROM review_workspace_members m
      LEFT JOIN review_project_members pm ON pm.member_id=m.id AND pm.project_id=${action.scopeId}
      WHERE m.email=${email} AND (${workspace} OR m.id='sample-alex' OR pm.member_id IS NOT NULL)
    )
    ON CONFLICT (scope_id,email) WHERE revoked_at IS NULL DO NOTHING RETURNING id`
  return rows.length ? reply({ ok: true }, 201) : reply(null, 409)
}

async function saveRole(db, action) {
  if (!memberIds.has(action.memberId)) return reply(null, 400)
  if (action.type === 'workspace-role') {
    if (action.workspaceId !== 'sample-workspace' || (action.role !== 'admin' && !projectRoles.has(action.role))) return reply(null, 400)
    const rows = await db.sql`UPDATE review_workspace_members SET access_role=${action.role} WHERE id=${action.memberId} RETURNING id`
    return rows.length ? reply({ ok: true }) : reply(null, 404)
  }
  if (action.type !== 'project-role' || !isProjectId(action.projectId) || !projectRoles.has(action.role)) return reply(null, 400)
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
    if (!action || typeof action !== 'object') return reply(null, 400)
    if (action.type === 'invite-add' || action.type === 'invite-withdraw') return await saveInvite(db, action)
    return await saveRole(db, action)
  } catch (error) {
    console.error('Sample roster unavailable', error?.code || error?.name)
    return reply(null, 503)
  }
}
