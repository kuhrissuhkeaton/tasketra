import { getDatabase } from '@netlify/database'

const origin = 'https://staging--tasketra-staging.netlify.app'
const projects = new Set(['sample', 'customer-portal', 'leadership-summit'])
const isProjectId = value => projects.has(value) || validId(value)
let database

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const validId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
const textWithin = (value, limit) => typeof value === 'string' && !!value.trim() && value.length <= limit
const money = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e12 && /^\d+(?:\.\d{1,2})?$/.test(String(value))

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

async function readBudget(db, projectId) {
  const [budget, lines, costs] = await Promise.all([
    db.sql`SELECT total::float8, reserve::float8, fiscal_month FROM review_project_budget WHERE project_id=${projectId}`,
    db.sql`SELECT id, category, planned::float8, committed::float8, sort_order::int AS "sortOrder"
      FROM review_budget_lines WHERE project_id=${projectId} AND deleted_at IS NULL ORDER BY sort_order`,
    db.sql`SELECT id, description, amount::float8, incurred_date::text, created_at, budget_line_id
      FROM review_budget_spending WHERE project_id=${projectId} AND deleted_at IS NULL ORDER BY created_at`,
  ])
  if (!budget.length) return reply(null, 404)
  return reply({ ...budget[0], lines, costs })
}

async function writeBudget(db, data) {
  switch (data.type) {
    case 'settings': {
      const { total, reserve, month } = data
      if (!isProjectId(data.projectId) ||
        (total !== null && (!money(total) || total === 0)) ||
        (reserve !== null && (!money(reserve) || total === null || reserve > total)) ||
        (month !== null && (!Number.isInteger(month) || month < 1 || month > 12))) return reply(null, 400)
      await db.sql`UPDATE review_project_budget SET total=${total}, reserve=${reserve}, fiscal_month=${month} WHERE project_id=${data.projectId}`
      return reply({ ok: true })
    }
    case 'line-add':
    case 'line-edit': {
      if (!textWithin(data.category, 120) || !money(data.planned) || !money(data.committed)) return reply(null, 400)
      if (data.type === 'line-add') {
        if (!isProjectId(data.projectId)) return reply(null, 400)
        const rows = await db.sql`INSERT INTO review_budget_lines (project_id,category,planned,committed)
          VALUES (${data.projectId},${data.category.trim()},${data.planned},${data.committed})
          RETURNING id,category,planned::float8,committed::float8,sort_order::int AS "sortOrder"`
        return reply({ budgetLine: rows[0] }, 201)
      }
      if (!validId(data.id)) return reply(null, 400)
      const rows = await db.sql`UPDATE review_budget_lines SET category=${data.category.trim()}, planned=${data.planned}, committed=${data.committed}
        WHERE id=${data.id}::uuid AND deleted_at IS NULL RETURNING id`
      return rows.length ? reply({ ok: true }) : reply(null, 404)
    }
    case 'line-visibility': {
      if (!validId(data.id) || typeof data.removed !== 'boolean') return reply(null, 400)
      const rows = await db.sql`UPDATE review_budget_lines
        SET deleted_at=CASE WHEN ${data.removed} THEN COALESCE(deleted_at, now()) ELSE NULL END
        WHERE id=${data.id}::uuid RETURNING id`
      return rows.length ? reply({ ok: true }) : reply(null, 404)
    }
    case 'cost-add': {
      if (!isProjectId(data.projectId) || !textWithin(data.description, 300) || !money(data.amount) ||
          data.amount === 0 || !validDate(data.date) || (data.lineId !== null && !validId(data.lineId))) return reply(null, 400)
      const rows = await db.sql`INSERT INTO review_budget_spending (project_id,description,amount,incurred_date,budget_line_id)
        VALUES (${data.projectId},${data.description.trim()},${data.amount},${data.date}::date,${data.lineId}::uuid)
        RETURNING id,description,amount::float8,incurred_date::text,created_at,budget_line_id`
      return reply({ costEntry: rows[0] }, 201)
    }
    case 'cost-remove': {
      if (!validId(data.id)) return reply(null, 400)
      const rows = await db.sql`UPDATE review_budget_spending SET deleted_at=COALESCE(deleted_at, now()) WHERE id=${data.id}::uuid RETURNING id`
      return rows.length ? reply({ ok: true }) : reply(null, 404)
    }
    default:
      return reply(null, 400)
  }
}

export default async function reviewBudget(request, context) {
  const url = new URL(request.url)
  if (context.site.name !== 'tasketra-staging' || url.origin !== origin) return reply(null, 404)
  if (!['GET', 'POST'].includes(request.method)) return reply(null, 405)
  if (request.method === 'POST' && (request.headers.get('origin') !== origin || request.headers.get('content-type') !== 'application/json')) {
    return reply(null, 403)
  }
  try {
    const db = database ??= getDatabase()
    if (request.method === 'GET') {
      const projectId = url.searchParams.get('project')
      return isProjectId(projectId) ? await readBudget(db, projectId) : reply(null, 404)
    }
    const body = await request.text()
    if (body.length > 2500) return reply(null, 413)
    let data
    try { data = JSON.parse(body) } catch { return reply(null, 400) }
    return data && typeof data === 'object' ? await writeBudget(db, data) : reply(null, 400)
  } catch (error) {
    if (error?.code === '23503') return reply(null, 400)
    console.error('Review budget unavailable', error?.code || error?.name)
    return reply(null, 503)
  }
}
