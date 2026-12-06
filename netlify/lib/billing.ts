import type { DatabaseConnection } from "@netlify/database";
import type { ProjectCountRow, StorageTotalRow, SubscriptionStatusRow, UserFoundingMemberRow } from "./rows.ts";

// Central plan/limit logic. A user is on the paid plan if they're a founding
// member (free forever, first 100 signups) OR have a subscription row in
// 'trialing' or 'active' status (or a recent failed payment, see below).
// Everyone else is on the free tier -- EXCEPT a user whose subscription
// ended without paying (v219): they are "paused", read-only, which is a
// different state from free (see planForSubscription).
//
// Limits:
//  - Project count: free tier capped at FREE_PROJECT_LIMIT; paid/founding
//    is unlimited.
//  - Members per project: a single universal cap (MEMBER_LIMIT_PER_PROJECT)
//    applies regardless of plan -- this is the self-serve ceiling that
//    protects against the "200 people on one flat-rate account" runaway-cost
//    scenario. Teams that need more talk to us; there's no code path to
//    self-serve past it.

export const FREE_PROJECT_LIMIT = 3;
export const MEMBER_LIMIT_PER_PROJECT = 25;
// R6 (§4.7): the cap's unit moves to the workspace — copy and enforcement
// move together in this release. The level stays 25; the legacy
// per-project cap above stays exactly as it is for the legacy
// per-project invite path, which survives Step 1.
export const MEMBER_LIMIT_PER_WORKSPACE = 25;

// "past_due" = a renewal payment failed. Pro access continues for a grace
// period while Stripe retries the card and the customer is asked to fix it;
// after that the account is "paused" (v219): read-only, nothing deleted,
// editing restored by subscribing again.
// "paused" only ever applies to a user WITH a subscription row that ended
// unpaid. A user with no subscription row at all is "free" (the legacy
// grandfathered tier), never "paused".
export type PlanStatus = "founding" | "trialing" | "active" | "past_due" | "paused" | "free";

export const PAST_DUE_GRACE_DAYS = 14;

/** Stripe statuses where a subscription still exists and could bill. A new
 *  checkout must never be started while one of these exists. */
export const LIVE_SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due", "unpaid", "paused", "incomplete"];

/** The one place a stored Stripe status becomes a Tasketra plan. */
export function planForSubscription(status: string | null | undefined, pastDueSince: Date | string | null | undefined, now: Date = new Date()): PlanStatus {
  if (status === "trialing") return "trialing";
  if (status === "active") return "active";
  if (status === "past_due") {
    if (!pastDueSince) return "past_due";
    const since = new Date(pastDueSince).getTime();
    return now.getTime() - since < PAST_DUE_GRACE_DAYS * 86_400_000 ? "past_due" : "paused";
  }
  // v219: a subscription that ended without paying leaves the workspace
  // read-only ("paused") rather than dropping it to the free tier: the
  // trial was used, the data stays, editing waits for a subscription.
  // "incomplete" is pre-trial limbo (checkout started, the trial never
  // ran) and stays free-equivalent, as does no row at all (status
  // null/undefined: the legacy grandfathered free tier).
  if (status === "canceled" || status === "unpaid" || status === "incomplete_expired") return "paused";
  return "free";
}

export async function getUserPlan(database: DatabaseConnection, userId: string): Promise<PlanStatus> {
  const [user] = await database.sql<UserFoundingMemberRow>`SELECT founding_member FROM users WHERE id = ${userId}`;
  if (user?.founding_member) return "founding";

  const [sub] = await database.sql<SubscriptionStatusRow>`SELECT status, past_due_since FROM subscriptions WHERE user_id = ${userId}`;
  return planForSubscription(sub?.status, sub?.past_due_since);
}

export function isPaidPlan(plan: PlanStatus): boolean {
  return plan === "founding" || plan === "trialing" || plan === "active" || plan === "past_due";
}

/** The refusal every write gate returns while a workspace is paused. One
 *  string, used by all of them, so the reason reads the same everywhere. */
export const READ_ONLY_PAUSED_MESSAGE =
  "This workspace is read-only because the trial ended without a subscription. Subscribe to keep editing.";

/** v219 write gate: everyone can write except a paused (read-only) user.
 *  Reads never call this -- a paused workspace stays fully viewable and
 *  exportable; only creates/edits/deletes are refused. */
export async function canWrite(database: DatabaseConnection, userId: string): Promise<boolean> {
  return (await getUserPlan(database, userId)) !== "paused";
}

export async function canCreateProject(database: DatabaseConnection, userId: string): Promise<boolean> {
  const plan = await getUserPlan(database, userId);
  // A paused user can't create at all -- they must not fall through to the
  // free-tier limit below as if they were a fresh free user.
  if (plan === "paused") return false;
  if (isPaidPlan(plan)) return true;
  const [{ count }] = await database.sql<ProjectCountRow>`
    SELECT count(*)::int AS count FROM projects WHERE owner_id = ${userId} AND deleted_at IS NULL AND closed_at IS NULL
  `;
  return count < FREE_PROJECT_LIMIT;
}

// Aggregate document storage, scoped to the project *owner's* account (the
// paying party) rather than per-project or per-uploader -- consistent with
// how FREE_PROJECT_LIMIT and MEMBER_LIMIT_PER_PROJECT work. A team member
// uploading into someone else's project draws against that owner's cap.
//
// Deliberately generous relative to competitors (Trello: 10MB/attachment on
// free; ClickUp: ~100MB aggregate free; Basecamp: 1GB free) because actual
// storage cost at Tasketra's scale is negligible -- this exists to guard
// against abuse/runaway cost, not to nickel-and-dime users into upgrading.
export const FREE_STORAGE_CAP_BYTES = 2 * 1024 * 1024 * 1024; // 2GB
export const PAID_STORAGE_CAP_BYTES = 25 * 1024 * 1024 * 1024; // 25GB

export function storageCapBytes(plan: PlanStatus): number {
  return isPaidPlan(plan) ? PAID_STORAGE_CAP_BYTES : FREE_STORAGE_CAP_BYTES;
}

// Computed on read (SUM over the owner's non-deleted documents) rather than
// a maintained counter column on `users` -- avoids counter/reality drift,
// and at current document volume a SUM over an indexed join is cheap.
export async function storageUsedBytes(database: DatabaseConnection, ownerId: string): Promise<number> {
  const [row] = await database.sql<StorageTotalRow>`
    SELECT COALESCE(SUM(d.size_bytes), 0)::bigint AS total
    FROM documents d
    JOIN projects p ON p.id = d.project_id
    WHERE p.owner_id = ${ownerId} AND d.deleted_at IS NULL
  `;
  return Number(row.total);
}

export async function canUploadBytes(
  database: DatabaseConnection,
  ownerId: string,
  addBytes: number
): Promise<{ ok: boolean; usedBytes: number; capBytes: number; plan: PlanStatus }> {
  const plan = await getUserPlan(database, ownerId);
  const capBytes = storageCapBytes(plan);
  const usedBytes = await storageUsedBytes(database, ownerId);
  return { ok: usedBytes + addBytes <= capBytes, usedBytes, capBytes, plan };
}
