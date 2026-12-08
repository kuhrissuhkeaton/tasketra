// People (mockup A2): your team, its roles in plain words, invites, and
// matching typed task owners to real people. Pure helpers, tested alone.
import type { PeoplePayload } from "../lib/api";
import { fmtDay } from "../lib/format";

export type Member = PeoplePayload["members"][number];
export type Invite = PeoplePayload["invited"][number];
export type RoleKey = "owner" | "admin" | "member";

/** The roles the server has today, each in plain words. */
export const ROLES: { key: RoleKey; label: string; can: string }[] = [
  { key: "owner", label: "Owner", can: "Started the team. Has everything an Admin has, and is the only one who can hand the team to someone else. Cannot be removed." },
  { key: "admin", label: "Admin", can: "Invites and removes people, changes roles, renames the team, and matches task owners to people." },
  { key: "member", label: "Member", can: "Works in the team's projects. Cannot manage people or team settings." },
];

export function roleOf(m: Pick<Member, "isCreator" | "role">): RoleKey {
  return m.isCreator ? "owner" : m.role;
}

export function roleLabel(m: Pick<Member, "isCreator" | "role">): string {
  return ROLES.find((r) => r.key === roleOf(m))!.label;
}

/** Owner first, then Admins, then Members, each by name. */
export function sortMembers(members: Member[]): Member[] {
  const rank: Record<RoleKey, number> = { owner: 0, admin: 1, member: 2 };
  return [...members].sort((a, b) => rank[roleOf(a)] - rank[roleOf(b)] || a.name.localeCompare(b.name));
}

/** One or two letters for the avatar circle. */
export function initialsOf(name: string): string {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** Emails typed or pasted with commas, spaces or new lines. Duplicates once. */
export function parseEmails(text: string): { valid: string[]; invalid: string[] } {
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const e = raw.trim().replace(/^<|>$/g, "");
    if (!e) continue;
    const key = e.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    (EMAIL.test(e) ? valid : invalid).push(e);
  }
  return { valid, invalid };
}

/** "Invited by Jordan on Dec 4. The link works until Dec 18." */
export function inviteWords(i: Invite): string {
  if (i.suspended) return `Sent by ${i.invitedByName ?? "a former member"}, who has left. Resend it as yours, or withdraw it.`;
  return `Invited${i.invitedByName ? ` by ${i.invitedByName}` : ""} on ${fmtDay(i.invitedAt, { year: false })}. The link works until ${fmtDay(i.expiresAt, { year: false })}.`;
}

/** "Joined Dec 4", or nothing when the date is unknown. */
export function joinedWords(m: Member): string | null {
  return m.joinedAt ? `Joined ${fmtDay(m.joinedAt)}` : null;
}

/**
 * The server's own message when it is written for people; a kind fallback
 * when it is technical (a missing field, an unknown action).
 */
export function kindMessage(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : "";
  if (!msg || /required|unknown action|not found|method not allowed|not authenticated|something went wrong/i.test(msg)) return fallback;
  return msg;
}
