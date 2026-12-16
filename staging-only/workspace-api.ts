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

async function readTaskRows(): Promise<ReviewRow[]> {
  const retryableStatuses = new Set([408, 429, 500, 502, 503, 504])
  const backoffMs = [500, 1500]
  for (let attempt = 0; ; attempt++) {
    let response: Response | undefined
    try {
      response = await fetch('/.netlify/functions/workspace-review', { cache: 'no-store' })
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
  inFlight ??= readTaskRows().then((rows) => rows.map(taskFromRow)).finally(() => { inFlight = undefined })
  return inFlight
}

const forProject = async (id: string) => (await readTasks()).filter(task => task.project_id === projectFor(id).id)
const isOverdue = (task: ReturnType<typeof taskFromRow>) =>
  task.status !== 'done' && !!task.due_date && task.due_date < todayKeyInZone()

export async function resetStatuses() {
  await writeTaskChange({ type: 'reset-statuses' })
}

const reviewApi = {
  async getMyToday() {
    const tasks = await readTasks()
    return { tasks, recentlyDone: tasks.filter(task => task.status === 'done'), truncated: false, owner_resolution: 'member_first' }
  },
  async getPortfolio() {
    const tasks = await readTasks()
    const projects = projectList.map(project => {
      const scoped = tasks.filter(task => task.project_id === project.id)
      const overdueTasks = scoped.filter(isOverdue).length
      return {
        id: project.id, name: project.name, stage: project.stage, nextUp: null,
        escalations: [], totalTasks: scoped.length,
        doneTasks: scoped.filter(task => task.status === 'done').length,
        overdueTasks, openRisks: 0, highRisks: 0, openIssues: 0, highIssues: 0,
        cpi: null, spi: null, objectivesCount: 0, avgObjectiveProgress: null,
        health: overdueTasks ? 'at_risk' : 'on_track',
      }
    })
    return { projects, upcomingMilestones: [], undatedMilestones: 0 }
  },
  async getProject(id: string) { return { project: projectFor(id) } },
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
