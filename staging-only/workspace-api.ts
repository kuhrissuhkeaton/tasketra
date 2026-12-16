import { todayKeyInZone } from '../lib/format'
import { addDays } from '../next/schedule'

const viewerId = 'sample-alex'
const viewerName = 'Alex Morgan'
const projectList = [
  { id: 'sample', name: 'Clinic construction', description: 'Prepare the clinic for opening day.' },
  { id: 'customer-portal', name: 'Customer portal', description: 'Prepare the self-service portal for launch.' },
  { id: 'leadership-summit', name: 'Leadership summit', description: 'Get the summit program and facilitators ready.' },
].map(project => ({
  ...project, created_at: '2026-12-15T00:00:00Z', stage: 'execute',
  can_manage: false, is_owner: false, owner_name: viewerName,
}))

type ReviewRow = {
  id: number
  title: string
  project_name: string
  day_offset: number
  completed: boolean
  updated_at: string
  details: Record<string, unknown>
}

async function writeTaskChange(action: Record<string, unknown>) {
  const response = await fetch('/.netlify/functions/workspace-review', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action),
  })
  if (!response.ok) throw new Error('Shared testing data is unavailable.')
  return response.json()
}

function projectFor(id: string) {
  const project = projectList.find(item => item.id === id)
  if (!project) throw new Error('Sample project not found.')
  return project
}

function taskFromRow(row: ReviewRow) {
  const project = projectList.find(item => item.name === row.project_name)
  if (!project) throw new Error('Sample project not found.')
  const today = todayKeyInZone()
  return {
    id: String(row.id), title: row.title, project_id: project.id,
    project_name: project.name, project_stage: project.stage,
    status: row.completed ? 'done' : 'not_started',
    description: null, owner_name: viewerName, owner_user_id: viewerId,
    start_date: null, due_date: addDays(today, row.day_offset),
    stakeholder_id: null, parent_task_id: null, roadmap_item_id: null,
    effort_hours: null, ...row.details, updated_at: row.updated_at,
  }
}

async function readReviewData<T>(area?: 'closure'): Promise<T> {
  const url = '/.netlify/functions/workspace-review' + (area ? '?area=' + area : '')
  const retryableStatuses = new Set([408, 429, 500, 502, 503, 504])
  const backoffMs = [500, 1500]
  for (let attempt = 0; ; attempt++) {
    let response: Response | undefined
    try {
      response = await fetch(url, { cache: 'no-store' })
    } catch (error) {
      if (attempt >= backoffMs.length) throw error
    }

    if (response?.ok) return response.json()
    if (attempt >= backoffMs.length || (response && !retryableStatuses.has(response.status))) {
      throw new Error('Shared testing data is unavailable.')
    }

    await new Promise(resolve => setTimeout(resolve, backoffMs[attempt]))
  }
}

let inFlight: Promise<ReturnType<typeof taskFromRow>[]> | undefined
function readTasks() {
  inFlight ??= readReviewData<ReviewRow[]>().then((rows) => rows.map(taskFromRow)).finally(() => { inFlight = undefined })
  return inFlight
}

const forProject = async (id: string) => (await readTasks()).filter(task => task.project_id === projectFor(id).id)
const isOverdue = (task: ReturnType<typeof taskFromRow>) =>
  task.status !== 'done' && !!task.due_date && task.due_date < todayKeyInZone()

export async function resetStatuses() {
  await writeTaskChange({ type: 'reset-statuses' })
}

type ClosureRecord = {
  project_id: string
  closed_at: string | null
  checklist: Record<string, boolean>
  notes: string
  lessons: string[]
}

let closureRead: Promise<ClosureRecord[]> | undefined
function readClosureRecords() {
  closureRead ??= readReviewData<ClosureRecord[]>('closure').finally(() => { closureRead = undefined })
  return closureRead
}

async function closureFor(id: string) {
  projectFor(id)
  const record = (await readClosureRecords()).find(item => item.project_id === id)
  if (!record) throw new Error('Sample closure record not found.')
  return record
}

