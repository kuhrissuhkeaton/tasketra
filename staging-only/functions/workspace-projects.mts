import { getDatabase } from '@netlify/database'
import { getTemplate, planPhases } from '../../src/lib/projectTemplates.ts'

const origin = 'https://staging--tasketra-staging.netlify.app'
let database: ReturnType<typeof getDatabase> | undefined
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

function dateAt(start: string, offset: number) {
  const date = new Date(start + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export default async function reviewProjects(request: Request, context: { site: { name: string } }) {
  if (context.site.name !== 'tasketra-staging' || new URL(request.url).origin !== origin) return reply(null, 404)
  if (request.method !== 'POST') return reply(null, 405)
  if (request.headers.get('origin') !== origin || request.headers.get('content-type') !== 'application/json') return reply(null, 403)
  const body = await request.text()
  if (body.length > 1500) return reply(null, 413)
  let input
  try { input = JSON.parse(body) } catch { return reply(null, 400) }
  if (!input || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 200 ||
      typeof input.templateId !== 'string' || !validDate(input.startDate)) return reply(null, 400)
  const template = input.templateId ? getTemplate(input.templateId) : undefined
  if (input.templateId && !template) return reply(null, 400)
  const now = new Date().toISOString()
  const projectId = crypto.randomUUID()
  const phases = template ? planPhases(template).map((phase, index) => ({
    id: projectId + '-phase-' + index, type: 'phase', title: phase.title, start_date: dateAt(input.startDate, phase.startDay),
    end_date: dateAt(input.startDate, phase.endDay),
  })) : []
  const milestones = (template?.milestones ?? []).map((milestone, index) => ({
    id: projectId + '-milestone-' + index, type: milestone.type ?? 'milestone', title: milestone.title,
    start_date: dateAt(input.startDate, milestone.day), end_date: dateAt(input.startDate, milestone.day),
  }))
  const roadmap = [...phases, ...milestones].map(item => ({
    ...item, description: null, swimlane: 'General', status: 'not_started',
    created_by: 'sample-alex', created_at: now, updated_at: now,
  }))
  const tasks = (template?.tasks ?? []).map(task => ({
    title: task.title, details: { due_date: dateAt(input.startDate, task.day), owner_name: null, owner_user_id: null,
      roadmap_item_id: phases[task.phase]?.id ?? null },
  }))
  const register = [
    ...(template?.risks ?? []).map(risk => ({ kind: 'risks', details: risk })),
    ...(template?.assumptions ?? []).map(statement => ({ kind: 'assumptions', details: { statement } })),
  ]
  const roster = (template?.stakeholders ?? []).map((person, index) => ({
    id: projectId + '-stakeholder-' + index, name: person.name, role: person.role, email: null, phone: null,
    power_level: person.power, interest_level: person.interest, preferred_contact: null, notes: person.notes,
  }))
  try {
    const db = database ??= getDatabase()
    const rows = await db.sql`WITH project AS (
        INSERT INTO review_project_closure (project_id,project_name,start_stage,roadmap,roster_notes)
        VALUES (${projectId},${input.name.trim()},${template ? 'plan' : 'initiate'},${JSON.stringify(roadmap)}::jsonb,${JSON.stringify(roster)}::jsonb)
        RETURNING *
      ), task_seed AS (
        INSERT INTO review_home_tasks (project_id,project_name,title,day_offset,details)
        SELECT project.project_id,project.project_name,task.title,0,task.details
        FROM project CROSS JOIN jsonb_to_recordset(${JSON.stringify(tasks)}::jsonb) AS task(title text,details jsonb)
      ), register_seed AS (
        INSERT INTO review_project_register (project_id,kind,details)
        SELECT project.project_id,item.kind,item.details
        FROM project CROSS JOIN jsonb_to_recordset(${JSON.stringify(register)}::jsonb) AS item(kind text,details jsonb)
      ), budget_seed AS (
        INSERT INTO review_project_budget (project_id) SELECT project_id FROM project
      )
      SELECT * FROM project`
    return reply(rows[0], 201)
  } catch (error) {
    console.error('Sample project creation unavailable', (error as { code?: string })?.code)
    return reply(null, 503)
  }
}
