import type { RoadmapItem, StageChecklistItem, StageData, TaskTaskLink, TrashItem, WeeklyReport } from '../lib/api'
import { weekOf } from '../next/report'
import { dayKeyInZone, todayKeyInZone } from '../lib/format'
import { isCharterComplete, type Charter } from '../lib/charter'
import { addDays } from '../next/schedule'

const viewerId = 'sample-alex'
const viewerName = 'Alex Morgan'
const samplePeople = [{ key: viewerId, userId: viewerId, name: viewerName }, { key: 'sample-jordan', userId: 'sample-jordan', name: 'Jordan Lee' }]
type ReviewProject = {
  id: string; name: string; description: string | null; created_at: string;
  stage: 'initiate' | 'plan' | 'execute' | 'close'; can_manage: boolean; is_owner: boolean; owner_name: string;
}
let projectList: ReviewProject[] = []

type ReviewRow = {
  id: number
  title: string
  project_name: string
  project_id: string | null
  day_offset: number
  completed: boolean
  updated_at: string
  details: Record<string, unknown>
}

async function writeReviewChange(action: Record<string, unknown>, endpoint = 'workspace-review') {
  const response = await fetch('/.netlify/functions/' + endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action),
  })
  if (!response.ok) throw new Error('Shared testing data is unavailable.')
  return response.json()
}

type StatusHealth = WeeklyReport['statusUpdates'][number]['health']
type ProjectUpdate = {
  id: string
  body: string
  health: StatusHealth
  kind: 'checkin' | 'report'
  created_at: string
}

function readProjectUpdates(projectId: string) {
  return readReviewData<ProjectUpdate[]>('status', projectId)
}

export type ScheduleDateChange = {
  id: string
  fromStart: string | null
  fromDue: string | null
  toStart: string | null
  toDue: string | null
}

export function saveScheduleDates(projectId: string, dates: ScheduleDateChange[]) {
  return writeReviewChange({ type: 'schedule-dates', projectId, dates, today: todayKeyInZone() })
}

export const statusPreview = {
  listUpdates: readProjectUpdates,
  saveReport(projectId: string, body: string, health: StatusHealth) {
    return writeReviewChange({ type: 'status-post', projectId, body, health, kind: 'report' })
  },
}

function projectFor(id: string) {
  const project = projectList.find(item => item.id === id)
  if (!project) throw new Error('Sample project not found.')
  return project
}

function taskFromRow(row: ReviewRow) {
  const project = row.project_id ? projectFor(row.project_id) : projectList.find(item => item.name === row.project_name)
  if (!project) throw new Error('Sample project not found.')
  const today = todayKeyInZone()
  return {
    id: String(row.id), title: row.title, project_id: project.id,
    project_name: project.name, project_stage: project.stage,
    status: row.completed ? 'done' : 'not_started',
    description: null, owner_name: viewerName, owner_user_id: viewerId,
    start_date: null, due_date: addDays(today, row.day_offset),
    stakeholder_id: null, parent_task_id: null, roadmap_item_id: null, priority: null,
    effort_hours: null, ...row.details, updated_at: row.updated_at,
  }
}

async function readReviewData<T>(area?: 'closure' | 'register' | 'budget' | 'meetings' | 'workload' | 'people' | 'programs' | 'settings' | 'status' | 'trash' | 'task-dependencies', projectId = ''): Promise<T> {
  const url = area === 'budget'
    ? '/.netlify/functions/workspace-budget?project=' + encodeURIComponent(projectId)
    : area === 'workload' ? '/.netlify/functions/workspace-workload'
    : area === 'people' ? '/.netlify/functions/workspace-people'
    : area === 'programs' ? '/.netlify/functions/workspace-programs'
    : area === 'settings' ? '/.netlify/functions/workspace-settings'
    : '/.netlify/functions/workspace-review' + (area ? '?area=' + area : '') + (area === 'meetings' || area === 'status' || area === 'trash' || area === 'task-dependencies' ? '&project=' + encodeURIComponent(projectId) : '')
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
  inFlight ??= Promise.all([readReviewData<ReviewRow[]>(), readClosureRecords()])
    .then(([rows]) => rows.map(taskFromRow)).finally(() => { inFlight = undefined })
  return inFlight
}

const forProject = async (id: string) => (await readTasks()).filter(task => task.project_id === projectFor(id).id)
const isOverdue = (task: ReturnType<typeof taskFromRow>) =>
  task.status !== 'done' && !!task.due_date && task.due_date < todayKeyInZone()

export async function resetStatuses() {
  await writeReviewChange({ type: 'reset-statuses' })
}

type ClosureRecord = {
  project_id: string
  closed_at: string | null
  checklist: Record<string, boolean>
  notes: string
  lessons: string[]
  project_name: string
  project_description: string | null
  created_at: string
  start_stage: ReviewProject['stage']
  roadmap: Array<Pick<RoadmapItem, 'id' | 'title' | 'type' | 'start_date' | 'end_date' | 'status'> & Partial<RoadmapItem>>
  charter: Charter | null
  roster_notes: unknown[]
}

