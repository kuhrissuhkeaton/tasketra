import { getDatabase } from '@netlify/database'

const origin = 'https://staging--tasketra-staging.netlify.app'
let database

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const validPerson = value => typeof value === 'string' && !!value.trim() && value.trim().length <= 200
const validHours = value => value === null || (typeof value === 'number' && value >= 0 && value <= 168 && /^\d+(?:\.\d{1,2})?$/.test(String(value)))
const validId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)

function readDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null
}

async function readWorkload(db) {
  const [capacity, timeOff] = await Promise.all([
    db.sql`SELECT person, hours::float8 AS "hoursPerWeek" FROM review_workload_capacity WHERE hours IS NOT NULL ORDER BY person`,
    db.sql`SELECT id, person, start_date::text AS "startDate", end_date::text AS "endDate", note
      FROM review_workload_time_off WHERE NOT removed ORDER BY start_date, id`,
  ])
  return reply({ capacity, timeOff })
}

async function writeWorkload(db, input) {
  switch (input.type) {
    case 'capacity': {
      if (!validPerson(input.person) || !validHours(input.hours)) return reply(null, 400)
      const person = input.person.trim()
      await db.sql`INSERT INTO review_workload_capacity (person,hours) VALUES (${person},${input.hours})
        ON CONFLICT (lower(person)) DO UPDATE SET hours=EXCLUDED.hours`
      return reply({ ok: true })
    }
    case 'time-off-add': {
      const { person, start, end, note } = input
      const first = readDate(start), last = readDate(end)
      if ((person !== null && !validPerson(person)) || !first || !last || last < first ||
          last.getTime() - first.getTime() > 366 * 86400000 ||
          (note !== null && (typeof note !== 'string' || note.length > 200))) return reply(null, 400)
      let name = person?.trim() ?? null
      if (name) {
        const rows = await db.sql`INSERT INTO review_workload_capacity (person) VALUES (${name})
          ON CONFLICT (lower(person)) DO UPDATE SET person=review_workload_capacity.person RETURNING person`
        name = rows[0].person
      }
      const rows = await db.sql`INSERT INTO review_workload_time_off (person,start_date,end_date,note)
        VALUES (${name},${start}::date,${end}::date,${note})
        RETURNING id, person, start_date::text AS "startDate", end_date::text AS "endDate", note`
      return reply({ timeOff: rows[0] }, 201)
    }
    case 'time-off-remove': {
      if (!validId(input.id)) return reply(null, 400)
      const rows = await db.sql`UPDATE review_workload_time_off SET removed=true WHERE id=${input.id}::uuid RETURNING id`
      return rows.length ? reply({ ok: true }) : reply(null, 404)
    }
    default:
      return reply(null, 400)
  }
}

export default async function reviewWorkload(request, context) {
  if (context.site.name !== 'tasketra-staging' || new URL(request.url).origin !== origin) return reply(null, 404)
  if (!['GET', 'POST'].includes(request.method)) return reply(null, 405)
  if (request.method === 'POST' && (request.headers.get('origin') !== origin || request.headers.get('content-type') !== 'application/json')) {
    return reply(null, 403)
  }
  try {
    const db = database ??= getDatabase()
    if (request.method === 'GET') return await readWorkload(db)
    const body = await request.text()
    if (body.length > 2000) return reply(null, 413)
    let input
    try { input = JSON.parse(body) } catch { return reply(null, 400) }
    return input && typeof input === 'object' ? await writeWorkload(db, input) : reply(null, 400)
  } catch (error) {
    console.error('Review workload unavailable', error?.code || error?.name)
    return reply(null, 503)
  }
}