const reviewApi = {
  async getMyToday() {
    const [allTasks, records] = await Promise.all([readTasks(), readClosureRecords()])
    const closed = new Set(records.filter(record => record.closed_at).map(record => record.project_id))
    const tasks = allTasks.filter(task => !closed.has(task.project_id))
    return { tasks, recentlyDone: tasks.filter(task => task.status === 'done'), truncated: false, owner_resolution: 'member_first' }
  },
  async getPortfolio() {
    const [tasks, records] = await Promise.all([readTasks(), readClosureRecords()])
    const projects = projectList.map(project => {
      const scoped = tasks.filter(task => task.project_id === project.id)
      const overdueTasks = scoped.filter(isOverdue).length
      return {
        id: project.id, name: project.name, stage: project.stage, nextUp: null,
        closed_at: records.find(record => record.project_id === project.id)?.closed_at ?? null,
        escalations: [], totalTasks: scoped.length,
        doneTasks: scoped.filter(task => task.status === 'done').length,
        overdueTasks, openRisks: 0, highRisks: 0, openIssues: 0, highIssues: 0,
        cpi: null, spi: null, objectivesCount: 0, avgObjectiveProgress: null,
        health: overdueTasks ? 'at_risk' : 'on_track',
      }
    })
    return { projects, upcomingMilestones: [], undatedMilestones: 0 }
  },
  async getProject(id: string) {
    const project = projectFor(id)
    const record = await closureFor(id)
    return {
      project: {
        ...project,
        closed_at: record.closed_at,
        closure_notes: record.notes,
        closure_checklist: record.checklist,
        charter: { purpose: project.description },
      },
    }
  },
  async listLessons(id: string) { return { lessons: (await closureFor(id)).lessons } },
  async createLesson(projectId: string, summary: string) {
    return writeTaskChange({ type: 'closure-lesson', projectId, summary })
  },
  async updateProject(projectId: string, patch: { closureChecklist?: Record<string, boolean>; closureNotes?: string }) {
    if (patch.closureChecklist) {
      return writeTaskChange({ type: 'closure-checklist', projectId, checklist: patch.closureChecklist })
    }
    if (typeof patch.closureNotes === 'string') {
      return writeTaskChange({ type: 'closure-notes', projectId, notes: patch.closureNotes })
    }
    throw new Error('This project action is unavailable in the private preview.')
  },
  async setProjectClosed(projectId: string, closed: boolean) {
    return writeTaskChange({ type: 'closure-status', projectId, closed })
  },
  async listTasks(id: string) { return { tasks: await forProject(id) } },
  async getStage(id: string) {
    return {
      stage: projectFor(id).stage, gatesEnabled: false,
      checklist: { title: 'Delivery checklist', items: [], done: 0, total: 0, optionalNote: null },
      band: { state: 'quiet', message: '' },
    }
  },
  async getToday(id: string) {
    const tasks = await forProject(id)
    const openTasks = tasks.filter(task => task.status !== 'done')
    return {
      totalTaskCount: tasks.length, datedTaskCount: tasks.filter(task => task.due_date).length,
      openTasks, openTaskCount: openTasks.length, overdueTasks: tasks.filter(isOverdue),
      blockedTasks: tasks.filter(task => task.status === 'blocked'),
      staleTasks: [], awaitingDecisions: [], urgentIssues: [], urgentRisks: [],
      stakeholderCount: 1, lastCheckInAt: todayKeyInZone(),
    }
  },
  async getProjectPeople() {
    return { people: [{ key: viewerId, userId: viewerId, name: viewerName }] }
  },
  async createTask(projectId: string, title: string) {
    return { task: taskFromRow(await writeTaskChange({ type: 'create', projectId, title })) }
  },
  async updateTask(id: string, patch: Record<string, unknown>) {
    return { task: taskFromRow(await writeTaskChange({ type: 'update', id, patch })) }
  },
  async listRoadmapItems() { return { items: [] } },
  async listTaskDependencies() { return { links: [] } },
  async listDeletedProjects() { return { projects: [] } },
  async listDocuments() { return { documents: [] } },
  async getCharterApproval() { return { approval: null } },
  async listTimeOff() { return { timeOff: [] } },
  async getNotifications() { return { items: [] } },
  async getMyActivity() { return { items: [] } },
  async listRisks() { return { risks: [] } },
  async listDecisions() { return { decisions: [] } },
  async listReportSchedules() { return { schedules: [] } },
}

export const api = new Proxy(reviewApi, {
  get(target, key, receiver) {
    if (Object.hasOwn(target, key)) return Reflect.get(target, key, receiver)
    return async () => { throw new Error('This action is unavailable in the private preview.') }
  },
})

export class ApiError extends Error {}
export function clearApiCache() {}