function projectFromRecord(record: ClosureRecord): ReviewProject {
  return {
    id: record.project_id, name: record.project_name, description: record.project_description,
    stage: record.start_stage, created_at: record.created_at, can_manage: false, is_owner: false, owner_name: viewerName,
  }
}

let closureRead: Promise<ClosureRecord[]> | undefined
function readClosureRecords() {
  closureRead ??= readReviewData<ClosureRecord[]>('closure').then(records => {
    projectList = records.map(projectFromRecord)
    return records
  }).finally(() => { closureRead = undefined })
  return closureRead
}

async function closureFor(id: string) {
  const record = (await readClosureRecords()).find(item => item.project_id === id)
  if (!record) throw new Error('Sample closure record not found.')
  return record
}

type RegisterKind = 'risks' | 'issues' | 'assumptions' | 'dependencies' | 'decisions'
type RegisterRow = {
  id: string
  project_id: string
  kind: RegisterKind
  details: Record<string, unknown>
  created_at: string
  updated_at: string
}

const registerDefaults = {
  risks: { status: 'open', probability: 'medium', impact: 'medium', probability_score: null, impact_score: null, mitigation: null },
  issues: { status: 'open', severity: 'medium', resolution: null },
  assumptions: { status: 'unconfirmed', notes: null, check_by: null, validated_at: null },
  dependencies: { status: 'in_progress', direction: 'internal', needed_by: null },
  decisions: {
    status: 'open', context: null, deadline: null, records: [], recipients: [], options: [],
    public_token: '', chosen_option: null, responder_name: null, responded_at: null,
    outcome_confirmed_at: null, owner: { id: viewerId, name: viewerName, role: null },
  },
}

function registerItem(row: RegisterRow) {
  return {
    id: row.id, created_at: row.created_at, updated_at: row.updated_at,
    owner_name: null, description: null, resolved_at: null,
    ...registerDefaults[row.kind], ...row.details,
  }
}

let registerRead: Promise<RegisterRow[]> | undefined
function readRegister() {
  registerRead ??= readReviewData<RegisterRow[]>('register').finally(() => { registerRead = undefined })
  return registerRead
}

async function listRegister(projectId: string, kind: RegisterKind) {
  return (await readRegister()).filter(row => row.project_id === projectId && row.kind === kind).map(registerItem)
}

async function addRegister(projectId: string, kind: RegisterKind, patch: Record<string, unknown>) {
  return registerItem(await writeReviewChange({ type: 'register-add', projectId, kind, patch }))
}

async function editRegister(id: string, kind: RegisterKind, patch: Record<string, unknown>) {
  return registerItem(await writeReviewChange({ type: 'register-edit', id, kind, patch }))
}

type ReviewBudget = {
  total: number | null
  reserve: number | null
  fiscal_month: number | null
  lines: { id: string; category: string; planned: number; committed: number; sortOrder: number }[]
  costs: { id: string; description: string; amount: number; incurred_date: string; created_at: string; budget_line_id: string | null }[]
}

const writeBudget = (action: Record<string, unknown>) => writeReviewChange(action, 'workspace-budget')

type MeetingRow = { id: string; created_at: string; updated_at: string; details: Record<string, unknown> }

function meetingFromRow(row: MeetingRow) {
  return {
    id: row.id, created_at: row.created_at, updated_at: row.updated_at,
    created_by: viewerId, meeting_date: null, attendees: null, notes: null, action_items: [],
    ...row.details,
  }
}

type ReviewTimeOff = { id: string; person: string | null; startDate: string; endDate: string; note: string | null }
type ReviewCapacity = { person: string; hoursPerWeek: number }
const readCapacity = () => readReviewData<{ capacity: ReviewCapacity[]; timeOff: ReviewTimeOff[] }>('workload')
const writeCapacity = (input: Record<string, unknown>) => writeReviewChange(input, 'workspace-workload')

type SampleRole = 'admin' | 'project_manager' | 'team_member' | 'stakeholder' | 'guest'
type SampleWorkspaceMember = { id: string; display_name: string; email: string; access_role: SampleRole; joined_at: string }
type SampleProjectAccess = { project_id: string; member_id: string; access_role: Exclude<SampleRole, 'admin'>; expires_at: string | null }
const sampleWorkspace = { id: 'sample-workspace', name: 'Tasketra sample team', displayName: 'Tasketra sample team', createdBy: viewerId, cap: 10 }
type SampleInvite = {
  id: string; scope_id: string; email: string; access_role: SampleRole;
  access_expires_at: string | null; invited_at: string; expires_at: string;
}
const readPeople = () => readReviewData<{ workspace: SampleWorkspaceMember[]; projects: SampleProjectAccess[]; invites: SampleInvite[] }>('people')
const writePeople = (input: Record<string, unknown>) => writeReviewChange(input, 'workspace-people')
const consumingSeat = (member: SampleWorkspaceMember) => member.access_role !== 'stakeholder' && member.access_role !== 'guest'

