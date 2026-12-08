// The weekly status report (mockup U6): drafted from the week's work, then
// edited by the PM. Pure, zone-free (day keys only), so it is tested alone.
import type { Task, TodayData, WeeklyReport, ProjectStage } from "../lib/api";
import { HEALTH_LABEL, type HealthValue } from "../lib/healthLabels";
import { fmtDay } from "../lib/format";
import { addDays } from "./schedule";
import { STAGE_LABEL } from "./project";

export type Health = "on_track" | "at_risk" | "off_track";
export type Draft = { health: Health; summary: string; done: string; next: string; risks: string };
export type Week = { start: string; end: string; nextStart: string; nextEnd: string };

/** Monday to Friday of the week holding `todayKey`, and of the week after. */
export function weekOf(todayKey: string): Week {
  const d = new Date(`${todayKey.slice(0, 10)}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const start = addDays(todayKey, d === 0 ? -6 : 1 - d);
  return { start, end: addDays(start, 4), nextStart: addDays(start, 7), nextEnd: addDays(start, 11) };
}

export function weekTitle(w: Week): string {
  return `Weekly status: ${fmtDay(w.start, { year: false })} to ${fmtDay(w.end, { year: false })}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Open tasks due in the coming week, soonest first. */
export function dueNextWeek(tasks: Task[], w: Week): Task[] {
  return tasks
    .filter((t) => t.status !== "done" && t.due_date && t.due_date.slice(0, 10) >= w.nextStart && t.due_date.slice(0, 10) <= w.nextEnd)
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!) || a.title.localeCompare(b.title));
}

/** Lines for "Risks and decisions needed": urgent risks, new risks, then waiting decisions. */
export function riskLines(report: WeeklyReport, today: TodayData | null): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const r of today?.urgentRisks ?? []) {
    seen.add(r.id);
    lines.push(`${r.title}.${r.owner_name ? ` Owner: ${r.owner_name}.` : ""}`);
  }
  for (const r of report.risksOpened) {
    if (seen.has(r.id)) continue;
    lines.push(`New risk: ${r.title}.${r.owner_name ? ` Owner: ${r.owner_name}.` : ""}`);
  }
  for (const d of today?.awaitingDecisions ?? []) {
    lines.push(`Decision needed${d.deadline ? ` by ${fmtDay(d.deadline, { year: false })}` : ""}: ${d.title}.`);
  }
  return lines;
}

/** How many things the draft was made from, for "Drafted from N updates this week". */
export function sourceCount(report: WeeklyReport, today: TodayData | null): number {
  return report.tasksCompleted.length + report.statusUpdates.length + report.risksOpened.length
    + report.issuesOpened.length + report.decisionsMade.length + (today?.awaitingDecisions.length ?? 0);
}

/** The first draft. The PM's latest check-in, if any, leads the summary. */
export function draftReport(input: {
  report: WeeklyReport;
  today: TodayData | null;
  tasks: Task[];
  week: Week;
  health: HealthValue | null;
  stage: ProjectStage | null;
}): Draft {
  const { report, today, tasks, week } = input;
  const latest = [...report.statusUpdates].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const health: Health = latest?.health ?? input.health ?? "on_track";
  const next = dueNextWeek(tasks, week);
  const late = today?.overdueTasks.length ?? 0;

  let summary = latest?.rawBody?.trim() || latest?.body?.trim() || "";
  if (!summary) {
    const stage = input.stage ? `${STAGE_LABEL[input.stage]} is ${HEALTH_LABEL[health].toLowerCase()}.` : `The project is ${HEALTH_LABEL[health].toLowerCase()}.`;
    const parts = [stage, `${plural(report.tasksCompleted.length, "task")} finished this week`];
    parts[1] += next.length ? ` and ${plural(next.length, "task")} ${next.length === 1 ? "is" : "are"} due next week.` : ".";
    if (late) parts.push(`${plural(late, "task is", "tasks are")} past due.`);
    summary = parts.join(" ");
  }

  return {
    health,
    summary,
    done: report.tasksCompleted.map((t) => t.title).join("\n"),
    next: next.map((t) => t.title).join("\n"),
    risks: riskLines(report, today).join("\n"),
  };
}

/** Snapshot lines, live from the plan (not editable). */
export function snapshot(report: WeeklyReport, today: TodayData | null): { label: string; value: string }[] {
  const late = today?.overdueTasks.length ?? 0;
  const rows = [{ label: "Schedule", value: late ? `${plural(late, "task")} late` : "nothing late" }];
  const b = report.budget;
  if (b && b.bac > 0) rows.push({ label: "Budget", value: `${Math.round((b.ac / b.bac) * 100)}% used` });
  if (b && b.tasksTotal > 0) rows.push({ label: "Tasks", value: `${b.tasksDone} of ${b.tasksTotal} done` });
  rows.push({ label: "Open", value: `${plural(report.snapshot.open_tasks, "task")}, ${plural(report.snapshot.blocked_tasks, "blocked task")}` });
  if (report.snapshot.open_decisions) rows.push({ label: "Decisions waiting", value: String(report.snapshot.open_decisions) });
  return rows;
}

export const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

export type Format = "email" | "chat";

/** The report as plain text, ready to paste into an email or a chat message. */
export function reportText(d: Draft, projectName: string, week: Week, format: Format, snap: { label: string; value: string }[]): string {
  const title = `${projectName}: ${weekTitle(week).replace("Weekly status: ", "weekly status, ")}`;
  const section = (heading: string, body: string) => {
    const items = lines(body);
    if (!items.length) return "";
    return format === "chat"
      ? `*${heading}*\n${items.map((i) => `• ${i}`).join("\n")}`
      : `${heading}\n${items.map((i) => `- ${i}`).join("\n")}`;
  };
  const overall = format === "chat" ? `*Overall: ${HEALTH_LABEL[d.health]}*\n${d.summary.trim()}` : `Overall: ${HEALTH_LABEL[d.health]}\n${d.summary.trim()}`;
  const snapText = snap.map((s) => `${s.label}: ${s.value}`).join(format === "chat" ? " · " : "\n");
  return [
    format === "chat" ? `*${title}*` : title,
    overall,
    section("Done this week", d.done),
    section("Next week", d.next),
    section("Risks and decisions needed", d.risks),
    format === "chat" ? `_${snapText}_` : `Snapshot\n${snapText}`,
  ].filter(Boolean).join("\n\n");
}
