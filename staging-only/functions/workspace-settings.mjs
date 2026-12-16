import { getDatabase } from '@netlify/database'

const origin = 'https://staging--tasketra-staging.netlify.app'
const sampleId = 'sample-alex'
const emailKeys = new Set(['decisionResponses', 'inviteAccepted', 'founderNews'])
let database
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const textLimit = (value, max) => typeof value === 'string' && value.length <= max

function validTimezone(value) {
  if (!textLimit(value, 100) || !value) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

async function updateSettings(db, input) {
  if (input.type === 'profile') {
    const { displayName, jobTitle, timezone } = input
    if (!textLimit(displayName, 100) || !textLimit(jobTitle, 100) || !validTimezone(timezone)) return reply(null, 400)
    const rows = await db.sql`UPDATE review_account_preferences
      SET display_name=${displayName.trim()}, job_title=${jobTitle.trim()}, timezone=${timezone}
      WHERE person_id=${sampleId} RETURNING display_name,job_title,timezone,email_prefs`
    return rows.length ? reply(rows[0]) : reply(null, 404)
  }
  if (input.type === 'notifications') {
    if (!input.prefs || typeof input.prefs !== 'object' || Array.isArray(input.prefs)) return reply(null, 400)
    const entries = Object.entries(input.prefs)
    if (!entries.length || !entries.every(([key, value]) => emailKeys.has(key) && typeof value === 'boolean')) return reply(null, 400)
    const rows = await db.sql`UPDATE review_account_preferences SET email_prefs=email_prefs || ${JSON.stringify(input.prefs)}::jsonb
      WHERE person_id=${sampleId} RETURNING display_name,job_title,timezone,email_prefs`
    return rows.length ? reply(rows[0]) : reply(null, 404)
  }
  return reply(null, 400)
}

export default async function reviewSettings(request, context) {
  if (context.site.name !== 'tasketra-staging' || new URL(request.url).origin !== origin) return reply(null, 404)
  if (!['GET', 'POST'].includes(request.method)) return reply(null, 405)
  if (request.method === 'POST' && (request.headers.get('origin') !== origin || request.headers.get('content-type') !== 'application/json')) return reply(null, 403)
  try {
    const db = database ??= getDatabase()
    if (request.method === 'GET') {
      const rows = await db.sql`SELECT display_name,job_title,timezone,email_prefs
        FROM review_account_preferences WHERE person_id=${sampleId}`
      return rows.length ? reply(rows[0]) : reply(null, 404)
    }
    const body = await request.text()
    if (body.length > 2000) return reply(null, 413)
    let input
    try { input = JSON.parse(body) } catch { return reply(null, 400) }
    return input && typeof input === 'object' ? await updateSettings(db, input) : reply(null, 400)
  } catch (error) {
    console.error('Sample settings unavailable', error?.code || error?.name)
    return reply(null, 503)
  }
}