type ProgramRow = { id: string; name: string; description: string | null; lead_id: string | null; project_ids: string[] }
type ProgramBudgetRow = { project_id: string; total: number | null; spent: number }
let programRead: Promise<{ programs: ProgramRow[]; budgets: ProgramBudgetRow[] }> | undefined
function readPrograms() {
  programRead ??= readReviewData<{ programs: ProgramRow[]; budgets: ProgramBudgetRow[] }>('programs')
    .finally(() => { programRead = undefined })
  return programRead
}

function reviewProgram(row: ProgramRow, closures: ClosureRecord[], people: SampleWorkspaceMember[]) {
  return {
    id: row.id, name: row.name, description: row.description, leadUserId: row.lead_id,
    leadName: people.find(person => person.id === row.lead_id)?.display_name ?? null,
    workspaceId: sampleWorkspace.id, workspaceName: sampleWorkspace.displayName, canManage: true,
    projects: row.project_ids.map(id => {
      const project = projectFor(id)
      return { id, name: project.name, stage: project.stage, closedAt: closures.find(record => record.project_id === id)?.closed_at ?? null }
    }),
  }
}

const writeProgram = (action: Record<string, unknown>) => writeReviewChange(action, 'workspace-programs')

type ReviewSettings = {
  display_name: string; job_title: string; timezone: string;
  email_prefs: Record<'decisionResponses' | 'inviteAccepted' | 'founderNews', boolean>;
}
let settingsRead: Promise<ReviewSettings> | undefined
function readSettings() {
  settingsRead ??= readReviewData<ReviewSettings>('settings').finally(() => { settingsRead = undefined })
  return settingsRead
}

const writeSettings = (input: Record<string, unknown>): Promise<ReviewSettings> => writeReviewChange(input, 'workspace-settings')

