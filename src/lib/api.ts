import type { HealthReason } from "./healthLabels";
import { detectedZone } from "./format";
import type { RaciRole, RaciAssignment } from "./raci";
import type { ProjectSize, ProjectApproach } from "./projectView";
import type { Charter } from "./charter";
import type { Tolerances } from "./tolerances";
import { SESSION_EXPIRED_EVENT } from "./sessionEvents";
const BASE = "/api";

// Thrown by request()/uploadRequest() on non-2xx responses. Carries the HTTP
// status and the `upgradeRequired` flag our billing-gated endpoints (project
// creation, member invites) send back on 402 so the UI can show an upgrade
// prompt instead of a generic error.
export class ApiError extends Error {
  status: number;
  upgradeRequired: boolean;
  /** For a mistyped email: the address we think they meant. */
  suggestion?: string;
  constructor(message: string, status: number, upgradeRequired = false, suggestion?: string) {
    super(message);
    this.suggestion = suggestion;
    this.name = "ApiError";
    this.status = status;
    this.upgradeRequired = upgradeRequired;
  }
}

// A 401 on anything outside the /auth/ family means a session that was valid
// has stopped being accepted (expired, or ended in another tab). Announce it
// so the auth provider can sign the person out and show a note. The /auth/
// endpoints are excluded: a wrong password is also a 401 and is not an expiry.
function noteUnauthorized(status: number, path: string) {
  if (status === 401 && !path.startsWith("/auth/") && typeof window !== "undefined") {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
}

// Stale-while-revalidate for GETs (v153): a repeat read of the same path
// resolves instantly with the last response — so revisiting a tab no longer
// flashes its skeleton — while a fresh copy loads behind it and replaces
// the cache entry for next time. Any mutation clears the whole cache, so a
// write can never be followed by a stale read of what it changed. The
// notifications endpoint is excluded: the bell's counts must never lag a
// cycle behind. Cache lives in module memory only (per tab session), and
// /auth/ calls clear it too, so signing out and in as someone else can
// never surface the previous account's data.
const getCache = new Map<string, unknown>();

// v157: clearing also bumps this generation. A background revalidation (see
// request() below) that started BEFORE a mutation can still be in flight
// when the mutation clears the cache, and when it lands it would write its
// pre-mutation response back in -- resurrecting exactly the stale read the
// clear was meant to prevent. (Seen live: the project header kept showing
// the pre-check-in health after a check-in was posted, until a reload,
// whenever a revalidation straddled the save; on another project the timing
// differed and it updated fine.) A fetch may only cache its result when the
// generation is unchanged since that fetch started.
let getCacheGeneration = 0;

/** Drop every cached GET response (used on sign-out and after mutations). */
export function clearApiCache() {
  getCache.clear();
  getCacheGeneration += 1;
}

async function fetchAndParse<T>(path: string, options: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    credentials: "include",
    // API data changes with every save; never let the browser serve a
    // just-fetched list from cache after a mutation (see http.ts json()).
    cache: "no-store",
    headers: { "content-type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    noteUnauthorized(res.status, path);
    // The one fallback message (v153): plain words, never a status code.
    throw new ApiError(data.error || "Something went wrong. Try again?", res.status, !!data.upgradeRequired, typeof data.suggestion === "string" ? data.suggestion : undefined);
  }
  return data as T;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const isGet = method === "GET" && !options.body;
  if (!isGet || path.startsWith("/auth/")) {
    // A mutation (or an auth call) invalidates everything cached so far.
    clearApiCache();
    return fetchAndParse<T>(path, options);
  }
  if (!path.startsWith("/notifications") && getCache.has(path)) {
    const cached = getCache.get(path) as T;
    // Revalidate behind the scenes; a failure keeps the cached copy. The
    // write-back is generation-guarded (v157): if a mutation landed while
    // this fetch was in flight, its response predates the write and must
    // not re-enter the cache.
    const generation = getCacheGeneration;
    fetchAndParse<T>(path, options)
      .then((fresh) => { if (generation === getCacheGeneration) getCache.set(path, fresh); })
      .catch(() => {});
    return cached;
  }
  const generation = getCacheGeneration;
  const data = await fetchAndParse<T>(path, options);
  if (!path.startsWith("/notifications") && generation === getCacheGeneration) getCache.set(path, data);
  return data;
}

// Like request(), but for multipart/form-data uploads -- omits the JSON
// content-type header so the browser can set its own multipart boundary.
async function uploadRequest<T>(path: string, formData: FormData): Promise<T> {
  clearApiCache(); // an upload is a mutation: no cached read may survive it
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    credentials: "include",
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    noteUnauthorized(res.status, path);
    throw new ApiError(data.error || "Something went wrong. Try again?", res.status, !!data.upgradeRequired, typeof data.suggestion === "string" ? data.suggestion : undefined);
  }
  return data as T;
}

export type User = {
  id: string;
  email: string;
  isAdmin?: boolean;
  /** False until they click the link we email at sign-up. Missing on older responses. */
  emailVerified?: boolean;
  plan?: "founding" | "trialing" | "active" | "past_due" | "paused" | "free";
  display_name?: string | null;
  job_title?: string | null;
  timezone?: string | null;
  has_avatar?: boolean;
  tour_completed_at?: string | null;
};

export type ApiToken = {
  id: string;
  name: string;
  token_prefix: string;
  scope: "read" | "write";
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type ReferralInfo = {
  link: string;
  totalReferred: number;
  totalRewarded: number;
  referred: { email: string; joinedAt: string; rewarded: boolean }[];
};

export type FoundingMe = {
  number: number | null;
  since: string | null;
  cap: number;
  wallOptIn: boolean;
};

export type FoundingWallMember = { number: number; name: string };

export type ActivityItem = {
  id: string;
  projectId: string;
  projectName: string;
  entityType: string;
  entityTitle: string | null;
  action: "created" | "updated" | "deleted" | "restored";
  summary: string | null;
  createdAt: string;
};

export type Project = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  owner_id?: string;
  is_owner?: boolean;
  /** May change settings and the charter (creator, team Admin, or Project manager here). */
  can_manage?: boolean;
  open_decisions?: number;
  overdue_tasks?: number;
  last_activity_at?: string | null;
  content_count?: number;
  webhook_enabled?: boolean;
  ccb_enabled?: boolean;
  roadmap_share_enabled?: boolean;
  roadmap_share_token?: string | null;
  archived?: boolean;
  deleted_at?: string | null;
  closure_checklist?: Record<string, boolean>;
  closure_notes?: string | null;
  closed_at?: string | null;
  stage?: ProjectStage;
  size?: ProjectSize;
  approach?: ProjectApproach;
  show_all_tabs?: boolean;
  // v171: JSON array of tab ids grown back in place on a light project.
  extra_tabs?: string | null;
  charter?: Charter;
  // v228: the charter's uploaded original (a documents row), and the
  // project owner's display name (the PM of record for the charter header).
  charter_original_document_id?: string | null;
  owner_name?: string | null;
  tolerances?: Tolerances;
  stage_gates?: boolean;
};

export type StageGate = {
  decisionId: string;
  from: ProjectStage;
  to: ProjectStage;
  status: "pending" | "approved" | "changes_requested";
  publicToken: string;
  requestedAt: string;
  responderName: string | null;
  respondedAt: string | null;
};

export type CharterApproval = {
  decisionId: string;
  status: "pending" | "approved" | "changes_requested";
  publicToken: string;
  requestedAt: string;
  responderName: string | null;
  respondedAt: string | null;
  outdated: boolean;
};

export type BaselineData = {
  current: { taskCount: number; datedTaskCount: number; budget: number | null; reserve: number | null };
  history: { id: string; lockedAt: string }[];
  baseline: {
    id: string; lockedAt: string; lockedByEmail: string | null;
    budget: number | null; reserve: number | null; taskCount: number; datedTaskCount: number;
  } | null;
  variance: {
    movedTasks: { id: string; title: string; baselineStart: string | null; baselineDue: string | null; start: string | null; due: string | null }[];
    addedTasks: number;
    removedTasks: number;
    budget: { baseline: number | null; current: number | null; delta: number | null };
    reserve: { baseline: number | null; current: number | null; delta: number | null };
  } | null;
};

export type ProjectStage = "initiate" | "plan" | "execute" | "close";

export type StageChecklistItem = {
  id: string;
  title: string;
  meta: string;
  status: "done" | "partial" | "todo";
  tab: string;
  action: string;
};

export type StageData = {
  stage: ProjectStage;
  gatesEnabled: boolean;
  checklist: {
    title: string;
    items: StageChecklistItem[];
    done: number;
    total: number;
    optionalNote: string | null;
  };
  band: { state: "quiet" | "attention" | "escalate"; message: string };
};

export type ProjectMember = {
  id: string;
  email: string;
  status: "invited" | "active";
  invited_at: string;
  joined_at: string | null;
  is_ccb_reviewer?: boolean;
  /** Five roles: present only while the roles switch is on. */
  access_role?: AccessRole;
  access_expires_at?: string | null;
  /** False for someone added before roles, whose role is not chosen yet. */
  access_role_set?: boolean;
};

// R6 workspace surface types (mirror netlify/functions/workspace.mts).
export type WorkspaceSummary = {
  ownWorkspace: {
    workspaceId: string;
    displayName: string;
    name: string | null;
    role: "admin" | "member";
    isCreator: boolean;
    cap?: number;
    seatsUsed?: number;
  } | null;
  memberships: {
    rowId: string;
    workspaceId: string;
    displayName: string;
    name: string | null;
    role: "admin" | "member";
    isCreator: boolean;
  }[];
  invitations: {
    workspaceId: string;
    displayName: string;
    inviterName: string | null;
    invitedAt: string;
  }[];
};

export type PeoplePayload = {
  workspace: {
    id: string;
    name: string | null;
    displayName: string;
    createdBy: string;
    cap: number;
    seatsUsed: number;
  };
  myRole: "admin" | "member" | null;
  isCreator: boolean;
  members: {
    rowId: string;
    userId: string;
    name: string;
    email: string | null;
    role: "admin" | "member";
    isCreator: boolean;
    joinedAt: string | null;
    /** Five roles: present only while the roles switch is on. */
    accessRole?: AccessRole;
  }[];
  invited: {
    rowId: string;
    email: string;
    userId: string | null;
    invitedAt: string;
    expiresAt: string;
    invitedByName: string | null;
    suspended: boolean;
    accessRole?: AccessRole;
  }[];
  mappingPending?: number;
  /** True while the five-roles switch is on. */
  rolesOn?: boolean;
  /** With roles on: Stakeholders and Guests, who are free and use no member spot. */
  freeUsed?: number;
  freeCap?: number;
};

export type AccessRole = "admin" | "project_manager" | "team_member" | "stakeholder" | "guest";

export type ProjectPeoplePayload = {
  project: { id: string; ownerId: string; workspaceId: string | null };
  workspace: { id: string; name: string | null; created_by: string } | null;
  viewerIsWorkspaceAdmin: boolean;
  people: {
    key: string;
    userId: string | null;
    name: string;
    email: string | null;
    marker: string;
    viaWorkspace: boolean;
    legacyRowId: string | null;
    isCcbReviewer: boolean;
  }[];
};

export type MappingPreviewRow = {
  ownerText: string;
  taskCount: number;
  projectNames: string[];
  kind: "candidate" | "stakeholder" | "multi" | "ambiguous" | "none";
  candidate: { userId: string; name: string; rule: string; ruleLabel: string } | null;
  stakeholderName: string | null;
};

export type MappingDecisionBatch = {
  batchId: string;
  ownerText: string;
  decision: "member" | "stakeholder" | "text" | "auto_self_match";
  memberName: string | null;
  decidedByName: string | null;
  decidedAt: string;
  taskCount: number;
  projectNames: string[];
};

export type InviteLandingInfo =
  | { state: "ok"; workspaceName: string; inviterName: string; invitedEmail: string; expiresAt: string }
  | { state: "expired" | "suspended" | "gone" };

