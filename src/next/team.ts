// A project's Team (five roles, step 4b): who is on this one project, their
// role here, and when a guest's access ends. Pure helpers, tested alone.
import type { ProjectMember, Stakeholder, StakeholderContactMethod, StakeholderInterest } from "../lib/api";
import { fmtDay } from "../lib/format";
import { FIVE_ROLES } from "./people";

/** A yyyy-mm-dd date, for a date field, in local time. */
export function dateInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function daysFrom(from: Date, days: number): Date {
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return d;
}

/** A guest keeps access through the whole of the chosen day, in their own time. */
export function endOfDay(value: string): string {
  return new Date(`${value}T23:59:59`).toISOString();
}

/** "Access ends Jan 7, 2027", or "Access ended Dec 1, 2026" once it has. */
export function accessWords(m: Pick<ProjectMember, "access_role" | "access_expires_at">, now: Date = new Date()): string | null {
  if (m.access_role !== "guest" || !m.access_expires_at) return null;
  // The day in the reader's own time (the stored moment is the end of that day).
  const when = new Date(m.access_expires_at);
  const day = fmtDay(dateInputValue(when));
  return when.getTime() <= now.getTime() ? `Access ended ${day}` : `Access ends ${day}`;
}

export function hasEnded(m: Pick<ProjectMember, "access_role" | "access_expires_at">, now: Date = new Date()): boolean {
  return m.access_role === "guest" && !!m.access_expires_at && new Date(m.access_expires_at).getTime() <= now.getTime();
}

/** "Joined Nov 2, 2026" or "Invited Dec 4, 2026 · not joined yet". */
export function memberSub(m: ProjectMember): string {
  return m.status === "active" && m.joined_at ? `Joined ${fmtDay(m.joined_at)}` : `Invited ${fmtDay(m.invited_at)} · not joined yet`;
}

export const roleCan = (key: string) => FIVE_ROLES.find((r) => r.key === key)?.can ?? "";

// ---------- People outside the team (the project's stakeholder list) ----------


export const LEVELS: { key: StakeholderInterest; label: string }[] = [
  { key: "high", label: "High" },
  { key: "medium", label: "Medium" },
  { key: "low", label: "Low" },
];

export const CONTACT_WAYS: { key: StakeholderContactMethod; label: string }[] = [
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone call" },
  { key: "text", label: "Text message" },
  { key: "chat", label: "Chat" },
  { key: "in_person", label: "In person" },
];

/**
 * How to work with someone, from their influence and interest, in words.
 * Medium counts as high here, so nobody who matters drops to "now and then".
 * Null when either is unknown: no advice is better than a guess.
 */
export function engageWords(power: StakeholderInterest | null, interest: StakeholderInterest | null): string | null {
  if (!power || !interest) return null;
  const p = power !== "low";
  const i = interest !== "low";
  if (p && i) return "Work closely";
  if (p) return "Keep satisfied";
  if (i) return "Keep informed";
  return "Check in now and then";
}

/** "Director of Family Services · dana@county.gov · prefers email". */
export function outsideSub(s: Pick<Stakeholder, "role" | "email" | "phone" | "preferred_contact">): string {
  const way = CONTACT_WAYS.find((c) => c.key === s.preferred_contact);
  return [s.role, s.email, s.phone, way ? `prefers ${way.label.toLowerCase()}` : null].filter(Boolean).join(" · ");
}

/** "Answered 2 of 3 decisions", or null when none were sent. */
export function decisionWords(s: Pick<Stakeholder, "decisions_sent" | "decisions_resolved">): string | null {
  const sent = Number(s.decisions_sent ?? 0);
  if (!sent) return null;
  return `Answered ${Number(s.decisions_resolved ?? 0)} of ${sent} decision${sent === 1 ? "" : "s"}`;
}
