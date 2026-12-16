import { getDatabase } from '@netlify/database'

const origin = 'https://staging--tasketra-staging.netlify.app'
let database
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

export default async function reviewFeedback(request, context) {
  if (context.site.name !== 'tasketra-staging' || new URL(request.url).origin !== origin) return reply(null, 404)
  if (request.method !== 'POST') return reply(null, 405)
  if (request.headers.get('origin') !== origin || request.headers.get('content-type') !== 'application/json') return reply(null, 403)
  const body = await request.text()
  if (body.length > 25000) return reply(null, 413)
  let input
  try { input = JSON.parse(body) } catch { return reply(null, 400) }
  if (!input || typeof input.message !== 'string' || !input.message.trim() || input.message.length > 4000 ||
      typeof input.pagePath !== 'string' || !/^\/help(?:\/guides\/[a-z0-9-]+)?$/.test(input.pagePath) || input.pagePath.length > 240) {
    return reply(null, 400)
  }

  try {
    const db = database ??= getDatabase()
    const rows = await db.sql`INSERT INTO review_feedback (author_id,page_path,message)
      VALUES ('sample-alex',${input.pagePath},${input.message.trim()}) RETURNING id,created_at`
    return reply({ feedback: rows[0] }, 201)
  } catch (error) {
    console.error('Sample feedback unavailable', error?.code || error?.name)
    return reply(null, 503)
  }
}
