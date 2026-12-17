// Meetings (mockup R30): what was said, what was decided, and the actions
// that come out of it, each turned into a task with one owner and one date.
// Pure, so it can be tested without rendering.
import type { Decision, Meeting, MeetingActionItem } from "../lib/api";
import { fmtDay } from "../lib/format";

export const MEETING_TYPES: Meeting["meeting_type"][] = ["status", "steering", "kickoff", "retro", "ccb_review", "other"];

export const MEETING_TYPE_LABEL: Record<Meeting["meeting_type"], string> = {
  kickoff: "Kickoff",
  status: "Status check-in",
  steering: "Steering committee",
  retro: "Look back (retro)",
  ccb_review: "Change review",
  other: "Other",
};

export function actionsOf(m: Pick<Meeting, "action_items">): MeetingActionItem[] {
  return Array.isArray(m.action_items) ? m.action_items : [];
}

export function openActionCount(m: Pick<Meeting, "action_items">): number {
  return actionsOf(m).filter((a) => !a.done).length;
}

/** Open actions that are not a task yet: the ones you can turn into tasks. */
export function actionsToSend(m: Pick<Meeting, "action_items">): MeetingActionItem[] {
  return actionsOf(m).filter((a) => !a.done && !a.taskId);
}

/** "Steering committee · Dec 8" */
export function meetingSub(m: Pick<Meeting, "meeting_type" | "meeting_date">): string {
  const type = MEETING_TYPE_LABEL[m.meeting_type] ?? "Other";
  return m.meeting_date ? `${type} · ${fmtDay(m.meeting_date, { year: false })}` : type;
}

/** A short word on a meeting's actions, for the list. */
export function actionsWord(m: Pick<Meeting, "action_items">): { text: string; kind: "late" | "ok" | "neutral" } | null {
  const all = actionsOf(m);
  if (all.length === 0) return null;
  const open = openActionCount(m);
  if (open === 0) return { text: "Actions done", kind: "ok" };
  return { text: `${open} open ${open === 1 ? "action" : "actions"}`, kind: "neutral" };
}

const ACTION_LINE = /^\s*(?:[-*•]\s*)?(?:\[\s?\]\s*|(?:action(?:\s*item)?|todo|to do|ai)\s*[:\-–]\s*)(.+?)\s*$/i;

/**
 * Actions written in the notes, one per line, that are not on the list yet.
 * A line counts when it starts with "Action:", "Action item:", "To do:",
 * "TODO:", "AI:" or an empty checkbox "[ ]", with or without a bullet.
 */
export function actionsInNotes(notes: string | null | undefined, existing: MeetingActionItem[] = []): string[] {
  const have = new Set(existing.map((a) => a.text.trim().toLowerCase()));
  const out: string[] = [];
  for (const line of (notes ?? "").split(/\r?\n/)) {
    const m = line.match(ACTION_LINE);
    const text = m?.[1]?.trim().slice(0, 300);
    if (!text) continue;
    const key = text.toLowerCase();
    if (have.has(key)) continue;
    have.add(key);
    out.push(text);
  }
  return out;
}

/** "Meetings · 4 meetings, 3 open actions" */
export function meetingsHeadline(meetings: Pick<Meeting, "action_items">[]): string {
  const open = meetings.reduce((n, m) => n + openActionCount(m), 0);
  const count = `${meetings.length} ${meetings.length === 1 ? "meeting" : "meetings"}`;
  return open > 0 ? `${count}, ${open} open ${open === 1 ? "action" : "actions"}` : count;
}

const DECISION_LINE = /^\s*(?:[-*•]\s*)?(?:decision|decided)\s*[:\-–]\s*(.+?)\s*$/i;

/**
 * Decisions written in the notes, one per line, not recorded yet.
 * A line counts when it starts with "Decision:" or "Decided:", with or without a bullet.
 */
export function decisionsInNotes(notes: string | null | undefined, recorded: Pick<Decision, "title">[] = []): string[] {
  const have = new Set(recorded.map((d) => d.title.trim().toLowerCase()));
  const out: string[] = [];
  for (const line of (notes ?? "").split(/\r?\n/)) {
    const text = line.match(DECISION_LINE)?.[1]?.trim().replace(/\s+/g, " ").slice(0, 300);
    if (!text) continue;
    const key = text.toLowerCase();
    if (have.has(key)) continue;
    have.add(key);
    out.push(text);
  }
  return out;
}

/** The decisions made at this meeting, oldest first. */
export function decisionsAt(decisions: Decision[], meetingId: string): Decision[] {
  return decisions.filter((d) => d.meeting?.id === meetingId).sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/**
 * One decision in words. Recorded in one sentence: just that sentence.
 * Settled from a question: "Approve acquisition strategy: Approve".
 */
export function decisionWords(d: Pick<Decision, "title" | "chosen_option">): string {
  const outcome = d.chosen_option?.trim();
  return outcome && outcome.toLowerCase() !== d.title.trim().toLowerCase() ? `${d.title}: ${outcome}` : d.title;
}

/** "Steering committee, Dec 8": where a decision was made. */
export function meetingLabel(m: { title: string; date: string | null }): string {
  return m.date ? `${m.title}, ${fmtDay(m.date, { year: false })}` : m.title;
}

/** The meeting as plain text, to paste into an email to the people who came. */
export function meetingAsText(m: Meeting, projectName: string, decisions: Decision[] = []): string {
  const lines: string[] = [];
  lines.push(`${m.title} (${projectName})`);
  lines.push(meetingSub(m).replace(" · ", ", "));
  if (m.attendees?.trim()) lines.push(`Attendees: ${m.attendees.trim()}`);
  if (m.notes?.trim()) {
    lines.push("", "Notes", m.notes.trim());
  }
  if (m.agenda_items?.length) {
    lines.push("", "Agenda");
    for (const item of m.agenda_items) {
      lines.push(`- ${item.text}${item.minutes === null ? "" : ` (${item.minutes} min)`}`);
    }
  }
  const decided = decisionsAt(decisions, m.id);
  if (decided.length) {
    lines.push("", "Decisions");
    for (const d of decided) lines.push(`- ${decisionWords(d)}`);
  }
  const actions = actionsOf(m);
  if (actions.length) {
    lines.push("", "Actions");
    for (const a of actions) lines.push(`${a.done ? "[done]" : "[ ]"} ${a.text}`);
  }
  return lines.join("\n");
}
