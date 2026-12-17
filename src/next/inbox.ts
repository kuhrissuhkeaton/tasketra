// The inbox (mockups R4, R9): only things that need you or tell you what
// changed. Built from the notifications feed and your own tasks. Pure.
import type { NotificationItem } from "../lib/api";
import { dayKeyInZone, fmtDay, fmtTime } from "../lib/format";
import { HOME_PATH } from "./nav";
import { projectHref, taskHref } from "./project";
import { dueState, type MyTask } from "./today";

export type InboxKind = "late" | "due" | "answer" | "activity" | "feedback";
export type InboxItem = {
  id: string;
  kind: InboxKind;
  /** The small label above the title, in words ("Due soon", "Decision answered"). */
  label: string;
  title: string;
  /** The project, when there is one. */
  project: string | null;
  projectId: string | null;
  activityId?: string;
  /** When, as a day key (for grouping) and short words ("9:12 AM", "Thu"). */
  dayKey: string;
  when: string;
  needsMe: boolean;
  unread: boolean;
  /** Where "Open" goes, inside the new app where that screen exists. */
  to: string;
  task?: MyTask;
};

export const KIND_LABEL: Record<InboxKind, string> = {
  late: "Late",
  due: "Due soon",
  answer: "Decision answered",
  activity: "Project update",
  feedback: "Your feedback",
};

export type Filter = "all" | "needs" | "updates";

/** Old-app links from the feed, moved into the new app where the screen exists. */
export function inboxLink(to: string): string {
  const m = to.match(/^\/app\/projects\/([^/?#]+)(?:\?tab=([^&#]+))?/);
  if (m) return projectHref(m[1], m[2] ? decodeURIComponent(m[2]) : "home");
  if (to === "/app/whats-new" || to.startsWith("/admin")) return to;
  return to.startsWith("/app") ? to : HOME_PATH;
}

/** "Ana: updated task "X" · Case system" -> the text and the project. */
function splitProject(text: string): { title: string; project: string | null } {
  const i = text.lastIndexOf(" · ");
  return i > 0 ? { title: text.slice(0, i), project: text.slice(i + 3) } : { title: text, project: null };
}

function whenWords(dayKey: string, iso: string | null, todayKey: string, tz?: string | null): string {
  if (dayKey === todayKey && iso) return fmtTime(iso, tz);
  const d = new Date(`${dayKey}T00:00:00Z`);
  const days = Math.round((Date.parse(`${todayKey}T00:00:00Z`) - d.getTime()) / 86_400_000);
  if (days > 0 && days < 7) return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  return fmtDay(dayKey, { year: false });
}

/**
 * The whole inbox, newest first. Your late tasks and tasks due within two
 * days "need you"; the feed's items are updates.
 */
export function buildInbox(notifs: NotificationItem[], tasks: MyTask[], todayKey: string, tz?: string | null): InboxItem[] {
  const items: InboxItem[] = [];
  for (const t of tasks) {
    if (t.status === "done" || !t.due_date) continue;
    const due = dueState(t.due_date, todayKey);
    if (!due) continue;
    const late = due.kind === "late";
    if (!late && due.label !== "Today" && due.label !== "Tomorrow" && due.label !== "In 2 days") continue;
    const key = t.due_date.slice(0, 10);
    items.push({
      id: `task:${t.id}`,
      kind: late ? "late" : "due",
      label: late ? KIND_LABEL.late : KIND_LABEL.due,
      title: t.title,
      project: t.project_name,
      projectId: t.project_id,
      // Late work sits under Today: it needs you now, not on the day it was due.
      dayKey: late ? todayKey : key,
      when: due.label,
      needsMe: true,
      unread: false,
      to: taskHref(t.project_id, t.id),
      task: t,
    });
  }
  for (const n of notifs) {
    if (n.type === "feedback_inbox") continue; // an admin queue, not this person's inbox
    const kind: InboxKind = n.type === "decision_response" ? "answer" : n.type === "feedback_update" ? "feedback" : "activity";
    const dayKey = n.at ? dayKeyInZone(n.at, tz) : todayKey;
    const { title, project } = kind === "activity" ? splitProject(n.text) : { title: n.text, project: null };
    items.push({
      id: n.id, kind, label: KIND_LABEL[kind], title, dayKey,
      project: n.projectName ?? project,
      projectId: n.projectId ?? n.to.match(/^\/app\/projects\/([^/?#]+)/)?.[1] ?? null,
      activityId: kind === "activity" && /^activity:[0-9a-f-]{36}$/i.test(n.id) ? n.id.slice(9) : undefined,
      when: whenWords(dayKey, n.at, todayKey, tz),
      // An answer to your decision request waits for you to confirm it.
      needsMe: kind === "answer",
      unread: n.unread,
      to: inboxLink(n.to),
    });
  }
  const rank = (i: InboxItem) => (i.kind === "late" ? 0 : 1);
  return items.sort((a, b) => b.dayKey.localeCompare(a.dayKey) || rank(a) - rank(b) || a.title.localeCompare(b.title));
}

export function applyFilter(items: InboxItem[], f: Filter): InboxItem[] {
  if (f === "needs") return items.filter((i) => i.needsMe);
  if (f === "updates") return items.filter((i) => !i.needsMe);
  return items;
}

/** "Today" and "Earlier" groups; things due ahead sit under "Coming up". */
export function groupInbox(items: InboxItem[], todayKey: string): { title: string; items: InboxItem[] }[] {
  const ahead = items.filter((i) => i.dayKey > todayKey).sort((a, b) => a.dayKey.localeCompare(b.dayKey));
  const today = items.filter((i) => i.dayKey === todayKey);
  const earlier = items.filter((i) => i.dayKey < todayKey);
  return [
    { title: "Today", items: today },
    { title: "Coming up", items: ahead },
    { title: "Earlier", items: earlier },
  ].filter((g) => g.items.length > 0);
}