const reviewApi = {
  async listUserTemplates() { return { templates: [] } },
  async createProject(name: string, _description?: string, _seedExample?: boolean, setup?: { template?: string }) {
    const record: ClosureRecord = await writeReviewChange({
      name, templateId: setup?.template ?? '', startDate: todayKeyInZone(),
    }, 'workspace-projects')
    const project = projectFromRecord(record)
    projectList = [...projectList, project]
    return { project }
  },
  async submitFeedback(message: string, pagePath: string) {
    return writeReviewChange({ message, pagePath }, 'workspace-feedback')
  },
  async getReviewProfile() { return readSettings() },
  async updateProfile(profile: { displayName: string; jobTitle: string; timezone: string }) {
    return writeSettings({ type: 'profile', ...profile })
  },
  async getEmailPreferences() {
    return { prefs: (await readSettings()).email_prefs, foundingMember: false }
  },
  async updateEmailPreferences(prefs: Record<string, boolean>) {
    const saved = await writeSettings({ type: 'notifications', prefs })
    return { prefs: saved.email_prefs, foundingMember: false }
  },
  async listPrograms() {
    const [{ programs }, closures, { workspace }] = await Promise.all([readPrograms(), readClosureRecords(), readPeople()])
    return {
      programs: programs.map(row => reviewProgram(row, closures, workspace)),
      teams: [{ id: sampleWorkspace.id, name: sampleWorkspace.displayName, canManage: true }],
    }
  },
  async createProgram(workspaceId: string, name: string, description: string | null) {
    const row = await writeProgram({ type: 'create', workspaceId, name, description })
    return { program: reviewProgram(row, [], []) }
  },
  async updateProgram(id: string, patch: Record<string, unknown>) {
    const [row, closures, { workspace }] = await Promise.all([
      writeProgram({ type: 'update', id, patch }), readClosureRecords(), readPeople(),
    ])
    return { program: reviewProgram(row, closures, workspace) }
  },
  async deleteProgram(id: string) { return writeProgram({ type: 'delete', id }) },
  async getWorkspaceSummary() {
    const { workspace } = await readPeople()
    const ownWorkspace = {
      workspaceId: sampleWorkspace.id, name: sampleWorkspace.name, displayName: sampleWorkspace.displayName,
      role: 'admin', isCreator: true, cap: sampleWorkspace.cap, seatsUsed: workspace.filter(consumingSeat).length,
    }
    return { ownWorkspace, memberships: [{ ...ownWorkspace, rowId: viewerId }], invitations: [] }
  },
  async getPeople(workspaceId: string) {
    if (workspaceId !== sampleWorkspace.id) throw new Error('Sample workspace not found.')
    const { workspace, invites } = await readPeople()
    const seatsUsed = workspace.filter(consumingSeat).length
    return {
      workspace: { ...sampleWorkspace, seatsUsed },
      myRole: 'admin', isCreator: true, rolesOn: true, freeUsed: workspace.length - seatsUsed,
      invited: invites.filter(invite => invite.scope_id === workspaceId).map(invite => ({
        rowId: invite.id, email: invite.email, userId: null, invitedAt: invite.invited_at,
        expiresAt: invite.expires_at, invitedByName: viewerName, suspended: false, accessRole: invite.access_role,
      })),
      members: workspace.map(member => ({
        rowId: member.id, userId: member.id, name: member.display_name, email: member.email,
        role: member.access_role === 'admin' ? 'admin' : 'member',
        accessRole: member.access_role, isCreator: member.id === viewerId, joinedAt: member.joined_at,
      })),
    }
  },
  async setWorkspaceMemberRole(workspaceId: string, memberId: string, role: SampleRole) {
    return writePeople({ type: 'workspace-role', workspaceId, memberId, role })
  },
  async inviteToWorkspace(workspaceId: string, email: string, role: SampleRole = 'team_member') {
    return writePeople({ type: 'invite-add', scopeId: workspaceId, email, role })
  },
  async revokeWorkspaceInvite(workspaceId: string, rowId: string) {
    return writePeople({ type: 'invite-withdraw', scopeId: workspaceId, id: rowId })
  },
  async inviteMember(projectId: string, email: string, options: { accessRole: SampleRole; accessExpiresAt?: string | null }) {
    return writePeople({ type: 'invite-add', scopeId: projectId, email, role: options.accessRole, expiresAt: options.accessExpiresAt ?? null })
  },
  async removeMember(projectId: string, id: string) {
    return writePeople({ type: 'invite-withdraw', scopeId: projectId, id })
  },
  async listMembers(projectId: string) {
    await closureFor(projectId)
    const { workspace, projects, invites } = await readPeople()
    const users = new Map(workspace.map(member => [member.id, member]))
    const members = projects.filter(row => row.project_id === projectId).flatMap(row => {
      const member = users.get(row.member_id)
      if (!member) return []
      return [{
        id: member.id, email: member.email, status: 'active', invited_at: member.joined_at, joined_at: member.joined_at,
        access_role: row.access_role, access_expires_at: row.expires_at, access_role_set: true,
      }]
    })
    return {
      owner: { id: viewerId, email: users.get(viewerId)?.email ?? 'alex@example.invalid' },
      members: [...members, ...invites.filter(invite => invite.scope_id === projectId).map(invite => ({
        id: invite.id, email: invite.email, status: 'invited', invited_at: invite.invited_at, joined_at: null,
        access_role: invite.access_role, access_expires_at: invite.access_expires_at, access_role_set: true,
      }))],
      rolesOn: true, rolesYouCanGive: ['project_manager', 'team_member', 'stakeholder', 'guest'],
    }
  },
  async setMemberAccess(projectId: string, memberId: string, role: SampleRole, expiresAt: string | null = null) {
    return writePeople({ type: 'project-role', projectId, memberId, role, expiresAt })
  },
  async listStakeholders(projectId: string) {
    const record = await closureFor(projectId)
    return {
      stakeholders: projectId === 'sample' ? [{
        id: 'sample-dana', name: 'Dana Reyes', role: 'Clinic sponsor', email: 'dana@example.invalid', phone: null,
        power_level: 'high', interest_level: 'high', preferred_contact: 'email', notes: null,
      }] : record.roster_notes,
    }
  },
  async getWorkload() {
    const [tasks, portfolio, schedule] = await Promise.all([readTasks(), reviewApi.getPortfolio(), readCapacity()])
    const active = new Map(portfolio.projects.filter(project => !project.closed_at).map(project => [project.id, project.health]))
    const today = todayKeyInZone()
    const windowStart = addDays(today, -new Date(today + 'T00:00:00Z').getUTCDay())
    const windowEnd = addDays(windowStart, 27)
    return {
      tasks: tasks.filter(task => task.status !== 'done' && active.has(task.project_id)).map(task => ({
        id: task.id, title: task.title, owner: task.owner_name?.trim() || 'Unassigned',
        projectId: task.project_id, projectName: task.project_name, projectHealth: active.get(task.project_id),
        dueDate: task.due_date, startDate: task.start_date, effortHours: task.effort_hours,
      })),
      windowStart, milestones: [], capacity: schedule.capacity,
      timeOff: schedule.timeOff.filter(off => off.startDate <= windowEnd && off.endDate >= windowStart),
    }
  },
  async setCapacity(person: string, hours: number | null) {
    return writeCapacity({ type: 'capacity', person, hours })
  },
  async addTimeOff(person: string | null, start: string, end: string, note?: string) {
    return writeCapacity({ type: 'time-off-add', person, start, end, note: note ?? null })
  },
  async deleteTimeOff(id: string) { return writeCapacity({ type: 'time-off-remove', id }) },
  async listMeetings(projectId: string) {
    const rows = await readReviewData<MeetingRow[]>('meetings', projectId)
    return { meetings: rows.map(meetingFromRow) }
  },
  async createMeeting(projectId: string, title: string, meetingType: string, date: string | null = null) {
    const row = await writeReviewChange({ type: 'meeting-add', projectId, patch: { title, meeting_type: meetingType, meeting_date: date } })
    return { meeting: meetingFromRow(row) }
  },
  async updateMeeting(id: string, patch: Record<string, unknown>) {
    return { meeting: meetingFromRow(await writeReviewChange({ type: 'meeting-edit', id, patch })) }
  },
  async deleteMeeting(id: string) { return writeReviewChange({ type: 'meeting-visibility', id, removed: true }) },
  async restoreMeeting(id: string) { return writeReviewChange({ type: 'meeting-visibility', id, removed: false }) },
  async createMeetingTask(projectId: string, meetingId: string, actionId: string, ownerName: string | null, ownerId: string | null, dueDate: string | null) {
    return writeReviewChange({ type: 'meeting-task', projectId, meetingId, actionId, ownerName, ownerId, dueDate })
  },
  async undoMeetingTask(meetingId: string, actionId: string, taskId: string) {
    return writeReviewChange({ type: 'undo-meeting-task', meetingId, actionId, taskId })
  },
  async recordMeetingDecision(projectId: string, meetingId: string, sentence: string) {
    return { decision: registerItem(await writeReviewChange({ type: 'meeting-decision', projectId, meetingId, sentence })) }
  },
  async deleteDecision(id: string) { return writeReviewChange({ type: 'remove-meeting-decision', id }) },
  async getBudget(projectId: string) {
    const [budget, tasks] = await Promise.all([readReviewData<ReviewBudget>('budget', projectId), forProject(projectId)])
    return {
      budgetAtCompletion: budget.total,
      contingencyReserve: budget.reserve,
      fiscalYearStartMonth: budget.fiscal_month,
      budgetLines: budget.lines,
      costEntries: budget.costs,
      taskStats: { totalTasks: tasks.length, doneTasks: tasks.filter(task => task.status === 'done').length, dueTasks: tasks.filter(task => task.due_date && task.due_date <= todayKeyInZone()).length },
      metrics: {
        ac: budget.costs.reduce((cents, entry) => cents + Math.round(entry.amount * 100), 0) / 100,
        pvPercent: null, evPercent: null, pv: null, ev: null, cv: null, sv: null, cpi: null, spi: null, eac: null, vac: null, tcpi: null,
      },
    }
  },
  async setBudget(projectId: string, total: number | null, reserve: number | null, month: number | null = null) {
    return writeBudget({ type: 'settings', projectId, total, reserve, month })
  },
  async addCostEntry(projectId: string, description: string, amount: number, date = todayKeyInZone(), lineId: string | null = null) {
    return writeBudget({ type: 'cost-add', projectId, description, amount, date, lineId })
  },
  async deleteCostEntry(id: string) { return writeBudget({ type: 'cost-remove', id }) },
  async addBudgetLine(projectId: string, category: string, planned = 0, committed = 0) {
    return writeBudget({ type: 'line-add', projectId, category, planned, committed })
  },
  async updateBudgetLine(id: string, patch: { category: string; planned: number; committed: number }) {
    return writeBudget({ type: 'line-edit', id, ...patch })
  },
  async deleteBudgetLine(id: string) { return writeBudget({ type: 'line-visibility', id, removed: true }) },
  async restoreBudgetLine(id: string) { return writeBudget({ type: 'line-visibility', id, removed: false }) },
  async getMyToday() {
    const [allTasks, records] = await Promise.all([readTasks(), readClosureRecords()])
    const closed = new Set(records.filter(record => record.closed_at).map(record => record.project_id))
    const tasks = allTasks.filter(task => !closed.has(task.project_id))
    return {
      tasks: tasks.filter(task => task.owner_user_id ? task.owner_user_id === viewerId : !task.owner_name || task.owner_name === viewerName),
      recentlyDone: tasks.filter(task => task.status === 'done'), truncated: false, owner_resolution: 'member_first',
    }
  },
  async getPortfolio() {
    const [tasks, records, register, { budgets }] = await Promise.all([
      readTasks(), readClosureRecords(), readRegister(), readPrograms().catch(() => ({ budgets: [] as ProgramBudgetRow[] })),
    ])
    const projects = projectList.map(project => {
      const scoped = tasks.filter(task => task.project_id === project.id)
      const overdueTasks = scoped.filter(isOverdue).length
      const open = register.filter(row => row.project_id === project.id && row.details.status !== 'resolved')
      const risks = open.filter(row => row.kind === 'risks')
      const issues = open.filter(row => row.kind === 'issues')
      const budget = budgets.find(row => row.project_id === project.id)
      return {
        id: project.id, name: project.name, stage: project.stage, nextUp: null,
        closed_at: records.find(record => record.project_id === project.id)?.closed_at ?? null,
        escalations: [], totalTasks: scoped.length,
        doneTasks: scoped.filter(task => task.status === 'done').length,
        overdueTasks, openRisks: risks.length, highRisks: risks.filter(row => row.details.impact === 'high').length,
        openIssues: issues.length, highIssues: issues.filter(row => ['high', 'critical'].includes(String(row.details.severity))).length,
        bac: budget?.total ?? null, ac: budget?.spent ?? 0,
        cpi: null, spi: null, objectivesCount: 0, avgObjectiveProgress: null,
        health: overdueTasks ? 'at_risk' : 'on_track',
      }
    })
    const closed = new Set(records.filter(record => record.closed_at).map(record => record.project_id))
    const open = register.filter(row => !closed.has(row.project_id) && row.details.status !== 'resolved')
    const openRisks = open.filter(row => row.kind === 'risks').map(row => ({
      id: row.id, projectId: row.project_id, projectName: projectFor(row.project_id).name, title: row.details.title,
      probability: row.details.probability ?? 'medium', impact: row.details.impact ?? 'medium',
      ownerName: row.details.owner_name ?? null, created_at: row.created_at, status: row.details.status ?? 'open',
      probability_score: null, impact_score: null,
    }))
    const openDecisions = open.filter(row => row.kind === 'decisions').map(row => ({
      id: row.id, projectId: row.project_id, projectName: projectFor(row.project_id).name,
      title: row.details.title, context: row.details.context ?? null, deadline: row.details.deadline ?? null,
      createdAt: row.created_at, recipients: [], publicToken: '',
    }))
    const upcomingMilestones = records.filter(record => !record.closed_at).flatMap(record =>
      record.roadmap.flatMap(item => {
        const date = item.start_date ?? item.end_date
        if (item.type === 'phase' || item.type === 'note' || !date || date < todayKeyInZone()) return []
        return [{ id: item.id, title: item.title, date, status: item.status,
          projectId: record.project_id, projectName: record.project_name }]
      }))
    return { projects, upcomingMilestones, undatedMilestones: 0, openRisks, openDecisions }
  },
  async getProject(id: string) {
    const record = await closureFor(id)
    const project = projectFromRecord(record)
    return {
      project: {
        ...project,
        closed_at: record.closed_at,
        closure_notes: record.notes,
        closure_checklist: record.checklist,
        charter: record.charter ?? (project.description ? { purpose: project.description } : {}),
      },
    }
  },
  async listLessons(id: string) { return { lessons: (await closureFor(id)).lessons } },
  async createLesson(projectId: string, summary: string) {
    return writeReviewChange({ type: 'closure-lesson', projectId, summary })
  },
  async updateProject(projectId: string, patch: { closureChecklist?: Record<string, boolean>; closureNotes?: string; charter?: Charter; name?: string; stage?: ReviewProject['stage'] }) {
    if (patch.stage) {
      return writeReviewChange({ type: 'project-advance', projectId, stage: patch.stage })
    }
    if (typeof patch.name === 'string') {
      return writeReviewChange({ type: 'project-rename', projectId, name: patch.name })
    }
    if (patch.charter) {
      const { charter } = await writeReviewChange({ type: 'charter-save', projectId, charter: patch.charter })
      return { project: { charter } }
    }
    if (patch.closureChecklist) {
      return writeReviewChange({ type: 'closure-checklist', projectId, checklist: patch.closureChecklist })
    }
    if (typeof patch.closureNotes === 'string') {
      return writeReviewChange({ type: 'closure-notes', projectId, notes: patch.closureNotes })
    }
    throw new Error('This project action is unavailable in the private preview.')
  },
  async setProjectClosed(projectId: string, closed: boolean) {
    return writeReviewChange({ type: 'closure-status', projectId, closed })
  },
  async listTasks(id: string) { return { tasks: await forProject(id) } },
  async getStage(id: string): Promise<StageData> {
    const [record, tasks, updates] = await Promise.all([closureFor(id), forProject(id), readProjectUpdates(id)])
    const taskCount = tasks.length
    const dated = tasks.filter(task => task.due_date).length
    const doneTasks = tasks.filter(task => task.status === 'done').length
    const hasPhases = record.roadmap.some(item => item.type === 'phase')
    const charter = record.charter ?? (record.project_description ? { purpose: record.project_description } : {})
    const checkInPosted = updates.some(update => update.kind === 'checkin')
    const closeoutDone = ['finalLessons', 'openItemsResolved', 'budgetReconciled', 'stakeholderSignoff', 'documentsArchived']
      .filter(key => record.checklist[key]).length

    function item(id: string, title: string, tab: string, meta: string, status: StageChecklistItem['status']): StageChecklistItem {
      return { id, title, tab, meta, status, action: title }
    }
    const countStatus = (done: number, total: number) => done === 0 ? 'todo' : done === total ? 'done' : 'partial'
    const byStage = {
      initiate: [
        item('charter', 'Write the charter', 'charter', 'Set the purpose, objectives, scope and sponsor.',
          isCharterComplete(charter) ? 'done' : Object.keys(charter).length ? 'partial' : 'todo'),
        item('first-tasks', 'List the first tasks', 'tasks', taskCount ? `${taskCount} in Tasks` : 'Add the first piece of work.', taskCount ? 'done' : 'todo'),
      ],
      plan: [
        item('timeline', 'Lay out the phases', 'timeline', hasPhases ? 'Phases are on the timeline.' : 'Outline when the work will happen.', hasPhases ? 'done' : 'todo'),
        item('task-dates', 'Give the tasks dates', 'tasks', `${dated} of ${taskCount} tasks dated`, countStatus(dated, taskCount)),
      ],
      execute: [
        item('delivery', 'Complete the project tasks', 'tasks', `${doneTasks} of ${taskCount} tasks done`, countStatus(doneTasks, taskCount)),
        item('check-in', 'Post a check-in', 'report', checkInPosted ? 'A check-in is in project updates.' : 'Tell the team how the work is going.', checkInPosted ? 'done' : 'todo'),
      ],
      close: [
        item('closeout', 'Review project closeout', 'closure', `${closeoutDone} of 5 closeout items done`, countStatus(closeoutDone, 5)),
      ],
    }
    const items = byStage[record.start_stage]
    return {
      stage: record.start_stage, gatesEnabled: false,
      checklist: { title: 'Stage checklist', items, done: items.filter(row => row.status === 'done').length, total: items.length,
        optionalNote: record.start_stage === "close" && !record.closed_at ? "Review remaining work and use the Close tab when you are ready to close the project." : null,
      },
      band: { state: 'quiet', message: '' },
    }
  },
  async createStatusUpdate(projectId: string, body: string, health?: StatusHealth) {
    return writeReviewChange({ type: 'status-post', projectId, body, health: health ?? null, kind: 'checkin' })
  },
  async getWeeklyReport(id: string): Promise<WeeklyReport> {
    const [tasks, record, items, updates, budget] = await Promise.all([
      forProject(id), closureFor(id), readRegister(), readProjectUpdates(id), readReviewData<ReviewBudget>('budget', id),
    ])
    const today = todayKeyInZone()
    const week = weekOf(today)
    const inWeek = (timestamp: string | null | undefined) => {
      if (!timestamp) return false
      const day = dayKeyInZone(timestamp)
      return day >= week.start && day <= today
    }
    const projectItems = items.filter(item => item.project_id === id)
    const issues = projectItems.filter(item => item.kind === 'issues').map(registerItem) as Array<WeeklyReport['issuesOpened'][number] & { status: string }>
    const risks = projectItems.filter(item => item.kind === 'risks').map(registerItem) as Array<WeeklyReport['risksOpened'][number] & { status: string }>
    const decisions = projectItems.filter(item => item.kind === 'decisions')
    const tasksDone = tasks.filter(task => task.status === 'done')
    const openIssues = issues.filter(item => item.status !== 'resolved')
    const charter = record.charter ?? (record.project_description ? { purpose: record.project_description } : {})
    return {
      rangeDays: 7,
      generatedAt: new Date().toISOString(),
      tasksCompleted: tasksDone.filter(task => inWeek(task.updated_at)),
      tasksAdded: [],
      issuesOpened: issues.filter(item => inWeek(item.created_at)),
      issuesResolved: [],
      risksOpened: risks.filter(item => inWeek(item.created_at)),
      risksResolved: [],
      decisionsMade: [],
      statusUpdates: updates.filter(update => update.kind === 'checkin' && inWeek(update.created_at))
        .map(update => ({ ...update, rawBody: update.body, author_user_id: viewerId, can_edit: false })),
      snapshot: {
        open_tasks: tasks.length - tasksDone.length,
        blocked_tasks: tasks.filter(task => task.status === 'blocked').length,
        open_issues: openIssues.length,
        urgent_issues: openIssues.filter(item => ['high', 'critical'].includes(item.severity)).length,
        open_risks: risks.filter(item => ['open', 'monitoring'].includes(item.status)).length,
        open_decisions: decisions.filter(item => item.details.status === 'open').length,
      },
      stage: record.start_stage,
      budget: {
        bac: budget.total ?? 0,
        ac: budget.costs.reduce((cents, entry) => cents + Math.round(entry.amount * 100), 0) / 100,
        cpi: null, spi: null, eac: null, percentComplete: null,
        tasksDone: tasksDone.length, tasksTotal: tasks.length,
      },
      charter: charter.purpose ? { purpose: charter.purpose, sponsor: charter.sponsor ?? null, success: charter.success ?? null, approval: null } : null,
    }
  },
  async getToday(id: string) {
    const [tasks, updates, items] = await Promise.all([forProject(id), readProjectUpdates(id), readRegister()])
    const awaitingDecisions = items.filter(item => item.project_id === id && item.kind === 'decisions' && item.details.status === 'open').map(registerItem)
    const openTasks = tasks.filter(task => task.status !== 'done')
    return {
      totalTaskCount: tasks.length, datedTaskCount: tasks.filter(task => task.due_date).length,
      openTasks, openTaskCount: openTasks.length, overdueTasks: tasks.filter(isOverdue),
      blockedTasks: tasks.filter(task => task.status === 'blocked'),
      staleTasks: [], awaitingDecisions, urgentIssues: [], urgentRisks: [],
      stakeholderCount: 1, lastCheckInAt: updates.find(update => update.kind === 'checkin')?.created_at ?? null,
    }
  },
  async getProjectPeople() {
    return { people: samplePeople }
  },
  async createTask(projectId: string, title: string, _ownerName?: string, _dueDate?: string, parentTaskId?: string) {
    return { task: taskFromRow(await writeReviewChange({ type: 'create', projectId, title, parentTaskId })) }
  },
  async updateTask(id: string, patch: Record<string, unknown>) {
    return { task: taskFromRow(await writeReviewChange({ type: 'update', id, patch })) }
  },
  async createRoadmapItem(projectId: string, item: Record<string, unknown>) {
    return writeReviewChange({ type: 'roadmap-add', projectId, item })
  },
  async updateRoadmapItem(id: string, item: Record<string, unknown>) {
    return writeReviewChange({ type: 'roadmap-edit', id, item })
  },
  async listRoadmapItems(id: string) {
    const [record, tasks] = await Promise.all([closureFor(id), forProject(id)])
    return {
      items: record.roadmap.map(item => {
        const phaseTasks = tasks.filter(task => task.roadmap_item_id === item.id)
        return { description: null, swimlane: '', created_at: record.created_at, updated_at: record.created_at, created_by: null,
          ...item, task_total: phaseTasks.length, task_done: phaseTasks.filter(task => task.status === 'done').length }
      }),
    }
  },
  async listTaskDependencies(projectId: string) {
    return { links: await readReviewData<TaskTaskLink[]>('task-dependencies', projectId) }
  },
  async addTaskDependency(projectId: string, taskId: string, dependsOnTaskId: string) {
    return writeReviewChange({ type: 'task-dependency-add', projectId, taskId, dependsOnTaskId })
  },
  async removeTaskDependency(id: string) {
    return writeReviewChange({ type: 'task-dependency-remove', id })
  },
  async getTrash(projectId: string) {
    return { items: await readReviewData<TrashItem[]>('trash', projectId) }
  },
  async deleteTask(id: string) { return writeReviewChange({ type: 'task-trash', id }) },
  async restoreItem(kind: TrashItem['entity_type'], id: string) {
    if (kind !== 'task') throw new Error('Only tasks can be restored in this preview.')
    return writeReviewChange({ type: 'task-restore', id })
  },
  async listDeletedProjects() { return { projects: [] } },
  async listDocuments() { return { documents: [] } },
  async getCharterApproval() { return { approval: null } },
  async listTimeOff(from: string) {
    const { timeOff } = await readCapacity()
    const through = addDays(from, 6)
    return { timeOff: timeOff.filter(off => off.startDate <= through && off.endDate >= from) }
  },
  async getNotifications() { return { items: [] } },
  async getMyActivity() { return { items: [] } },
  async listRisks(id: string) { return { risks: await listRegister(id, 'risks') } },
  async listIssues(id: string) { return { issues: await listRegister(id, 'issues') } },
  async listAssumptions(id: string) { return { assumptions: await listRegister(id, 'assumptions') } },
  async listDependencies(id: string) { return { dependencies: await listRegister(id, 'dependencies') } },
  async listDecisions(id: string) { return { decisions: await listRegister(id, 'decisions') } },
  async createDecision(projectId: string, title: string, context: string, options: string[], deadline?: string) {
    const row = await writeReviewChange({ type: 'decision-add', projectId, title, context, options, deadline })
    return { decision: registerItem(row), shareUrl: '' }
  },
  async createRisk(id: string, title: string, _description: unknown, probability: string, impact: string) {
    return { risk: await addRegister(id, 'risks', { title, probability, impact }) }
  },
  async createIssue(id: string, title: string) { return { issue: await addRegister(id, 'issues', { title }) } },
  async createAssumption(id: string, statement: string) { return { assumption: await addRegister(id, 'assumptions', { statement }) } },
  async createDependency(id: string, title: string) { return { dependency: await addRegister(id, 'dependencies', { title }) } },
  async updateRisk(id: string, patch: Record<string, unknown>) { return { risk: await editRegister(id, 'risks', patch) } },
  async updateIssue(id: string, patch: Record<string, unknown>) { return { issue: await editRegister(id, 'issues', patch) } },
  async updateAssumption(id: string, patch: Record<string, unknown>) { return { assumption: await editRegister(id, 'assumptions', patch) } },
  async updateDependency(id: string, patch: Record<string, unknown>) { return { dependency: await editRegister(id, 'dependencies', patch) } },
  async deleteDependency(id: string) { return writeReviewChange({ type: 'dependency-visibility', id, removed: true }) },
  async restoreDependency(id: string) { return writeReviewChange({ type: 'dependency-visibility', id, removed: false }) },
  async confirmDecision(id: string, outcome: { chosenOption: string; meetingId?: string }) {
    return writeReviewChange({ type: 'decision-outcome', id, choice: outcome.chosenOption, meetingId: outcome.meetingId })
  },
  async reopenDecision(id: string) { return writeReviewChange({ type: 'decision-outcome', id, choice: null }) },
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