export type Meeting = {
  id: string;
  title: string;
  meeting_type: "kickoff" | "status" | "steering" | "retro" | "ccb_review" | "other";
  meeting_date: string | null;
  attendees: string | null;
  notes: string | null;
  agenda_items?: MeetingAgendaItem[];
  action_items: MeetingActionItem[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type MeetingAgendaItem = { id: string; text: string; minutes: number | null };

export type MeetingAgenda = {
  projects: { id: string; name: string }[];
  meetings: (Pick<Meeting, "id" | "title" | "meeting_type" | "meeting_date" | "action_items"> & { project_id: string })[];
};

export type MeetingActionItem = {
  id: string;
  text: string;
  done: boolean;
  taskId?: string | null;
};

export type StakeholderInterest = "low" | "medium" | "high";
export type StakeholderContactMethod = "email" | "phone" | "text" | "chat" | "in_person";

export type Stakeholder = {
  id: string;
  name: string;
  email: string | null;
  role: string | null;
  phone: string | null;
  // How much influence they have over the project; interest_level is how much they care.
  power_level: StakeholderInterest | null;
  interest_level: StakeholderInterest | null;
  preferred_contact: StakeholderContactMethod | null;
  notes: string | null;
  decisions_sent?: number;
  decisions_resolved?: number;
};

export type Task = {
  id: string;
  title: string;
  description: string | null;
  status: "not_started" | "in_progress" | "blocked" | "done";
  owner_name: string | null;
  // R6: the member reference behind the picker, when the owner is a real
  // person. owner_name stays the dual-written display cache.
  owner_user_id?: string | null;
  start_date: string | null;
  due_date: string | null;
  stakeholder_id: string | null;
  parent_task_id: string | null;
  // The roadmap phase this task is tied to (optional). Null = no phase.
  roadmap_item_id: string | null;
  // Optional. null = not set.
  priority?: "low" | "medium" | "high" | null;
  // Redesign (draft): estimated hours. null = not estimated (never zero).
  effort_hours?: number | null;
  // Dependency links (from the tasks list): how many tasks this one waits
  // on, and how many wait on it. Absent on older payloads.
  depends_on_count?: number;
  blocks_count?: number;
  created_at?: string;
};

export type RiskTaskLink = { id: string; risk_id: string; task_id: string; risk_title: string; task_title: string };
export type IssueTaskLink = { id: string; issue_id: string; task_id: string; issue_title: string; task_title: string };
export type TaskTaskLink = { id: string; task_id: string; depends_on_task_id: string; task_title: string; depends_on_title: string };

export type DecisionRecord = {
  id: string;
  chosen_option: string;
  responder_name: string;
  responded_at: string;
  confirmed_at: string | null;
};

export type Decision = {
  id: string;
  title: string;
  context: string | null;
  // v206: private notes -- team-only, never exposed on the public/share
  // endpoints. Optional in the type because older payloads and fixtures
  // built before v206 do not carry it; the API always sends it.
  notes?: string | null;
  options: string[];
  deadline: string | null;
  public_token: string;
  status: "open" | "resolved";
  created_at: string;
  // The confirmed outcome (v151): for a resolved decision, the record the
  // owner confirmed -- or, for pre-v151 decisions, their single record.
  chosen_option: string | null;
  responder_name: string | null;
  responded_at: string | null;
  outcome_confirmed_at: string | null;
  // Every response collected so far, oldest first.
  records: DecisionRecord[];
  recipients: { id: string; name: string }[];
  // v162 (F-11): the accountable owner -- one stakeholder or role -- if the
  // request named one. Optional in the type because older payloads (and
  // fixtures built before v162) do not carry it; the API always sends both.
  owner_stakeholder_id?: string | null;
  owner?: { id: string; name: string; role: string | null } | null;
  // Redesign (Meetings, R30): the meeting where it was decided, if any.
  // Optional because payloads before migration 20261212120000 lack it.
  meeting?: { id: string; title: string; date: string | null } | null;
};

export type Issue = {
  id: string;
  title: string;
  description: string | null;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "in_progress" | "resolved";
  owner_name: string | null;
  resolution: string | null;
  source_risk_id?: string | null;
  source_risk_snapshot?: Pick<Risk, "title" | "probability" | "impact" | "probability_score" | "impact_score"> | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

/** The emails a person can turn off (Settings > Notifications). All start on. */
export type EmailPreferences = { decisionResponses: boolean; inviteAccepted: boolean; founderNews: boolean };

export type RaidQueueItem = {
  id: string;
  project_id: string;
  kind: "risk" | "issue" | "assumption" | "dependency" | "decision";
  title: string;
  owner: string | null;
  due_date: string | null;
  next_step: string | null;
  priority: boolean;
};

export type RaidQueue = {
  projects: { id: string; name: string }[];
  items: RaidQueueItem[];
};

export type Risk = {
  id: string;
  title: string;
  description: string | null;
  probability: "low" | "medium" | "high";
  impact: "low" | "medium" | "high";
  // v157: optional 1-5 scores, set together or not at all. Null on every
  // risk logged before scores existed, until someone edits it.
  probability_score: number | null;
  impact_score: number | null;
  mitigation: string | null;
  owner_name: string | null;
  next_review_date?: string | null;
  status: "open" | "monitoring" | "resolved";
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

export type TemplateCategorySummary = { add: string[]; skip: string[] };
export type UserTemplate = {
  id: string; // "custom:<uuid>"
  name: string;
  description: string | null;
  summary: string;
  counts: { phases: number; milestones: number; tasks: number; risks: number; stakeholders: number; assumptions: number };
  created_at: string;
};
export type UserTemplatePreview = { counts: UserTemplate["counts"]; summary: string; truncated: boolean; empty: boolean; suggestedName: string };

export type TemplatePlanSummary = {
  phases: TemplateCategorySummary;
  milestones: TemplateCategorySummary;
  tasks: TemplateCategorySummary;
  risks: TemplateCategorySummary;
  assumptions: TemplateCategorySummary;
  stakeholders: TemplateCategorySummary;
  totalToAdd: number;
};

export type ShareKind = "risk-matrix" | "raci" | "snapshot";

export type RaciRow = { id: string; type: string; title: string; start_date: string | null; end_date: string | null; phaseId?: string | null };
export type RaciPerson = { key: string; kind?: "team" | "stakeholder"; name: string; role: string | null };
export type RaciData = { rows: RaciRow[]; people: RaciPerson[]; assignments: RaciAssignment[] };

export type SharedDocument =
  | { kind: "risk-matrix"; project: { name: string }; ownerTimezone: string | null; risks: SharedRisk[] }
  | { kind: "raci"; project: { name: string }; ownerTimezone: string | null; rows: RaciRow[]; people: RaciPerson[]; assignments: RaciAssignment[] }
  | { kind: "snapshot"; project: { name: string }; ownerTimezone: string | null; snapshot: SnapshotData };

/** The Client Snapshot payload (v168): the sponsor view of one project.
 *  Built server-side for the public page (netlify/lib/snapshotData.ts)
 *  and assembled from the regular APIs by the signed-in preview page.
 *  Only what the snapshot prints; no ids, emails or internal registers.
 *  R3 (plan §2.3 C6): the snapshot carries BOTH statuses, labelled —
 *  `computed` is the headline (engine verdict + its reason codes) and
 *  `status` is the PM's latest check-in, quoted beneath it. Before R3
 *  the snapshot printed the stated status alone, as the headline. */
export type SnapshotData = {
  computed?: { health: "on_track" | "at_risk" | "off_track"; reasons: HealthReason[] } | null;
  status: { health: "on_track" | "at_risk" | "off_track" | null; note: string | null; at: string } | null;
  completion: { done: number; total: number; percent: number } | null;
  time: { percent: number; start: string; end: string } | null;
  budget: { spent: number; total: number; percent: number } | null;
  phases: { label: string; total: number; done: number }[];
  phasesByStatus: boolean;
  milestones: { title: string; date: string; done: boolean }[];
  risks: { title: string; mitigation: string | null }[];
  decisions: { title: string; deadline: string | null; owner: string | null }[];
};

export type SharedRisk = {
  title: string;
  probability: Risk["probability"];
  impact: Risk["impact"];
  mitigation: string | null;
  owner_name: string | null;
  status: Risk["status"];
};

export type WaitlistSignup = {
  id: string;
  email: string;
  status: "pending" | "invited";
  created_at: string;
};

export type FoundingMember = {
  id: string;
  email: string;
  display_name: string | null;
  job_title: string | null;
  created_at: string;
};

export type AdminAccount = {
  id: string;
  email: string;
  display_name: string | null;
  job_title: string | null;
  created_at: string;
  founding_member: boolean;
  project_count: number;
  subscription_status: string | null;
  is_you: boolean;
  possible_duplicates: string[];
  email_verified: boolean;
};

export type BillingStatus = {
  plan: "founding" | "trialing" | "active" | "past_due" | "paused" | "free";
  status: string | null;
  interval: "month" | "year" | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  trialEnd: string | null;
  graceEndsAt: string | null;
  canStartTrial: boolean;
  hasBillingAccount: boolean;
};

export type BroadcastProgress = { id: string; subject: string; created_at: string; total: number; sent: number; failed: number; pending: number };

export type AdminAccountsSummary = { foundingClaimed: number; cap: number; totalAccounts: number };

// Founder Hub (v152): aggregate admin monitoring, from /api/admin-founder-hub.
export type FounderHubMilestoneRung = {
  id: string;
  label: string;
  state: "achieved" | "not_measurable" | "pending";
  current: number | null;
  target: number | null;
};

export type FounderHubData = {
  milestones: {
    rungs: FounderHubMilestoneRung[];
    nextMilestone: { id: string; label: string; current: number | null; target: number | null } | null;
  };
  revenue: {
    gaMrr: number;
    gaPayers: number;
    gaPayersActive: number;
    gaPayersTrialing: number;
    payersByPlan: { payingMonthly: number; payingYearly: number; trialingMonthly: number; trialingYearly: number };
    trials: { count: number; trialEnds: string[] };
    pastDue: { count: number; mrrAtRisk: number };
    foundingSubscribers: { active: number; trialing: number; pastDue: number; mrr: number };
  };
  users: {
    total: number;
    cohorts: { freeForever: number; inTrial: number; payingMonthly: number; payingYearly: number; freeRegular: number };
    gaPayers: number;
    signupsPerWeek: { week: string; count: number }[];
    funnel: { key: string; label: string; count: number; pctFromPrevious: number | null }[];
  };
  usage: {
    sections: { section: string; entityTypes: string[]; actions30d: number; actionsAllTime: number; distinctProjects: number; distinctUsers: number }[];
    rarelyUsed: string[];
    unloggedSections: string[];
    depth: { medianActionsPerProject: number | null; medianSectionsPerProject: number | null; activeProjects30d: number };
  };
  friction: {
    feedback: {
      byStatus: { new: number; planned: number; shipped: number; dismissed: number };
      newLast7d: number;
      newLast30d: number;
      oldestNewAt: string | null;
      oldestNewAgeDays: number | null;
    };
    pulseSent30d: number;
    cancellations30d: number;
  };
};

// Admin support view (v149): read-only snapshot of another user's project.
export type AdminUserProject = {
  id: string;
  name: string;
  description: string | null;
  stage: string | null;
  archived: boolean;
  created_at: string;
  last_activity_at: string | null;
  task_count: number;
  open_decisions: number;
  document_count: number;
};

export type AdminSnapshotProject = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  owner_id: string;
  archived: boolean;
  stage: string | null;
  size: string | null;
  approach: string | null;
  closed_at: string | null;
  owner_email: string;
  owner_display_name: string | null;
  last_activity_at: string | null;
};

export type AdminTaskLink = { task_id: string; depends_on_task_id: string; task_title: string; depends_on_title: string };

export type AdminAssumption = {
  id: string; statement: string; notes: string | null; status: string; owner_name: string | null;
  check_by: string | null; created_at: string; updated_at: string; validated_at: string | null;
};

export type AdminStatusUpdate = { id: string; body: string; health: string | null; created_at: string };

export type AdminActivityItem = {
  id: string; entity_type: string; entity_id: string; entity_title: string | null;
  action: string; summary: string | null; actor_id: string | null; created_at: string;
};

export type AdminProjectSnapshot = {
  readOnly: true;
  project: AdminSnapshotProject;
  members: ProjectMember[];
  stakeholders: Stakeholder[];
  tasks: Task[];
  taskLinks: AdminTaskLink[];
  roadmapItems: RoadmapItem[];
  decisions: Omit<Decision, "public_token">[];
  risks: Risk[];
  issues: Issue[];
  assumptions: AdminAssumption[];
  statusUpdates: AdminStatusUpdate[];
  documents: ProjectDocument[];
  activity: AdminActivityItem[];
};

export type AccountRemovalPreview = {
  user: { id: string; email: string; display_name: string | null; founding_member: boolean };
  projects: number;
  documents: number;
  subscriptionStatus: string | null;
  sharedProjects: { id: string; name: string; otherMembers: number }[];
  blockers: { code: string; message: string }[];
};

export type Feedback = {
  id: string;
  message: string;
  page_path: string | null;
  status: "new" | "planned" | "shipped" | "dismissed";
  admin_note: string | null;
  notified_at: string | null;
  created_at: string;
  submitter_email?: string;
};

// v161: per-table counts returned by /api/example-data.
export type ExampleDataCounts = {
  tasks: number;
  roadmapItems: number;
  issues: number;
  risks: number;
  assumptions: number;
  dependencies: number;
  stakeholders: number;
  total: number;
};

export type FeedItem = {
  type: "status_update" | "task" | "decision_request" | "decision_record" | "issue" | "risk" | "activity";
  title: string | null;
  body: string | null;
  ts: string;
  meta: Record<string, unknown>;
  /** Stated status on a status update (v143); null for plain notes and every other item kind. */
  health: "on_track" | "at_risk" | "off_track" | null;
};

export type TrashItem = {
  entity_type: "task" | "issue" | "risk" | "stakeholder" | "decision" | "assumption" | "dependency" | "change_request" | "lesson" | "meeting" | "document" | "roadmap_item" | "quality_item" | "procurement_item" | "comm_plan_item" | "compliance_item" | "objective" | "key_result" | "cost_entry" | "status_update" | "charter";
  id: string;
  title: string;
  deleted_at: string;
};

export type ProjectDocumentUsage = {
  kind: "charter" | "change_request";
  record_id: string;
  title: string;
  version: number;
};

export type ProjectDocument = {
  id: string;
  version?: number;
  usages?: ProjectDocumentUsage[];
  filename: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
  uploaded_by_email?: string;
  previewable: boolean;
};

export type ProjectDocumentVersion = Omit<ProjectDocument, "id" | "version" | "usages"> & {
  version: number;
  notes: string | null;
};

// Storage usage is scoped to the project owner's account, not the viewer --
// every member of a project sees the same shared number.
export type StorageUsage = {
  usedBytes: number;
  capBytes: number;
};

export type RoadmapItemType = "phase" | "milestone" | "release" | "event" | "note";
export type RoadmapItem = {
  id: string;
  type: RoadmapItemType;
  title: string;
  description: string | null;
  swimlane: string;
  start_date: string | null;
  end_date: string | null;
  status: "not_started" | "in_progress" | "blocked" | "done";
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // How many live tasks are linked to this item (only phases have any) and
  // how many of those are done. Derived by the API on every read.
  task_total?: number;
  task_done?: number;
};

export type ChangeRequest = {
  id: string;
  title: string;
  description: string | null;
  reason: string | null;
  schedule_impact_days: number | null;
  budget_impact: number | null;
  status: "proposed" | "approved" | "rejected" | "implemented";
  requested_by: string | null;
  decided_by: string | null;
  created_at: string;
  updated_at: string;
  decided_at: string | null;
  supporting_document_ids?: string[];
  ccb_approvals: { email: string; approved_at: string }[];
};

export type ChangeRequestReview = {
  ccbEnabled: boolean;
  canDecide: boolean;
  canSignOff: boolean;
  reviewerEmails: string[];
  viewerEmail: string | null;
};

export type Lesson = {
  id: string;
  category: "went_well" | "went_poorly" | "action_item";
  summary: string;
  details: string | null;
  owner_name: string | null;
  status: "open" | "done";
  created_at: string;
  updated_at: string;
};

export type Assumption = {
  id: string;
  statement: string;
  notes: string | null;
  status: "unconfirmed" | "confirmed" | "invalidated";
  owner_name: string | null;
  check_by: string | null;
  created_at: string;
  updated_at: string;
  validated_at: string | null;
};

export type Dependency = {
  id: string;
  title: string;
  description: string | null;
  direction: "internal" | "external";
  status: "blocked" | "in_progress" | "resolved";
  owner_name: string | null;
  needed_by: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

export type QualityItem = {
  id: string;
  title: string;
  description: string | null;
  category: "standard" | "review" | "defect";
  status: "open" | "in_progress" | "passed" | "failed";
  owner_name: string | null;
  corrective_action?: string | null;
  corrective_owner?: string | null;
  required_for_close?: boolean;
  exception?: QualityException | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

export type QualityException = {
  id: string;
  status: "pending" | "approved" | "declined";
  reason: string;
  requested_at: string;
  decision_note: string | null;
  decided_at: string | null;
};

export type QualityRetest = {
  id: string;
  quality_item_id: string;
  result: "passed" | "failed";
  notes: string;
  corrective_action: string;
  recorded_at: string;
};

export type ProcurementItem = {
  id: string;
  vendor_name: string;
  description: string | null;
  category: "vendor" | "contract" | "purchase_order";
  status: "requested" | "in_progress" | "active" | "completed" | "cancelled";
  owner_name: string | null;
  vendor_category: string | null;
  vendor_subcategory: string | null;
  role: string | null;
  cost: number | null;
  start_date: string | null;
  end_date: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
};

export type CommPlanItem = {
  id: string;
  audience: string;
  topic: string;
  frequency: "daily" | "weekly" | "biweekly" | "monthly" | "milestone" | "as_needed";
  channel: "email" | "meeting" | "chat" | "report" | "other";
  next_send_date?: string | null;
  owner_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type SentCommunication = Pick<CommPlanItem, "id" | "audience" | "topic" | "channel" | "owner_name" | "notes"> & {
  sent_on: string;
  recorded_at: string;
};

export type ComplianceItem = {
  id: string;
  title: string;
  description: string | null;
  category: "regulatory" | "policy" | "standard" | "contractual";
  status: "not_started" | "in_progress" | "compliant" | "non_compliant";
  owner_name: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

export type KeyResult = {
  id: string;
  objective_id: string;
  title: string;
  metric_type: "percent" | "number" | "currency" | "boolean";
  start_value: number;
  current_value: number;
  target_value: number;
  unit: string | null;
  // Only present when this key result was fetched nested inside an
  // objective's own GET response -- see keyResultProgress() in
  // netlify/lib/okr.ts. A bare create/update response won't have it yet.
  progress?: number;
  created_at: string;
  updated_at: string;
};

export type Objective = {
  id: string;
  title: string;
  description: string | null;
  owner_name: string | null;
  target_date: string | null;
  status: "on_track" | "at_risk" | "off_track" | "achieved";
  // Average of this objective's key results' progress, 0-100 -- null when
  // it has no key results yet (see objectiveProgress() in netlify/lib/okr.ts).
  progress?: number | null;
  key_results: KeyResult[];
  created_at: string;
  updated_at: string;
};

export type TodayData = {
  blockedTasks: { id: string; title: string; owner_name: string | null; due_date: string | null; updated_at: string }[];
  staleTasks: { id: string; title: string; status: Task["status"]; owner_name: string | null; updated_at: string }[];
  awaitingDecisions: { id: string; title: string; created_at: string; deadline: string | null; recipients: string[]; public_token: string }[];
  urgentIssues: { id: string; title: string; severity: string; owner_name: string | null; status: Issue["status"] }[];
  urgentRisks: { id: string; title: string; probability: string; impact: string; probability_score?: number | null; impact_score?: number | null; owner_name: string | null; status: Risk["status"] }[];
  totalTaskCount: number;
  // v150: Next Step card inputs (see src/lib/nextStep.ts).
  overdueTasks: { id: string; title: string; due_date: string | null }[];
  datedTaskCount: number;
  stakeholderCount: number;
  lastCheckInAt: string | null;
  // v151: open work for the Next Step card's "work under way" state. Open =
  // status != 'done' and not deleted; the shared definition (see today.mts).
  openTasks: { id: string; title: string; status: string; due_date: string | null }[];
  openTaskCount: number;
};

export type WeeklyReport = {
  rangeDays: number;
  generatedAt: string;
  tasksCompleted: { id: string; title: string; owner_name: string | null; updated_at: string }[];
  tasksAdded: { id: string; title: string; owner_name: string | null; due_date: string | null; status: string; created_at: string; deleted_at: string | null }[];
  issuesOpened: { id: string; title: string; severity: string; owner_name: string | null; created_at: string }[];
  issuesResolved: { id: string; title: string; severity: string; resolution: string | null; resolved_at: string }[];
  risksOpened: { id: string; title: string; probability: string; impact: string; owner_name: string | null; created_at: string }[];
  risksResolved: { id: string; title: string; probability: string; impact: string; resolved_at: string }[];
  decisionsMade: { id: string; title: string; chosen_option: string; responder_name: string; responded_at: string; confirmed_at: string | null; owner_name: string }[];
  statusUpdates: { id: string; body: string; rawBody: string; health: "on_track" | "at_risk" | "off_track" | null; created_at: string; author_user_id: string | null; can_edit: boolean }[];
  snapshot: {
    open_tasks: number;
    blocked_tasks: number;
    open_issues: number;
    urgent_issues: number;
    open_risks: number;
    open_decisions: number;
  };
  stage: ProjectStage | null;
  budget: {
    bac: number;
    ac: number;
    cpi: number | null;
    spi: number | null;
    eac: number | null;
    percentComplete: number | null;
    tasksDone: number;
    tasksTotal: number;
  } | null;
  charter: {
    purpose: string;
    sponsor: string | null;
    success: string | null;
    approval: { status: "pending" | "approved" | "changes_requested"; responderName: string | null } | null;
  } | null;
};

export type CostEntry = {
  id: string;
  description: string;
  amount: number;
  incurred_date: string;
  created_at: string;
  /** Redesign (draft): the budget line this entry is sorted into, if any. */
  budget_line_id?: string | null;
};

/** Redesign (draft): one category of a project's budget. */
export type BudgetLine = {
  id: string;
  category: string;
  planned: number;
  /** Promised (e.g. a signed order) but not yet spent. */
  committed: number;
  /** Live spending entries sorted into this line. Absent on a line the server just wrote. */
  spent?: number;
  sortOrder: number;
};

export type BudgetData = {
  budgetAtCompletion: number | null;
  contingencyReserve: number | null;
  /** Redesign (draft): 1-12, the month the fiscal year starts; null = calendar years. */
  fiscalYearStartMonth?: number | null;
  budgetLines?: BudgetLine[];
  costEntries: CostEntry[];
  taskStats: { totalTasks: number; doneTasks: number; dueTasks: number };
  metrics: {
    pvPercent: number | null;
    evPercent: number | null;
    ac: number;
    pv: number | null;
    ev: number | null;
    cv: number | null;
    sv: number | null;
    cpi: number | null;
    spi: number | null;
    eac: number | null;
    vac: number | null;
    tcpi: number | null;
  };
};

export type PortfolioProjectSummary = {
  id: string;
  name: string;
  stage: ProjectStage;
  /** R3: whether the viewer owns the project (drives the stated line's
   *  attribution). Absent on older payloads/fixtures. */
  isOwner?: boolean;
  /** When the project was marked closed; null/absent while it is open. */
  closed_at?: string | null;
  nextUp: string | null;
  /** v158: the tab the nextUp checklist item lives on, so the hint can link straight to it. */
  nextUpTab?: string | null;
  escalations: string[];
  totalTasks: number;
  doneTasks: number;
  overdueTasks: number;
  openRisks: number;
  highRisks: number;
  openIssues: number;
  highIssues: number;
  cpi: number | null;
  spi: number | null;
  /** v164: the raw budget figures behind the EVM ratios (budget at
   *  completion, and actual cost logged), for the Dashboard's variance
   *  bars and Budget Used gauge. Optional: older payloads and fixtures
   *  built before v164 do not carry them. */
  bac?: number | null;
  ac?: number;
  /** v164: the project's planned window from its roadmap (earliest and
   *  latest roadmap dates, YYYY-MM-DD), for the Time Used gauge. Null
   *  when the roadmap carries no dates. */
  plannedStart?: string | null;
  plannedEnd?: string | null;
  objectivesCount: number;
  avgObjectiveProgress: number | null;
  /** The engine verdict (R3): the one status every surface headlines.
   *  A stated check-in status never outranks it — see statedHealth. */
  health: "on_track" | "at_risk" | "off_track";
  /** R3: the engine's score behind the verdict (payload only — never
   *  displayed) and the reason codes the verdict was computed from,
   *  the single source for every surface's reason phrases. Optional:
   *  fixtures built before R3 do not carry them. */
  healthScore?: number;
  healthReasons?: HealthReason[];
  /** The human-stated status (v143): health of the project's most recent
   *  status update that carried one, and when it was stated. Null when
   *  nobody has stated one yet. Absent on older payloads. */
  statedHealth?: "on_track" | "at_risk" | "off_track" | null;
  statedAt?: string | null;
};

export type PortfolioData = {
  kpis: {
    activeProjects: number;
    atRiskProjects: number;
    offTrackProjects: number;
    overdueTasks: number;
    openRisks: number;
    openIssues: number;
    highIssues: number;
    totalObjectives: number;
    objectivesOnTrack: number;
    objectivesAtRisk: number;
    objectivesOffTrack: number;
    objectivesAchieved: number;
    avgObjectiveProgress: number | null;
  };
  taskStatusBreakdown: { status: Task["status"]; count: number }[];
  issueSeverityBreakdown: { severity: Issue["severity"]; count: number }[];
  projects: PortfolioProjectSummary[];
  upcomingMilestones: { id: string; title: string; date: string; status: RoadmapItem["status"]; projectId: string; projectName: string }[];
  /** Open milestones with no date set: they exist but can never be "upcoming". */
  undatedMilestones: number;
  /** v164: every still-open decision request across the visible projects
   *  (closed projects excluded), oldest first. Optional in the type for
   *  the same reason as the summary fields above; the API always sends it. */
  openDecisions?: PortfolioDecision[];
  /** v164: not-resolved risks across the visible projects (closed
   *  projects excluded), in log order; surfaces sort by exposure. */
  openRisks?: PortfolioRisk[];
  /** v164: not-resolved issues across the visible projects (closed
   *  projects excluded), newest first. */
  openIssues?: PortfolioIssue[];
};

/** v164: one open decision request in the cross-project portfolio payload
 *  -- the weekly-sync ask shape, plus the public token so the Decisions
 *  view can offer Copy link / Nudge like the per-project card. */
export type PortfolioDecision = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  context: string | null;
  deadline: string | null;
  createdAt: string;
  recipients: string[];
  publicToken: string;
};

/** v164: one not-resolved risk in the cross-project portfolio payload.
 *  Field names mirror src/lib/riskExposure.ts's SortableRisk (snake_case
 *  scores) so the shared comparator reads it directly. */
export type PortfolioRisk = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  probability: Risk["probability"];
  impact: Risk["impact"];
  probability_score: number | null;
  impact_score: number | null;
  status: Risk["status"];
  ownerName: string | null;
  created_at: string;
};

/** v164: one not-resolved issue in the cross-project portfolio payload. */
export type PortfolioIssue = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  severity: Issue["severity"];
  status: Issue["status"];
  ownerName: string | null;
  createdAt: string;
};

export type BriefingDecision = { id: string; title: string; projectId: string; projectName: string; deadline: string | null };

export type MyTodayData = {
  briefingDecisions?: BriefingDecision[] | null;
  tasks: {
    id: string;
    title: string;
    status: Task["status"];
    owner_name: string | null;
    owner_user_id?: string | null;
    due_date: string | null;
    start_date: string | null;
    project_id: string;
    project_name: string;
    project_stage: string;
    /** Hours of work, when estimated. Absent before redesign-04's migration. */
    effort_hours?: number | null;
  }[];
  recentlyDone: { id: string; updated_at: string }[];
  truncated: boolean;
  // R6: which owner resolution applies to this payload ("legacy" until
  // Flip 2). Absent on older payloads — treat as legacy.
  owner_resolution?: "legacy" | "member_first";
};

export type CalendarItemKind = "task" | "milestone" | "decision";

/** One dated thing on the Dashboard calendar, from /api/my-calendar. */
export type CalendarItem = {
  id: string;
  kind: CalendarItemKind;
  /** YYYY-MM-DD in the viewer's own timezone (decisions without a deadline use their UTC created date). */
  date: string;
  title: string;
  /** Task/roadmap status; decisions are always "open" (resolved ones are not returned). */
  status: string;
  /** Decisions only: the YYYY-MM-DD the request was raised, for "waiting the oldest for N days". */
  created_date?: string;
  project_id: string;
  project_name: string;
};

export type MyCalendarData = {
  items: CalendarItem[];
  from: string;
  to: string;
};

/** One project's line on the Weekly sync page, from /api/weekly-sync. */
export type WeeklySyncProject = {
  id: string;
  name: string;
  /** Computed health, identical to the portfolio's verdict for the project. */
  health: "on_track" | "at_risk" | "off_track";
  /** R3: the engine's score (payload only) and reason codes, as on the
   *  portfolio payload. Optional on pre-R3 fixtures. */
  healthScore?: number;
  healthReasons?: HealthReason[];
  /** The human-stated status (v143): health of the project's most recent
   *  status update that carried one, and when it was stated. Null when
   *  nobody has stated one yet. */
  statedHealth: "on_track" | "at_risk" | "off_track" | null;
  statedAt: string | null;
  /** Most recent activity_log timestamp for the project, or null when the
   *  project has no recorded activity. */
  lastActivityAt: string | null;
  /** Open leaf tasks past their due date. */
  overdueTasks: number;
  /** Open decision requests. */
  openDecisions: number;
  /** v215 (audience reports): the sponsor figures. bac is the project's
   *  budget at completion (null when no budget is set); spent is the sum
   *  of its cost entries; cpi/spi/forecast/percentComplete come from the
   *  one shared EVM, so they match the project's own status report. */
  bac?: number | null;
  spent?: number;
  cpi?: number | null;
  spi?: number | null;
  forecast?: number | null;
  percentComplete?: number | null;
  tasksDone?: number;
  tasksTotal?: number;
  /** High-exposure risks still open, and up to three of their titles. */
  highRisks?: number;
  openRisks?: number;
  topRisks?: string[];
  /** Scope changes still awaiting a decision (status 'proposed'). */
  pendingChanges?: number;
  pendingChangeTitles?: string[];
};

/** One open decision request in the sync page's "Asks to sort" queue. */
export type WeeklySyncAsk = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  context: string | null;
  /** YYYY-MM-DD, or null when no date was set. */
  deadline: string | null;
  createdAt: string;
  /** Names of the stakeholders the decision is waiting on; empty when none recorded. */
  recipients: string[];
};

/** One upcoming milestone in the sync payload (v215). */
export type WeeklySyncMilestone = {
  projectId: string;
  projectName: string;
  title: string;
  /** YYYY-MM-DD. */
  date: string;
};

/** One overdue leaf task in the sync payload (v215): the team report's depth. */
export type WeeklySyncOverdueTask = {
  projectId: string;
  projectName: string;
  title: string;
  /** The resolved owner name ("Unassigned" when nobody is named). */
  owner: string;
  /** YYYY-MM-DD. */
  dueDate: string;
};

export type SyncTemplate = {
  id: string;
  audience: "team" | "executive" | "sponsor";
  name: string;
  sections: { order: string[]; off: string[] };
  created_at: string;
  updated_at: string;
};

export type WeeklySyncData = {
  projects: WeeklySyncProject[];
  asks: WeeklySyncAsk[];
  /** v215: milestones ahead across the portfolio, soonest first (max 5). */
  milestones?: WeeklySyncMilestone[];
  /** v215: open leaf tasks past due, most overdue first (max 50). */
  overdueTasks?: WeeklySyncOverdueTask[];
};

/** Global search (v159): name/title matches across everything the user can
 * see, grouped by type. Non-project hits carry their project so the palette
 * can say where each one lives and link to the right tab. */
export type SearchResults = {
  projects: { id: string; name: string }[];
  tasks: { id: string; title: string; projectId: string; projectName: string }[];
  decisions: { id: string; title: string; projectId: string; projectName: string }[];
  risks: { id: string; title: string; projectId: string; projectName: string }[];
};

/** One open leaf task in the Workload grid, from /api/workload. */
export type WorkloadTask = {
  /** The task's owner: its trimmed owner_name, else the linked stakeholder's
   *  name, else "Unassigned" (resolved server-side, in that order). */
  owner: string;
  /** YYYY-MM-DD, or null when the task has no due date. */
  dueDate: string | null;
  projectId: string;
  projectName: string;
  /** The project's computed health, identical to the portfolio's verdict. */
  projectHealth: "on_track" | "at_risk" | "off_track";
  /** Redesign (draft): estimated hours; null = not estimated. */
  effortHours?: number | null;
  /** Redesign: the task itself, and its start date (YYYY-MM-DD) when set. */
  id?: string;
  title?: string;
  startDate?: string | null;
};

/** Redesign (draft): days off for one person, or for everyone (person null: a holiday). Dates are YYYY-MM-DD, inclusive. */
export type TimeOff = { id: string; person: string | null; startDate: string; endDate: string; note: string | null };

/** Redesign (draft): the weekly hours this account has set for one person. */
export type WorkloadCapacity = { person: string; hoursPerWeek: number };

/** One roadmap milestone inside the Workload grid's four-week window. */
export type WorkloadMilestone = {
  /** YYYY-MM-DD. */
  date: string;
  title: string;
  /** v209: the owning project, so the Workload strip can link to its Roadmap. */
  projectId: string;
  projectName: string;
};

export type WorkloadData = {
  tasks: WorkloadTask[];
  milestones: WorkloadMilestone[];
  /** YYYY-MM-DD: the Sunday the grid's four weeks start from (server-anchored). */
  windowStart: string;
  /** Redesign (draft): weekly hours per person, as this account set them. */
  capacity?: WorkloadCapacity[];
  /** Redesign (draft): days off and holidays touching the four-week window. */
  timeOff?: TimeOff[];
};

/** Redesign (Programs, mockup R28; draft): a named group of projects shared
 *  with a whole workspace. `projects` holds only the ones the viewer can open. */
export type Program = {
  id: string;
  workspaceId: string;
  workspaceName: string;
  name: string;
  description: string | null;
  leadUserId: string | null;
  leadName: string | null;
  /** Workspace Admins create, rename and fill programs. */
  canManage: boolean;
  projects: { id: string; name: string; stage: ProjectStage | null; closedAt: string | null }[];
};
export type ProgramsData = { programs: Program[]; teams: { id: string; name: string; canManage: boolean }[] };
export type ProgramPatch = { name?: string; description?: string | null; leadUserId?: string | null; addProjectIds?: string[]; removeProjectIds?: string[]; restore?: boolean };

/** Redesign (Reports, mockup R6; draft): a project report emailed on a schedule. */
export type ReportSchedule = {
  id: string;
  projectId: string;
  createdBy: string;
  createdByName: string;
  audience: "sponsor" | "team" | "client" | "me";
  sections: string[];
  frequency: "weekly" | "monthly";
  weekday: number | null;
  monthDay: number | null;
  /** "Every Friday", "Monthly, on the 1st" */
  when: string;
  note: string | null;
  /** YYYY-MM-DD in the creator's time zone, or null before the first send. */
  lastSentOn: string | null;
  /** Plain words about the last attempt, e.g. "sent to 2 of 2". */
  lastResult: string | null;
  paused: boolean;
  canManage: boolean;
  recipients: string[];
  /** Addresses that used the unsubscribe link; they are never re-added. */
  unsubscribed: string[];
};
export type ReportScheduleInput = {
  audience: string; sections: string[]; recipients: string[]; note?: string | null;
  frequency?: "weekly" | "monthly"; weekday?: number; monthDay?: number;
};

export type NotificationItem = {
  id: string;
  type: "decision_response" | "feedback_update" | "feedback_inbox" | "project_activity";
  text: string;
  at: string | null;
  unread: boolean;
  to: string;
  projectId?: string;
  projectName?: string;
};
export type InboxReply = { id: string; text: string; at: string; author: string };
export type InboxThread = { replies: InboxReply[]; canReply: boolean };

export type NotificationsResponse = { items: NotificationItem[]; whatsNewSeen: string | null };

export const api = {
  register: (email: string, password: string, ref?: string) =>
    // R4 (plan §3.3 T1): the browser's IANA zone rides along and is
    // stored at signup — detected, never asked.
    request<{ user: User }>("/auth/register", { method: "POST", body: JSON.stringify({ email, password, acceptedTerms: true, ...(ref ? { ref } : {}), ...(detectedZone() ? { timezone: detectedZone() } : {}) }) }),
  verifyEmail: (token: string) =>
    request<{ ok: true; email: string; founding: boolean }>("/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) }),
  resendVerification: () =>
    request<{ ok: true; email?: string; alreadyVerified?: boolean }>("/auth/resend-verification", { method: "POST" }),
  changeUnverifiedEmail: (email: string) =>
    request<{ ok: true; email: string; verificationEmailSent: boolean }>("/account", { method: "PATCH", body: JSON.stringify({ action: "change-email", email }) }),
  login: (email: string, password: string) =>
    // R4 (plan §3.3 T2): the detected zone rides along so the server can
    // fill a still-NULL stored timezone (never overwriting a set one).
    // `timezoneFilled` in the response says whether that fill happened.
    request<{ user: User; timezoneFilled?: boolean }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password, ...(detectedZone() ? { timezone: detectedZone() } : {}) }) }),
  logout: () => request<{ ok: true }>("/auth/logout", { method: "POST" }),
  me: () => request<{ user: User | null }>("/auth/me"),
  forgotPassword: (email: string) =>
    request<{ ok: true; message: string }>("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
  resetPassword: (token: string, password: string) =>
    request<{ user: User }>("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) }),

  /** Public. How many founding-member spots are left (served by founding-status.mts). */
  foundingStatus: () =>
    request<{ cap: number; claimed: number; remaining: number; full: boolean }>("/founding-status"),

  joinWaitlist: (email: string) =>
    request<{ ok: true; message: string }>("/waitlist", { method: "POST", body: JSON.stringify({ email }) }),
  listWaitlist: () => request<{ signups: WaitlistSignup[] }>("/waitlist"),
  markWaitlistInvited: (id: string) =>
    request<{ signup: WaitlistSignup }>("/waitlist", { method: "PATCH", body: JSON.stringify({ id }) }),
  deleteWaitlistSignup: (id: string) => request<{ ok: true }>(`/waitlist?id=${id}`, { method: "DELETE" }),
  listFoundingMembers: () => request<{ members: FoundingMember[] }>("/founding-members"),
  adminBroadcastOverview: () =>
    request<{ audience: number; recent: BroadcastProgress[] }>("/admin-broadcast"),
  adminBroadcastTest: (subject: string, body: string) =>
    request<{ ok: true; sentTo: string }>("/admin-broadcast", { method: "POST", body: JSON.stringify({ action: "test", subject, body }) }),
  adminBroadcastSend: (subject: string, body: string, holdCheckin: boolean, force = false) =>
    request<{ progress: BroadcastProgress; rateLimited: boolean }>("/admin-broadcast", { method: "POST", body: JSON.stringify({ action: "send", subject, body, holdCheckin, force }) }),
  adminBroadcastContinue: (broadcastId: string, retry = false) =>
    request<{ progress: BroadcastProgress; rateLimited: boolean }>("/admin-broadcast", { method: "POST", body: JSON.stringify({ action: retry ? "retry" : "continue", broadcastId }) }),
  adminListAccounts: (scope: "founding" | "all") =>
    request<{ accounts: AdminAccount[]; summary: AdminAccountsSummary }>(`/admin-accounts?scope=${scope}`),
  adminPreviewRemoval: (userId: string) =>
    request<{ preview: AccountRemovalPreview }>(`/admin-accounts?preview=${encodeURIComponent(userId)}`),
  adminRemoveFounding: (userId: string) =>
    request<{ ok: true }>("/admin-accounts", { method: "POST", body: JSON.stringify({ userId, action: "remove-founding" }) }),
  adminDeleteAccount: (userId: string, confirmEmail: string) =>
    request<{ ok: true }>("/admin-accounts", { method: "POST", body: JSON.stringify({ userId, action: "delete", confirmEmail }) }),
  adminListUserProjects: (userId: string) =>
    request<{ owner: { id: string; email: string; display_name: string | null }; projects: AdminUserProject[] }>(`/admin-project-view?userId=${encodeURIComponent(userId)}`),
  adminGetProjectSnapshot: (projectId: string) =>
    request<AdminProjectSnapshot>(`/admin-project-view?projectId=${encodeURIComponent(projectId)}`),
  adminDocumentDownloadUrl: (projectId: string, documentId: string) =>
    `${BASE}/admin-project-view?projectId=${encodeURIComponent(projectId)}&documentId=${encodeURIComponent(documentId)}`,
  adminGetFounderHub: () =>
    request<FounderHubData>("/admin-founder-hub"),

  importProjectTasks: (id: string, name: string, tasks: { title: string; dueDate: string; description: string }[]) =>
    request<{ project: { id: string; name: string } }>("/project-import", { method: "POST", body: JSON.stringify({ id, name, tasks }) }),
  listProjects: () => request<{ projects: Project[] }>("/projects"),
  listDeletedProjects: () => request<{ projects: Project[] }>("/projects?deleted=true"),
  createProject: (name: string, description?: string, seedExample?: boolean, setup?: { size?: ProjectSize; approach?: ProjectApproach; template?: string; charterDraft?: Pick<Charter, "purpose" | "success"> }) =>
    request<{ project: Project; templateApplied?: boolean }>("/projects", { method: "POST", body: JSON.stringify({ name, description, seedExample, ...setup }) }),
  getProject: (id: string) => request<{ project: Project }>(`/project?id=${id}`),
  updateProject: (id: string, patch: {
    name?: string; description?: string; ccb_enabled?: boolean;
    closureChecklist?: Record<string, boolean>; closureNotes?: string; stage?: ProjectStage;
    size?: ProjectSize; approach?: ProjectApproach; show_all_tabs?: boolean; extra_tabs?: string; charter?: Charter; tolerances?: Tolerances; stage_gates?: boolean;
    charterOriginalDocumentId?: string | null;
  }) =>
    request<{ project: Project }>("/project", { method: "PATCH", body: JSON.stringify({ id, ...patch }) }),
  getStageGate: (projectId: string) =>
    request<{ gate: StageGate | null }>(`/stage-gate?projectId=${projectId}`),
  requestStageGate: (projectId: string, from: ProjectStage, to: ProjectStage) =>
    request<{ gate: StageGate }>("/stage-gate", { method: "POST", body: JSON.stringify({ projectId, from, to }) }),
  getCharterApproval: (projectId: string) =>
    request<{ approval: CharterApproval | null }>(`/charter-approval?projectId=${projectId}`),
  requestCharterApproval: (projectId: string) =>
    request<{ approval: CharterApproval }>("/charter-approval", { method: "POST", body: JSON.stringify({ projectId }) }),
  getBaseline: (projectId: string) => request<BaselineData>(`/baseline?projectId=${projectId}`),
  lockBaseline: (projectId: string) =>
    request<BaselineData>("/baseline", { method: "POST", body: JSON.stringify({ projectId }) }),
  deleteProject: (id: string) => request<{ ok: true }>(`/project?id=${id}`, { method: "DELETE" }),
  restoreProject: (id: string) =>
    request<{ project: Project }>("/project", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),
  // v228.1: the charter's own delete/restore are explicit actions on the
  // project endpoint (an ordinary PATCH with charter: null stays refused).
  deleteCharter: (id: string) =>
    request<{ ok: true }>("/project", { method: "PATCH", body: JSON.stringify({ id, deleteCharter: true }) }),
  restoreCharter: (id: string) =>
    request<{ project: Project }>("/project", { method: "PATCH", body: JSON.stringify({ id, restoreCharter: true }) }),
  setProjectClosed: (id: string, closed: boolean) =>
    request<{ project: Project }>("/project", {
      method: "PATCH", body: JSON.stringify(closed ? { id, closeProject: true } : { id, reopenProject: true }),
    }),

  listStakeholders: (projectId: string) =>
    request<{ stakeholders: Stakeholder[] }>(`/stakeholders?projectId=${projectId}`),
  createStakeholder: (projectId: string, name: string, email?: string, role?: string, phone?: string, powerLevel?: string, interestLevel?: string) =>
    request<{ stakeholder: Stakeholder }>("/stakeholders", {
      method: "POST",
      body: JSON.stringify({ projectId, name, email, role, phone, powerLevel, interestLevel }),
    }),
  updateStakeholder: (id: string, patch: Partial<Pick<Stakeholder, "name" | "role" | "email" | "phone" | "power_level" | "interest_level" | "preferred_contact" | "notes">>) =>
    request<{ stakeholder: Stakeholder }>("/stakeholders", {
      method: "PATCH",
      body: JSON.stringify({
        id, name: patch.name, role: patch.role, email: patch.email,
        // The newer contact fields are only sent when the caller set them; an
        // empty string or null clears the value on the server.
        ...("phone" in patch ? { phone: patch.phone ?? "" } : {}),
        ...("power_level" in patch ? { powerLevel: patch.power_level ?? "" } : {}),
        ...("interest_level" in patch ? { interestLevel: patch.interest_level ?? "" } : {}),
        ...("preferred_contact" in patch ? { preferredContact: patch.preferred_contact ?? "" } : {}),
        ...("notes" in patch ? { notes: patch.notes ?? "" } : {}),
      }),
    }),
  deleteStakeholder: (id: string) => request<{ ok: true }>(`/stakeholders?id=${id}`, { method: "DELETE" }),
  restoreStakeholder: (id: string) =>
    request<{ ok: true }>("/stakeholders", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  listTasks: (projectId: string) => request<{ tasks: Task[] }>(`/tasks?projectId=${projectId}`),
  createTask: (projectId: string, title: string, ownerName?: string, dueDate?: string, parentTaskId?: string, startDate?: string, status?: Task["status"], description?: string, phaseId?: string, stakeholderId?: string | null, ownerUserId?: string | null) =>
    request<{ task: Task }>("/tasks", {
      method: "POST",
      body: JSON.stringify({ projectId, title, ownerName, dueDate, parentTaskId, startDate, status, description, phaseId, stakeholderId, ...(ownerUserId !== undefined ? { ownerUserId } : {}) }),
    }),
  updateTask: (id: string, patch: Partial<Pick<Task, "status" | "title" | "owner_name" | "owner_user_id" | "due_date" | "parent_task_id" | "start_date" | "description" | "roadmap_item_id" | "priority" | "stakeholder_id" | "effort_hours">>) =>
    request<{ task: Task }>("/tasks", {
      method: "PATCH",
      body: JSON.stringify({
        id, status: patch.status, title: patch.title, ownerName: patch.owner_name,
        // R6: the picker writes the member reference alongside the name;
        // only sent when the caller set it (an explicit null unlinks).
        ...("owner_user_id" in patch ? { ownerUserId: patch.owner_user_id } : {}),
        dueDate: patch.due_date, parentTaskId: patch.parent_task_id, startDate: patch.start_date,
        description: patch.description,
        // Only sent when the caller set it; an explicit null unlinks the phase.
        ...("roadmap_item_id" in patch ? { phaseId: patch.roadmap_item_id } : {}),
        // Same for priority: an explicit null clears it.
        ...("priority" in patch ? { priority: patch.priority } : {}),
        // Redesign (draft): an explicit null clears the estimate.
        ...("effort_hours" in patch ? { effortHours: patch.effort_hours } : {}),
        // Same for the stakeholder owner (v162): an explicit null unassigns it.
        ...("stakeholder_id" in patch ? { stakeholderId: patch.stakeholder_id } : {}),
      }),
    }),
  deleteTask: (id: string) => request<{ ok: true }>(`/tasks?id=${id}`, { method: "DELETE" }),
  restoreTask: (id: string) =>
    request<{ ok: true }>("/tasks", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  // RAID-to-task cross-linking (a risk/issue naming the task(s) it blocks).
  // Fetched whole per project, like tasks/risks/issues themselves.
  listRaidTaskLinks: (projectId: string) =>
    request<{ riskLinks: RiskTaskLink[]; issueLinks: IssueTaskLink[] }>(`/raid-task-links?projectId=${projectId}`),
  linkRaidToTask: (projectId: string, sourceType: "risk" | "issue", sourceId: string, taskId: string) =>
    request<{ link: RiskTaskLink | IssueTaskLink }>("/raid-task-links", {
      method: "POST",
      body: JSON.stringify({ projectId, sourceType, sourceId, taskId }),
    }),
  unlinkRaidFromTask: (id: string, sourceType: "risk" | "issue") =>
    request<{ ok: true }>(`/raid-task-links?id=${id}&sourceType=${sourceType}`, { method: "DELETE" }),

  // Simple task "depends on" task link (quick win, not the full Gantt
  // dependency build). Fetched whole per project, same shape as the RAID
  // task links above.
  listTaskDependencies: (projectId: string) =>
    request<{ links: TaskTaskLink[] }>(`/task-dependencies?projectId=${projectId}`),
  addTaskDependency: (projectId: string, taskId: string, dependsOnTaskId: string) =>
    request<{ link: TaskTaskLink }>("/task-dependencies", {
      method: "POST",
      body: JSON.stringify({ projectId, taskId, dependsOnTaskId }),
    }),
  removeTaskDependency: (id: string) =>
    request<{ ok: true }>(`/task-dependencies?id=${id}`, { method: "DELETE" }),

  createStatusUpdate: (projectId: string, body: string, health?: "on_track" | "at_risk" | "off_track") =>
    request<{ statusUpdate: unknown }>("/status-updates", {
      method: "POST",
      body: JSON.stringify(health ? { projectId, body, health } : { projectId, body }),
    }),
  updateStatusUpdate: (id: string, patch: { body?: string; health?: "on_track" | "at_risk" | "off_track" | null }) =>
    request<{ statusUpdate: unknown }>("/status-updates", {
      method: "PATCH",
      body: JSON.stringify({ id, ...patch }),
    }),
  deleteStatusUpdate: (id: string) => request<{ ok: true }>(`/status-updates?id=${id}`, { method: "DELETE" }),

  listDecisions: (projectId: string) => request<{ decisions: Decision[] }>(`/decisions?projectId=${projectId}`),
  createDecision: (
    projectId: string,
    title: string,
    context: string,
    options: string[],
    deadline: string | undefined,
    stakeholderIds: string[],
    ownerStakeholderId?: string | null
  ) =>
    request<{ decision: Decision; shareUrl: string }>("/decisions", {
      method: "POST",
      body: JSON.stringify({ projectId, title, context, options, deadline, stakeholderIds, ownerStakeholderId }),
    }),
  // Redesign (Meetings, R30): a decision made in a meeting, in one sentence; saved as decided.
  recordMeetingDecision: (projectId: string, meetingId: string, decided: string) =>
    request<{ decision: { id: string; title: string } }>("/decisions", {
      method: "POST",
      body: JSON.stringify({ projectId, meetingId, decided }),
    }),
  deleteDecision: (id: string) => request<{ ok: true }>(`/decisions?id=${id}`, { method: "DELETE" }),
  restoreDecision: (id: string) =>
    request<{ ok: true }>("/decisions", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),
  // v151 (Part D): confirm an existing response as the outcome, or record
  // an outcome directly. Only this resolves the decision.
  // Redesign (Meetings, R30): meetingId links it to the meeting where it was settled.
  confirmDecision: (id: string, confirm: ({ recordId: string } | { chosenOption: string }) & { meetingId?: string }) =>
    request<{ ok: true }>("/decisions", { method: "PATCH", body: JSON.stringify({ id, action: "confirm", ...confirm }) }),
  // v175: "Stop sharing" -- rotates the decision's public token so the old
  // link dies at once; the response carries the fresh token to share instead.
  rotateDecisionShareLink: (id: string) =>
    request<{ ok: true; public_token: string; shareUrl: string }>("/decisions", {
      method: "PATCH",
      body: JSON.stringify({ id, action: "rotate-share" }),
    }),
  // Wave 2 (M1): edit an open decision in place -- the public token never
  // changes. deadline/ownerStakeholderId accept an explicit null to clear.
  updateDecision: (
    id: string,
    patch: { title?: string; context?: string | null; options?: string[]; deadline?: string | null; stakeholderIds?: string[]; ownerStakeholderId?: string | null }
  ) =>
    request<{ ok: true }>("/decisions", {
      method: "PATCH",
      body: JSON.stringify({ id, action: "edit", ...patch }),
    }),
  // v206: private notes on a decision -- its own action, because notes
  // save on resolved decisions too (the edit action refuses those).
  // A null or empty value clears the notes.
  updateDecisionNotes: (id: string, notes: string | null) =>
    request<{ ok: true }>("/decisions", {
      method: "PATCH",
      body: JSON.stringify({ id, action: "notes", notes }),
    }),
  // Wave 2 (M2): reopen a decided decision -- clears the confirmed outcome
  // and makes it answerable and editable again under the same link.
  reopenDecision: (id: string) =>
    request<{ ok: true }>("/decisions", {
      method: "PATCH",
      body: JSON.stringify({ id, action: "reopen" }),
    }),
  // Wave 2 (M2): remove one response from an open decision (a stray click
  // or a duplicate). Soft delete server-side; the decision itself stays.
  deleteDecisionRecord: (id: string, recordId: string) =>
    request<{ ok: true }>(`/decisions?id=${id}&recordId=${recordId}`, { method: "DELETE" }),

  listIssues: (projectId: string) => request<{ issues: Issue[] }>(`/issues?projectId=${projectId}`),
  createLinkedIssue: (projectId: string, sourceRiskId: string, requestId: string,
    title: string, description: string, severity: Issue["severity"], ownerName: string) =>
    request<{ issue: Issue }>("/issues", {
      method: "POST",
      body: JSON.stringify({ projectId, sourceRiskId, requestId, title, description, severity, ownerName }),
    }),
  createIssue: (projectId: string, title: string, description?: string, severity?: Issue["severity"], ownerName?: string, status?: Issue["status"]) =>
    request<{ issue: Issue }>("/issues", {
      method: "POST",
      body: JSON.stringify({ projectId, title, description, severity, ownerName, status }),
    }),
  updateIssue: (id: string, patch: Partial<Pick<Issue, "status" | "severity" | "resolution" | "owner_name" | "title" | "description">>) =>
    request<{ issue: Issue }>("/issues", {
      method: "PATCH",
      body: JSON.stringify({
        id, status: patch.status, severity: patch.severity, resolution: patch.resolution,
        ownerName: patch.owner_name, title: patch.title, description: patch.description,
      }),
    }),
  deleteIssue: (id: string) => request<{ ok: true }>(`/issues?id=${id}`, { method: "DELETE" }),
  restoreIssue: (id: string) =>
    request<{ ok: true }>("/issues", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  getRaidQueue: () => request<RaidQueue>("/raid-queue"),
  listRisks: (projectId: string) => request<{ risks: Risk[] }>(`/risks?projectId=${projectId}`),
  createRisk: (
    projectId: string,
    title: string,
    description?: string,
    probability?: Risk["probability"],
    impact?: Risk["impact"],
    mitigation?: string,
    ownerName?: string,
    status?: Risk["status"],
    probabilityScore?: number | null,
    impactScore?: number | null
  ) =>
    request<{ risk: Risk }>("/risks", {
      method: "POST",
      body: JSON.stringify({ projectId, title, description, probability, impact, mitigation, ownerName, status, probabilityScore, impactScore }),
    }),
  updateRisk: (id: string, patch: Partial<Pick<Risk, "status" | "probability" | "impact" | "mitigation" | "owner_name" | "title" | "description" | "probability_score" | "impact_score" | "next_review_date">>) =>
    request<{ risk: Risk }>("/risks", {
      method: "PATCH",
      body: JSON.stringify({
        id, status: patch.status, probability: patch.probability, impact: patch.impact,
        mitigation: patch.mitigation, ownerName: patch.owner_name, title: patch.title, description: patch.description,
        // v157: undefined keys drop out of the JSON, so a status-only patch
        // leaves the scores alone; an explicit null pair clears them.
        probabilityScore: patch.probability_score, impactScore: patch.impact_score, nextReviewDate: patch.next_review_date,
      }),
    }),
  deleteRisk: (id: string) => request<{ ok: true }>(`/risks?id=${id}`, { method: "DELETE" }),
  restoreRisk: (id: string) =>
    request<{ ok: true }>("/risks", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  getTrash: (projectId: string) => request<{ items: TrashItem[] }>(`/trash?projectId=${projectId}`),
  emptyTrash: (projectId: string) =>
    request<{ ok: true; deleted: number }>(`/trash?projectId=${projectId}`, { method: "DELETE" }),
  restoreItem: (entityType: TrashItem["entity_type"], id: string) => {
    const path: Record<TrashItem["entity_type"], string> = {
      task: "/tasks", issue: "/issues", risk: "/risks", stakeholder: "/stakeholders", decision: "/decisions",
      assumption: "/assumptions", dependency: "/dependencies",
      change_request: "/change-requests", lesson: "/lessons", meeting: "/meetings", document: "/documents",
      roadmap_item: "/roadmap", quality_item: "/quality", procurement_item: "/procurement",
      comm_plan_item: "/communications", compliance_item: "/compliance", objective: "/objectives",
      key_result: "/key-results", cost_entry: "/budget", status_update: "/status-updates",
      charter: "/project",
    };
    // v228.1: a charter restores through the project endpoint's own
    // restoreCharter action — { restore: true } there would restore the
    // project itself, not its charter.
    const body = entityType === "charter" ? { id, restoreCharter: true } : { id, restore: true };
    return request<{ ok: true }>(path[entityType], { method: "PATCH", body: JSON.stringify(body) });
  },

  listDocuments: (projectId: string) =>
    request<{ documents: ProjectDocument[]; storage: StorageUsage }>(`/documents?projectId=${projectId}`),
  listProjectFileRegister: (projectId: string) =>
    request<{ documents: ProjectDocument[] }>(`/documents?projectId=${encodeURIComponent(projectId)}&register=1`),
  listDocumentVersions: (id: string) =>
    fetchAndParse<{ versions: ProjectDocumentVersion[] }>(`/documents?history=${encodeURIComponent(id)}`, {}),
  uploadDocumentVersion: (projectId: string, documentId: string, revisionId: string, file: File, notes: string) => {
    const form = new FormData();
    form.append("projectId", projectId);
    form.append("documentId", documentId);
    form.append("revisionId", revisionId);
    form.append("file", file);
    if (notes) form.append("notes", notes);
    return uploadRequest<{ version: number }>("/documents", form);
  },
  listChangeRequestFiles: (projectId: string) =>
    fetchAndParse<{ documents: ProjectDocument[] }>(`/documents?projectId=${encodeURIComponent(projectId)}&metadataOnly=1`, {}),
  uploadDocument: (projectId: string, file: File) => {
    const form = new FormData();
    form.append("projectId", projectId);
    form.append("file", file);
    return uploadRequest<{ document: ProjectDocument }>("/documents", form);
  },
  deleteDocument: (id: string) => request<{ ok: true }>(`/documents?id=${id}`, { method: "DELETE" }),
  documentDownloadUrl: (id: string, version?: number) => `${BASE}/documents?id=${encodeURIComponent(id)}${version && version > 1 ? `&version=${version}` : ""}`,

  createCheckoutSession: (interval: "month" | "year") =>
    request<{ url: string }>("/create-checkout-session", { method: "POST", body: JSON.stringify({ interval }) }),
  createCheckoutSessionEmbedded: (interval: "month" | "year") =>
    request<{ clientSecret: string; publishableKey: string }>("/create-checkout-session", { method: "POST", body: JSON.stringify({ interval, ui: "embedded" }) }),
  billingStatus: () =>
    request<BillingStatus>("/billing-status"),
  createPortalSession: () => request<{ url: string }>("/create-portal-session", { method: "POST" }),

  listMeetingAgenda: (from: string) => request<MeetingAgenda>(`/meetings?agenda=1&from=${encodeURIComponent(from)}`),
  listMeetings: (projectId: string) => request<{ meetings: Meeting[] }>(`/meetings?projectId=${projectId}`),
  createMeeting: (
    projectId: string, title: string, meetingType: Meeting["meeting_type"],
    meetingDate?: string, attendees?: string, notes?: string, createdBy?: string
  ) =>
    request<{ meeting: Meeting }>("/meetings", {
      method: "POST",
      body: JSON.stringify({ projectId, title, meetingType, meetingDate, attendees, notes, createdBy }),
    }),
  updateMeeting: (
    id: string,
    patch: Partial<Pick<Meeting, "title" | "meeting_type" | "meeting_date" | "attendees" | "notes" | "action_items" | "agenda_items">> & { expectedAgendaItems?: MeetingAgendaItem[] }
  ) =>
    request<{ meeting: Meeting }>("/meetings", {
      method: "PATCH",
      body: JSON.stringify({
        id, title: patch.title, meetingType: patch.meeting_type, meetingDate: patch.meeting_date,
        attendees: patch.attendees, notes: patch.notes, actionItems: patch.action_items,
        agendaItems: patch.agenda_items, expectedAgendaItems: patch.expectedAgendaItems,
      }),
    }),
  deleteMeeting: (id: string) => request<{ ok: true }>(`/meetings?id=${id}`, { method: "DELETE" }),
  restoreMeeting: (id: string) =>
    request<{ ok: true }>("/meetings", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  setCcbReviewer: (projectId: string, memberId: string, isCcbReviewer: boolean) =>
    request<{ member: ProjectMember }>("/members", {
      method: "PATCH", body: JSON.stringify({ id: memberId, projectId, isCcbReviewer }),
    }),

  listChangeRequests: (projectId: string) => request<{ changeRequests: ChangeRequest[] }>(`/change-requests?projectId=${projectId}`),
  listChangeRequestsForReview: (projectId: string) =>
    request<{ changeRequests: ChangeRequest[]; review: ChangeRequestReview }>(`/change-requests?projectId=${projectId}&review=1`),
  reviewChangeRequest: (id: string, expectedUpdatedAt: string, reviewOutcome: "approved" | "rejected" | "sign-off") =>
    request<{ changeRequest: ChangeRequest }>("/change-requests", {
      method: "PATCH",
      body: JSON.stringify({ id, expectedUpdatedAt, ...(reviewOutcome === "sign-off" ? { ccbSignOff: true } : { reviewOutcome }) }),
    }),
  signChangeRequest: (id: string) =>
    request<{ changeRequest: ChangeRequest }>("/change-requests", { method: "PATCH", body: JSON.stringify({ id, ccbSignOff: true }) }),
  createChangeRequest: (
    projectId: string, title: string, description?: string, reason?: string,
    scheduleImpactDays?: number, budgetImpact?: number, requestedBy?: string, supportingDocumentIds?: string[]
  ) =>
    request<{ changeRequest: ChangeRequest }>("/change-requests", {
      method: "POST", body: JSON.stringify({ projectId, title, description, reason, scheduleImpactDays, budgetImpact, requestedBy, supportingDocumentIds }),
    }),
  updateChangeRequest: (
    id: string,
    patch: Partial<Pick<ChangeRequest, "status" | "title" | "description" | "reason" | "schedule_impact_days" | "budget_impact" | "requested_by" | "decided_by">> & { onlyIfProposed?: boolean; supportingDocumentIds?: string[] }
  ) =>
    request<{ changeRequest: ChangeRequest }>("/change-requests", {
      method: "PATCH",
      body: JSON.stringify({
        id, ...patch,
        scheduleImpactDays: patch.schedule_impact_days, budgetImpact: patch.budget_impact,
        requestedBy: patch.requested_by, decidedBy: patch.decided_by,
      }),
    }),
  deleteChangeRequest: (id: string) => request<{ ok: true }>(`/change-requests?id=${id}`, { method: "DELETE" }),
  restoreChangeRequest: (id: string) =>
    request<{ ok: true }>("/change-requests", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  listLessons: (projectId: string) => request<{ lessons: Lesson[] }>(`/lessons?projectId=${projectId}`),
  createLesson: (projectId: string, summary: string, category?: Lesson["category"], details?: string, ownerName?: string) =>
    request<{ lesson: Lesson }>("/lessons", {
      method: "POST", body: JSON.stringify({ projectId, summary, category, details, ownerName }),
    }),
  updateLesson: (id: string, patch: Partial<Pick<Lesson, "status" | "category" | "summary" | "details" | "owner_name">>) =>
    request<{ lesson: Lesson }>("/lessons", {
      method: "PATCH", body: JSON.stringify({ id, ...patch, ownerName: patch.owner_name }),
    }),
  deleteLesson: (id: string) => request<{ ok: true }>(`/lessons?id=${id}`, { method: "DELETE" }),
  restoreLesson: (id: string) =>
    request<{ ok: true }>("/lessons", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  listAssumptions: (projectId: string) => request<{ assumptions: Assumption[] }>(`/assumptions?projectId=${projectId}`),
  createAssumption: (projectId: string, statement: string, notes?: string, ownerName?: string, status?: Assumption["status"], checkBy?: string) =>
    request<{ assumption: Assumption }>("/assumptions", {
      method: "POST", body: JSON.stringify({ projectId, statement, notes, ownerName, status, checkBy }),
    }),
  updateAssumption: (id: string, patch: Partial<Pick<Assumption, "status" | "statement" | "notes" | "owner_name" | "check_by">>) =>
    request<{ assumption: Assumption }>("/assumptions", {
      method: "PATCH", body: JSON.stringify({ id, ...patch, ownerName: patch.owner_name, checkBy: patch.check_by }),
    }),
  deleteAssumption: (id: string) => request<{ ok: true }>(`/assumptions?id=${id}`, { method: "DELETE" }),
  restoreAssumption: (id: string) =>
    request<{ ok: true }>("/assumptions", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  listDependencies: (projectId: string) => request<{ dependencies: Dependency[] }>(`/dependencies?projectId=${projectId}`),
  createDependency: (
    projectId: string, title: string, description?: string,
    direction?: Dependency["direction"], ownerName?: string, neededBy?: string, status?: Dependency["status"]
  ) =>
    request<{ dependency: Dependency }>("/dependencies", {
      method: "POST", body: JSON.stringify({ projectId, title, description, direction, ownerName, neededBy, status }),
    }),
  updateDependency: (id: string, patch: Partial<Pick<Dependency, "status" | "title" | "description" | "direction" | "owner_name" | "needed_by">>) =>
    request<{ dependency: Dependency }>("/dependencies", {
      method: "PATCH", body: JSON.stringify({ id, ...patch, ownerName: patch.owner_name, neededBy: patch.needed_by }),
    }),
  deleteDependency: (id: string) => request<{ ok: true }>(`/dependencies?id=${id}`, { method: "DELETE" }),
  restoreDependency: (id: string) =>
    request<{ ok: true }>("/dependencies", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  listQuality: (projectId: string, editor = false) =>
    request<{ qualityItems: QualityItem[]; canEdit?: boolean; retests?: QualityRetest[] }>(`/quality?projectId=${projectId}${editor ? "&editor=1" : ""}`),
  createQuality: (projectId: string, title: string, description?: string, category?: QualityItem["category"], ownerName?: string, status?: QualityItem["status"], requiredForClose?: boolean) =>
    request<{ qualityItem: QualityItem }>("/quality", {
      method: "POST", body: JSON.stringify({ projectId, title, description, category, ownerName, status, requiredForClose }),
    }),
  updateQuality: (id: string, patch: Partial<Pick<QualityItem, "status" | "title" | "description" | "category" | "owner_name" | "required_for_close">>) =>
    request<{ qualityItem: QualityItem }>("/quality", {
      method: "PATCH", body: JSON.stringify({ id, ...patch, ownerName: patch.owner_name, requiredForClose: patch.required_for_close }),
    }),
  setQualityCorrectiveAction: (id: string, action: string, owner: string) =>
    request<{ qualityItem: QualityItem }>("/quality", {
      method: "PATCH", body: JSON.stringify({ id, correctiveAction: action, correctiveOwner: owner }),
    }),
  recordQualityRetest: (id: string, retestId: string, result: QualityRetest["result"], notes: string) =>
    request<{ qualityItem: QualityItem; retest: QualityRetest }>("/quality", {
      method: "PATCH", body: JSON.stringify({ id, retestId, retestResult: result, retestNotes: notes }),
    }),
  saveQualityException: (id: string, exceptionId: string, action: "request" | "approve" | "decline", note: string) =>
    request<{ exception: QualityException }>("/quality", {
      method: "PATCH", body: JSON.stringify({ id, exceptionId, exceptionAction: action, exceptionNote: note }),
    }),
  deleteQuality: (id: string) => request<{ ok: true }>(`/quality?id=${id}`, { method: "DELETE" }),

  listProcurement: (projectId: string) => request<{ procurementItems: ProcurementItem[] }>(`/procurement?projectId=${projectId}`),
  createProcurement: (
    projectId: string, vendorName: string, description?: string, category?: ProcurementItem["category"],
    ownerName?: string, status?: ProcurementItem["status"], cost?: number | null, startDate?: string, endDate?: string,
    vendorCategory?: string, vendorSubcategory?: string, role?: string,
  ) =>
    request<{ procurementItem: ProcurementItem }>("/procurement", {
      method: "POST", body: JSON.stringify({ projectId, vendorName, description, category, ownerName, status, cost, startDate, endDate, vendorCategory, vendorSubcategory, role }),
    }),
  updateProcurement: (id: string, patch: Partial<Pick<ProcurementItem, "status" | "vendor_name" | "description" | "category" | "owner_name" | "cost" | "start_date" | "end_date" | "vendor_category" | "vendor_subcategory" | "role">>) =>
    request<{ procurementItem: ProcurementItem }>("/procurement", {
      method: "PATCH",
      body: JSON.stringify({
        id, ...patch, vendorName: patch.vendor_name, ownerName: patch.owner_name,
        startDate: patch.start_date, endDate: patch.end_date,
        vendorCategory: patch.vendor_category, vendorSubcategory: patch.vendor_subcategory, role: patch.role,
      }),
    }),
  deleteProcurement: (id: string) => request<{ ok: true }>(`/procurement?id=${id}`, { method: "DELETE" }),
  restoreProcurement: (id: string) =>
    request<{ ok: true }>("/procurement", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  listCommPlan: (projectId: string) => request<{ commPlanItems: CommPlanItem[]; canEdit?: boolean }>(`/communications?projectId=${projectId}`),
  listSentCommunications: (projectId: string) =>
    request<{ sentUpdates: SentCommunication[] }>(`/communications?projectId=${projectId}&history=1`),
  recordSentCommunication: (projectId: string, planItemId: string, id: string, sentOn: string, notes: string) =>
    request<{ sentUpdate: SentCommunication }>("/communications", {
      method: "POST", body: JSON.stringify({ action: "record_sent", projectId, planItemId, id, sentOn, notes }),
    }),
  createCommPlanItem: (
    projectId: string, audience: string, topic: string, frequency?: CommPlanItem["frequency"],
    channel?: CommPlanItem["channel"], ownerName?: string, notes?: string, nextSendDate?: string,
  ) =>
    request<{ commPlanItem: CommPlanItem }>("/communications", {
      method: "POST", body: JSON.stringify({ projectId, audience, topic, frequency, channel, ownerName, notes, nextSendDate }),
    }),
  updateCommPlanItem: (id: string, patch: Partial<Pick<CommPlanItem, "audience" | "topic" | "frequency" | "channel" | "owner_name" | "notes" | "next_send_date">>) =>
    request<{ commPlanItem: CommPlanItem }>("/communications", {
      method: "PATCH", body: JSON.stringify({ id, ...patch, ownerName: patch.owner_name, nextSendDate: patch.next_send_date }),
    }),
  deleteCommPlanItem: (id: string) => request<{ ok: true }>(`/communications?id=${id}`, { method: "DELETE" }),
  restoreCommPlanItem: (id: string) =>
    request<{ ok: true }>("/communications", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  listCompliance: (projectId: string) => request<{ complianceItems: ComplianceItem[] }>(`/compliance?projectId=${projectId}`),
  createCompliance: (
    projectId: string, title: string, description?: string, category?: ComplianceItem["category"],
    ownerName?: string, status?: ComplianceItem["status"], dueDate?: string,
  ) =>
    request<{ complianceItem: ComplianceItem }>("/compliance", {
      method: "POST", body: JSON.stringify({ projectId, title, description, category, ownerName, status, dueDate }),
    }),
  updateCompliance: (id: string, patch: Partial<Pick<ComplianceItem, "status" | "title" | "description" | "category" | "owner_name" | "due_date">>) =>
    request<{ complianceItem: ComplianceItem }>("/compliance", {
      method: "PATCH", body: JSON.stringify({ id, ...patch, ownerName: patch.owner_name, dueDate: patch.due_date }),
    }),
  deleteCompliance: (id: string) => request<{ ok: true }>(`/compliance?id=${id}`, { method: "DELETE" }),

  listObjectives: (projectId: string) => request<{ objectives: Objective[] }>(`/objectives?projectId=${projectId}`),
  createObjective: (
    projectId: string, title: string,
    opts?: { description?: string; ownerName?: string; targetDate?: string; status?: Objective["status"] },
  ) =>
    request<{ objective: Objective }>("/objectives", {
      method: "POST",
      body: JSON.stringify({ projectId, title, description: opts?.description, ownerName: opts?.ownerName, targetDate: opts?.targetDate, status: opts?.status }),
    }),
  updateObjective: (id: string, patch: Partial<Pick<Objective, "title" | "description" | "owner_name" | "target_date" | "status">>) =>
    request<{ objective: Objective }>("/objectives", {
      method: "PATCH",
      body: JSON.stringify({ id, title: patch.title, description: patch.description, ownerName: patch.owner_name, targetDate: patch.target_date, status: patch.status }),
    }),
  deleteObjective: (id: string) => request<{ ok: true }>(`/objectives?id=${id}`, { method: "DELETE" }),
  restoreObjective: (id: string) =>
    request<{ ok: true }>("/objectives", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  createKeyResult: (
    objectiveId: string, title: string,
    opts?: { metricType?: KeyResult["metric_type"]; startValue?: number; currentValue?: number; targetValue?: number; unit?: string },
  ) =>
    request<{ keyResult: KeyResult }>("/key-results", {
      method: "POST",
      body: JSON.stringify({
        objectiveId, title, metricType: opts?.metricType, startValue: opts?.startValue,
        currentValue: opts?.currentValue, targetValue: opts?.targetValue, unit: opts?.unit,
      }),
    }),
  updateKeyResult: (id: string, patch: Partial<Pick<KeyResult, "title" | "metric_type" | "start_value" | "current_value" | "target_value" | "unit">>) =>
    request<{ keyResult: KeyResult }>("/key-results", {
      method: "PATCH",
      body: JSON.stringify({
        id, title: patch.title, metricType: patch.metric_type, startValue: patch.start_value,
        currentValue: patch.current_value, targetValue: patch.target_value, unit: patch.unit,
      }),
    }),
  deleteKeyResult: (id: string) => request<{ ok: true }>(`/key-results?id=${id}`, { method: "DELETE" }),
  restoreKeyResult: (id: string) =>
    request<{ ok: true }>("/key-results", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  listMembers: (projectId: string) =>
    request<{ owner: { id: string; email: string }; members: ProjectMember[]; rolesOn?: boolean; rolesYouCanGive?: AccessRole[] }>(`/members?projectId=${projectId}`),
  inviteMember: (projectId: string, email: string, role?: { accessRole: AccessRole; accessExpiresAt?: string | null }) =>
    request<{ member: ProjectMember }>("/members", { method: "POST", body: JSON.stringify(role ? { projectId, email, ...role } : { projectId, email }) }),
  setMemberAccess: (projectId: string, id: string, accessRole: AccessRole, accessExpiresAt?: string | null) =>
    request<{ member: ProjectMember }>("/members", { method: "PATCH", body: JSON.stringify({ projectId, id, accessRole, accessExpiresAt }) }),
  removeMember: (projectId: string, id: string) =>
    request<{ ok: true }>(`/members?projectId=${projectId}&id=${id}`, { method: "DELETE" }),

  // R6: the workspace (People) surface — one team per account, invites,
  // membership lifecycle, and the §1.5 owner mapping.
  getWorkspaceSummary: () => request<WorkspaceSummary>("/workspace"),
  getPeople: (workspaceId: string) =>
    request<PeoplePayload>(`/workspace?action=people&workspaceId=${workspaceId}`),
  getProjectPeople: (projectId: string) =>
    request<ProjectPeoplePayload>(`/workspace?action=people&projectId=${projectId}`),
  inviteToWorkspace: (workspaceId: string, email: string, role?: AccessRole) =>
    request<{ ok: true; toast: string }>("/workspace?action=invite", {
      method: "POST", body: JSON.stringify(role ? { workspaceId, email, role } : { workspaceId, email }),
    }),
  resendWorkspaceInvite: (workspaceId: string, rowId: string) =>
    request<{ ok: true }>("/workspace?action=resend", {
      method: "POST", body: JSON.stringify({ workspaceId, rowId }),
    }),
  revokeWorkspaceInvite: (workspaceId: string, rowId: string) =>
    request<{ ok: true }>("/workspace?action=revoke", {
      method: "POST", body: JSON.stringify({ workspaceId, rowId }),
    }),
  resolveSuspendedInvite: (workspaceId: string, rowId: string, remedy: "resend" | "withdraw") =>
    request<{ ok: true }>("/workspace?action=suspended", {
      method: "POST", body: JSON.stringify({ workspaceId, rowId, remedy }),
    }),
  renameWorkspace: (workspaceId: string, name: string) =>
    request<{ ok: true }>("/workspace?action=rename", {
      method: "POST", body: JSON.stringify({ workspaceId, name }),
    }),
  setWorkspaceMemberRole: (workspaceId: string, rowId: string, role: "admin" | "member" | AccessRole) =>
    request<{ ok: true }>("/workspace?action=role", {
      method: "POST", body: JSON.stringify({ workspaceId, rowId, role }),
    }),
  transferWorkspaceOwnership: (workspaceId: string, newOwnerId: string, password: string) =>
    request<{ ok: true }>("/workspace?action=transfer", {
      method: "POST", body: JSON.stringify({ workspaceId, newOwnerId, password }),
    }),
  respondToWorkspaceInvite: (workspaceId: string, accept: boolean) =>
    request<{ ok: true }>("/workspace?action=respond", {
      method: "POST", body: JSON.stringify({ workspaceId, accept }),
    }),
  removeWorkspaceMember: (workspaceId: string, rowId: string) =>
    request<{ ok: true; unassignedOpenTasks: number }>(`/workspace?workspaceId=${workspaceId}&rowId=${rowId}`, { method: "DELETE" }),
  getOwnerMapping: (workspaceId: string) =>
    request<{ preview: MappingPreviewRow[]; sorted: MappingDecisionBatch[] }>(`/workspace?action=mapping&workspaceId=${workspaceId}`),
  confirmOwnerMapping: (workspaceId: string, ownerText: string, decision: "member" | "stakeholder" | "text", memberUserId?: string) =>
    request<{ ok: true; batchId: string; tasksWritten: number }>("/workspace?action=mapping-confirm", {
      method: "POST", body: JSON.stringify({ workspaceId, ownerText, decision, memberUserId }),
    }),
  undoOwnerMapping: (batchId: string) =>
    request<{ ok: true; reverted: number }>("/workspace?action=mapping-undo", {
      method: "POST", body: JSON.stringify({ batchId }),
    }),
  getInviteLanding: (token: string) =>
    request<InviteLandingInfo>(`/workspace-invite-public?token=${encodeURIComponent(token)}`),
  respondToInviteLanding: (action: "accept" | "decline", token?: string) =>
    request<{ ok: true }>("/workspace-invite-public", {
      method: "POST", body: JSON.stringify({ action, token }),
    }),

  // v161: "Clear example data" (project settings).
  getExampleDataStatus: (projectId: string) =>
    request<{ hasExampleData: boolean; counts: ExampleDataCounts }>(`/example-data?projectId=${projectId}`),
  clearExampleData: (projectId: string) =>
    request<{ cleared: ExampleDataCounts }>("/example-data", { method: "POST", body: JSON.stringify({ projectId }) }),

  getFeed: (projectId: string) => request<{ feed: FeedItem[] }>(`/feed?projectId=${projectId}`),
  getStage: (projectId: string) => request<StageData>(`/stage?projectId=${projectId}`),
  getToday: (projectId: string) => request<TodayData>(`/today?projectId=${projectId}`),
  getWeeklyReport: (projectId: string) => request<WeeklyReport>(`/weekly-report?projectId=${projectId}`),

  getBudget: (projectId: string) => request<BudgetData>(`/budget?projectId=${projectId}`),
  // Redesign (draft): fiscalYearStartMonth is only sent when given (null
  // goes back to calendar years); leaving it out keeps what is stored.
  setBudget: (projectId: string, budgetAtCompletion: number | null, contingencyReserve: number | null, fiscalYearStartMonth?: number | null) =>
    request<{ ok: true }>("/budget", { method: "PATCH", body: JSON.stringify({ projectId, budgetAtCompletion, contingencyReserve, ...(fiscalYearStartMonth !== undefined ? { fiscalYearStartMonth } : {}) }) }),
  addCostEntry: (projectId: string, description: string, amount: number, incurredDate?: string, budgetLineId?: string | null) =>
    request<{ costEntry: CostEntry }>("/budget", {
      method: "POST",
      body: JSON.stringify({ projectId, description, amount, incurredDate, ...(budgetLineId ? { budgetLineId } : {}) }),
    }),
  updateCostEntry: (id: string, patch: { description?: string; amount?: number; incurredDate?: string; budgetLineId?: string | null }) =>
    request<{ costEntry: CostEntry }>("/budget", {
      method: "PATCH",
      body: JSON.stringify({ id, ...patch }),
    }),
  deleteCostEntry: (id: string) => request<{ ok: true }>(`/budget?id=${id}`, { method: "DELETE" }),
  // Redesign (draft): budget lines, the fiscal year, and weekly capacity.
  addBudgetLine: (projectId: string, category: string, planned?: number, committed?: number) =>
    request<{ budgetLine: BudgetLine }>("/budget-lines", { method: "POST", body: JSON.stringify({ projectId, category, planned, committed }) }),
  updateBudgetLine: (id: string, patch: { category?: string; planned?: number; committed?: number; sortOrder?: number }) =>
    request<{ budgetLine: BudgetLine }>("/budget-lines", { method: "PATCH", body: JSON.stringify({ id, ...patch }) }),
  deleteBudgetLine: (id: string) => request<{ ok: true }>(`/budget-lines?id=${id}`, { method: "DELETE" }),
  restoreBudgetLine: (id: string) =>
    request<{ ok: true }>("/budget-lines", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),
  addTimeOff: (personName: string | null, startDate: string, endDate: string, note?: string) =>
    request<{ timeOff: TimeOff }>("/time-off", { method: "POST", body: JSON.stringify({ personName, startDate, endDate, note }) }),
  deleteTimeOff: (id: string) => request<{ ok: true }>(`/time-off?id=${id}`, { method: "DELETE" }),
  /** Read-only: this account's days off and holidays that end on or after `from`. */
  listTimeOff: (from: string) => request<{ timeOff: TimeOff[] }>(`/time-off?from=${encodeURIComponent(from)}`),
  setCapacity: (personName: string, hoursPerWeek: number | null) =>
    request<{ capacity: { person: string; hoursPerWeek: number | null } }>("/workload-capacity", { method: "PUT", body: JSON.stringify({ personName, hoursPerWeek }) }),

  downloadTemplate: async (projectId: string, type: "charter" | "risk-register" | "raci", filename: string) => {
    const res = await fetch(`${BASE}/templates?projectId=${projectId}&type=${type}`, { credentials: "include" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Something went wrong. Try again?");
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  setProjectWebhookEnabled: (projectId: string, enabled: boolean) =>
    request<{ project: Project }>("/project", { method: "PATCH", body: JSON.stringify({ id: projectId, webhook_enabled: enabled }) }),

  listRoadmapItems: (projectId: string) =>
    request<{ items: RoadmapItem[] }>(`/roadmap?projectId=${projectId}`),
  createRoadmapItem: (
    projectId: string,
    item: { type: RoadmapItemType; title: string; description?: string; swimlane?: string; startDate?: string; endDate?: string; status?: RoadmapItem["status"] }
  ) => request<{ item: RoadmapItem }>("/roadmap", { method: "POST", body: JSON.stringify({ projectId, ...item }) }),
  updateRoadmapItem: (
    id: string,
    patch: { type?: RoadmapItemType; title?: string; description?: string; swimlane?: string | null; startDate?: string | null; endDate?: string | null; status?: RoadmapItem["status"] }
  ) => request<{ item: RoadmapItem }>("/roadmap", { method: "PATCH", body: JSON.stringify({ id, ...patch }) }),
  deleteRoadmapItem: (id: string) => request<{ ok: true }>(`/roadmap?id=${id}`, { method: "DELETE" }),
  restoreRoadmapItem: (id: string) =>
    request<{ ok: true }>("/roadmap", { method: "PATCH", body: JSON.stringify({ id, restore: true }) }),

  setProjectRoadmapShareEnabled: (projectId: string, enabled: boolean) =>
    request<{ project: Project }>("/project", { method: "PATCH", body: JSON.stringify({ id: projectId, roadmap_share_enabled: enabled }) }),
  regenerateRoadmapShareToken: (projectId: string) =>
    request<{ project: Project }>("/project", { method: "PATCH", body: JSON.stringify({ id: projectId, regenerateRoadmapToken: true }) }),
  getPublicRoadmap: (token: string) =>
    request<{ project: { name: string }; items: RoadmapItem[] }>(`/roadmap-public?token=${token}`),

  // Read-only share links for printable documents (owner-only to manage).
  getShareLink: (projectId: string, kind: ShareKind) =>
    request<{ link: { token: string; created_at: string } | null }>(`/share-links?projectId=${projectId}&kind=${kind}`),
  createShareLink: (projectId: string, kind: ShareKind, regenerate = false) =>
    request<{ link: { token: string; created_at: string } | null }>("/share-links", {
      method: "POST",
      body: JSON.stringify({ projectId, kind, regenerate }),
    }),
  stopShareLink: (projectId: string, kind: ShareKind) =>
    request<{ link: null }>(`/share-links?projectId=${projectId}&kind=${kind}`, { method: "DELETE" }),
  getSharedDocument: (token: string) =>
    request<SharedDocument>(`/share-public?token=${encodeURIComponent(token)}`),

  // Add a template's skeleton to a project that already has work (owner only).
  // preview: true writes nothing and returns what would be added or skipped.
  applyTemplateToProject: (projectId: string, templateId: string, preview: boolean) =>
    request<{ summary: TemplatePlanSummary; applied: boolean }>("/template-apply", {
      method: "POST",
      body: JSON.stringify({ projectId, templateId, preview }),
    }),

  listUserTemplates: () => request<{ templates: UserTemplate[] }>("/user-templates"),
  previewUserTemplate: (projectId: string) =>
    request<UserTemplatePreview>("/user-templates", { method: "POST", body: JSON.stringify({ projectId, preview: true }) }),
  saveUserTemplate: (projectId: string, name: string, description: string) =>
    request<{ template: UserTemplate; truncated: boolean }>("/user-templates", { method: "POST", body: JSON.stringify({ projectId, name, description }) }),
  deleteUserTemplate: (id: string) => request<{ ok: true }>(`/user-templates?id=${encodeURIComponent(id)}`, { method: "DELETE" }),

  getRaci: (projectId: string) => request<RaciData & { canEdit?: boolean }>(`/raci?projectId=${projectId}`),
  addRaciTask: (projectId: string, taskId: string) =>
    request<{ ok: true }>("/raci", { method: "POST", body: JSON.stringify({ projectId, taskId }) }),
  removeRaciTask: (projectId: string, taskId: string) =>
    request<{ ok: true }>(`/raci?projectId=${projectId}&taskId=${taskId}`, { method: "DELETE" }),
  setRaciCell: (projectId: string, itemId: string, personKey: string, role: RaciRole | null) =>
    request<{ ok: true }>("/raci", { method: "PUT", body: JSON.stringify({ projectId, itemId, personKey, role }) }),

  getWebhookSettings: () => request<{ webhook_url: string | null }>("/webhook-settings"),
  setWebhookSettings: (webhookUrl: string) =>
    request<{ webhook_url: string | null }>("/webhook-settings", { method: "PATCH", body: JSON.stringify({ webhook_url: webhookUrl }) }),
  // v248: sends one sample message to the saved address.
  testWebhook: () =>
    request<{ delivered: boolean; error?: string }>("/webhook-settings", { method: "POST", body: JSON.stringify({ test: true }) }),

  getPublicDecision: (token: string) =>
    request<{ decision: { title: string; context: string | null; options: string[]; deadline: string | null; status: string; project_name: string; owner_timezone: string | null }; record: { chosen_option: string; responder_name: string; responded_at: string } | null }>(
      `/decision-public?token=${token}`
    ),
  respondToDecision: (token: string, chosenOption: string, responderName: string) =>
    request<{ record: { chosen_option: string; responder_name: string; responded_at: string } }>("/decision-public", {
      method: "POST",
      body: JSON.stringify({ token, chosenOption, responderName }),
    }),

  submitFeedback: (message: string, pagePath: string) =>
    request<{ feedback: Feedback }>("/feedback", { method: "POST", body: JSON.stringify({ message, pagePath }) }),
  listFeedback: () => request<{ items: Feedback[] }>("/feedback"),
  updateFeedback: (id: string, updates: { status?: Feedback["status"]; adminNote?: string }) =>
    request<{ feedback: Feedback }>("/feedback", { method: "PATCH", body: JSON.stringify({ id, ...updates }) }),
  notifyFeedbackSubmitter: (id: string) =>
    request<{ feedback: Feedback }>("/feedback", { method: "PATCH", body: JSON.stringify({ id, notify: true }) }),

  // Settings > Notifications (redesign; draft, migration 20261211120000).
  getEmailPreferences: () => request<{ prefs: EmailPreferences; foundingMember: boolean }>("/email-preferences"),
  updateEmailPreferences: (patch: Partial<EmailPreferences>) =>
    request<{ prefs: EmailPreferences }>("/email-preferences", { method: "PATCH", body: JSON.stringify(patch) }),

  updateProfile: (updates: { displayName?: string; jobTitle?: string; timezone?: string }) =>
    request<{ user: { display_name: string | null; job_title: string | null; timezone: string | null } }>("/account", {
      method: "PATCH",
      body: JSON.stringify(updates),
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>("/account", {
      method: "PATCH",
      body: JSON.stringify({ action: "change-password", currentPassword, newPassword }),
    }),
  signOutEverywhere: () =>
    request<{ ok: true }>("/account", {
      method: "PATCH",
      body: JSON.stringify({ action: "sign-out-everywhere" }),
    }),
  completeTour: () =>
    request<{ ok: true }>("/account", {
      method: "PATCH",
      body: JSON.stringify({ action: "complete-tour" }),
    }),

  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return uploadRequest<{ ok: true }>("/avatar", form);
  },
  deleteAvatar: () => request<{ ok: true }>("/avatar", { method: "DELETE" }),
  avatarUrl: (userId: string) => `${BASE}/avatar?userId=${userId}`,

  getReferrals: () => request<ReferralInfo>("/referrals"),
  getApiTokens: () => request<{ tokens: ApiToken[]; founding: boolean }>("/api-tokens"),
  createApiToken: (name: string, scope: "read" | "write") =>
    request<{ token: ApiToken; raw: string }>("/api-tokens", { method: "POST", body: JSON.stringify({ name, scope }) }),
  revokeApiToken: (id: string) => request<{ ok: true }>(`/api-tokens?id=${id}`, { method: "DELETE" }),
  getMyActivity: () => request<{ items: ActivityItem[] }>("/my-activity"),
  deleteMyAccount: (password: string, confirmEmail: string) =>
    request<{ ok: true }>("/account-delete", { method: "POST", body: JSON.stringify({ password, confirmEmail }) }),
  getFoundingMe: () => request<FoundingMe>("/founding-me"),
  setFoundingWallOptIn: (wallOptIn: boolean) =>
    request<FoundingMe>("/founding-me", { method: "PATCH", body: JSON.stringify({ wallOptIn }) }),
  getFoundingWall: () => request<{ members: FoundingWallMember[] }>("/founding-wall"),

  getNotifications: () => request<NotificationsResponse>("/notifications"),
  getInboxThread: (activityId: string) =>
    request<InboxThread>(`/inbox-thread?activityId=${encodeURIComponent(activityId)}`),
  replyToInboxThread: (activityId: string, id: string, text: string) =>
    request<InboxThread>(`/inbox-thread?activityId=${encodeURIComponent(activityId)}`, { method: "POST", body: JSON.stringify({ id, text }) }),
  markNotificationsRead: () =>
    request<{ ok: true }>("/notifications", { method: "PATCH", body: JSON.stringify({ markAllRead: true }) }),
  setWhatsNewSeen: (version: string) =>
    request<{ ok: true }>("/notifications", { method: "PATCH", body: JSON.stringify({ whatsNewSeen: version }) }),

  /** Read-only: open tasks across every project the user can see (Today screen). */
  getMyToday: (options?: { briefing: boolean }) => request<MyTodayData>(options?.briefing ? "/my-today?briefing=1" : "/my-today"),

  /** Read-only: dated tasks, milestones and waiting decisions in a range (Dashboard calendar). */
  getMyCalendar: (from: string, to: string) =>
    request<MyCalendarData>(`/my-calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),

  /** Read-only: per-project status lines and the open-decisions queue across every visible project (Weekly sync). */
  getWeeklySync: () => request<WeeklySyncData>("/weekly-sync"),
  listSyncTemplates: (audience: SyncTemplate["audience"]) =>
    request<{ templates: SyncTemplate[] }>(`/sync-templates?audience=${audience}`),
  createSyncTemplate: (audience: SyncTemplate["audience"], name: string, sections: SyncTemplate["sections"]) =>
    request<{ template: SyncTemplate }>("/sync-templates", {
      method: "POST",
      body: JSON.stringify({ audience, name, sections }),
    }),
  updateSyncTemplate: (id: string, patch: { name?: string; sections?: SyncTemplate["sections"] }) =>
    request<{ template: SyncTemplate }>("/sync-templates", {
      method: "PUT",
      body: JSON.stringify({ id, ...patch }),
    }),
  deleteSyncTemplate: (id: string) =>
    request<{ ok: true }>(`/sync-templates?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** Read-only: global search across projects, tasks, decisions and risks (v159). */
  search: (q: string) => request<SearchResults>(`/search?q=${encodeURIComponent(q)}`),
  getWorkload: () => request<WorkloadData>("/workload"),

  listReportSchedules: (projectId: string) => request<{ schedules: ReportSchedule[] }>(`/report-schedules?projectId=${encodeURIComponent(projectId)}`),
  createReportSchedule: (projectId: string, input: ReportScheduleInput) =>
    request<{ schedule: ReportSchedule }>("/report-schedules", { method: "POST", body: JSON.stringify({ projectId, ...input }) }),
  sendReportNow: (projectId: string, input: ReportScheduleInput) =>
    request<{ sent: number; total: number }>("/report-schedules?action=send-now", { method: "POST", body: JSON.stringify({ projectId, ...input }) }),
  updateReportSchedule: (id: string, patch: Partial<ReportScheduleInput> & { paused?: boolean; restore?: boolean }) =>
    request<{ schedule: ReportSchedule }>(`/report-schedules?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteReportSchedule: (id: string) => request<{ ok: true }>(`/report-schedules?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  listPrograms: () => request<ProgramsData>("/programs"),
  createProgram: (workspaceId: string, name: string, description?: string | null, leadUserId?: string | null) =>
    request<{ program: Program }>("/programs", { method: "POST", body: JSON.stringify({ workspaceId, name, description, leadUserId }) }),
  updateProgram: (id: string, patch: ProgramPatch) =>
    request<{ program: Program }>(`/programs?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteProgram: (id: string) => request<{ ok: true }>(`/programs?id=${encodeURIComponent(id)}`, { method: "DELETE" }),

  getPortfolio: (projectId?: string, stage?: ProjectStage) => {
    const qs = new URLSearchParams();
    if (projectId) qs.set("projectId", projectId);
    if (stage) qs.set("stage", stage);
    const q = qs.toString();
    return request<PortfolioData>(`/portfolio${q ? `?${q}` : ""}`);
  },
};
