// The Weekly sync page's words (v146): the per-project status lines and the
// plain-text Recap that copies them into Slack or email. Pure assembly
// only -- every phrase is claimed from the /api/weekly-sync payload and
// nothing else. A fact the payload does not establish (a project's last
// activity, a decision's deadline) is omitted, never guessed at, in the
// same spirit as needsALook and statusEvidence.

import type { WeeklySyncAsk, WeeklySyncData, WeeklySyncProject } from "./api";
import { daysBetween } from "./calendarItems";
import { HEALTH_LABEL, HEALTH_LABEL_LOWERCASE, healthReasonsLine } from "./healthLabels";
import { dayKeyInZone, fmtDay, fmtMoney } from "./format";

type Health = WeeklySyncProject["health"];

// R3: the label maps that used to be duplicated here (and in
// WeeklySync.tsx and needsALook.ts) live in healthLabels.ts now — one
// home for every health word in the app. The sentence form is derived
// from the same labels, never re-typed.
const healthPhrase = (h: Health): string => `${HEALTH_LABEL[h]}.`;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** "Nov 12, 2026" for a YYYY-MM-DD date key. R4: delegates to the one
 *  day renderer (lib/format.ts fmtDay) — this hand-rolled copy was one of
 *  the six-plus formatting paths the release absorbs. */
export function formatDateKey(key: string): string {
  return fmtDay(key);
}

/** "November 4, 2026" for a YYYY-MM-DD date key. */
export function formatDateKeyLong(key: string): string {
  return fmtDay(key, { long: true });
}

/**
 * The shortest honest status phrase for a project, verdict-first
 * (R3, plan §2.4): the engine verdict leads, always. When a stated
 * status exists and disagrees, it follows as an attributed, dated
 * quote — the member's words, labelled as theirs, never the app's
 * claim and never the headline. (Before R3 this sentence led with the
 * stated value and demoted the verdict to "evidence suggests"; the
 * v156 precedence is reversed.)
 */
export function statusHeadline(p: WeeklySyncProject): string {
  const verdict = healthPhrase(p.health);
  if (p.statedHealth != null && p.statedHealth !== p.health && p.statedAt) {
    const date = formatDateKey(dayKeyInZone(p.statedAt));
    return `${verdict} You said ${HEALTH_LABEL[p.statedHealth]} · ${date}.`;
  }
  return verdict;
}

/**
 * The full status line the sync page shows for one project: the headline,
 * then -- only when the payload supports them -- how long the project has
 * been quiet, how many tasks are past due, and how many decisions are
 * waiting. "Quiet" is measured from the most recent of the last recorded
 * activity and the last stated status: if either happened recently, the
 * project has not gone quiet, and if neither is known the claim is dropped.
 */
export function projectStatusLine(p: WeeklySyncProject, todayKey: string): string {
  const parts = [statusHeadline(p)];
  const lastSign = [p.lastActivityAt, p.statedAt]
    .filter((t): t is string => !!t)
    .map((t) => dayKeyInZone(t))
    .sort()
    .pop();
  if (lastSign) {
    const quietDays = daysBetween(lastSign, todayKey);
    if (quietDays >= 7) parts.push(`No update in ${quietDays} ${plural(quietDays, "day", "days")}.`);
  }
  if (p.overdueTasks > 0) {
    parts.push(`${p.overdueTasks} ${plural(p.overdueTasks, "task", "tasks")} past due.`);
  }
  if (p.openDecisions > 0) {
    parts.push(`${p.openDecisions} ${plural(p.openDecisions, "decision", "decisions")} waiting.`);
  }
  return parts.join(" ");
}

/** One ask as a recap line: "- <title> (<project>) — needed by <date>". */
function askLine(a: WeeklySyncAsk): string {
  const when = a.deadline ? `needed by ${formatDateKey(a.deadline)}` : "no date set";
  return `- ${a.title} (${a.projectName}) — ${when}`;
}

/**
 * The three narrative sections of the sync (v160, F-23): Wins, Blockers,
 * Next week, as editable plain text (one item per line). They live only
 * in the copy-out flow: the page pre-fills them from the payload, the PM
 * edits them in place, and Copy recap carries the edited words. Nothing
 * is persisted per week -- there is deliberately no storage behind them.
 */
export type SyncSections = { wins: string; blockers: string; nextWeek: string };

/** How far ahead "next week" reaches for an ask's needed-by date. */
const NEXT_WEEK_DAYS = 7;

/**
 * The pre-fill for the three sections, claimed from the same payload
 * facts the recap itself may use and nothing else:
 * - Wins (R3, plan §2.4): each project the ENGINE calls on track, with
 *   a fact attached — never a project whose stated status says on
 *   track while its verdict disagrees.
 * - Blockers (R3): each project's engine reasons, verbatim phrases.
 *   Because high risks and high issues are engine reasons, a payload
 *   containing any of them can never pre-fill an empty Blockers.
 * - Next week: asks needed within the coming week (earliest first), and
 *   a check-in owed on each project quiet for a week or more (the same
 *   "last sign of life" rule projectStatusLine uses).
 * A section with no facts behind it starts empty rather than padded.
 */
export function buildSyncSections(payload: WeeklySyncData, todayKey: string): SyncSections {
  const { projects, asks } = payload;
  const wins: string[] = [];
  const blockers: string[] = [];
  const nextWeek: string[] = [];

  for (const p of projects) {
    if (p.health === "on_track") {
      const reasons = healthReasonsLine(p.healthReasons);
      wins.push(reasons
        ? `${p.name} is on track — ${reasons}`
        : `${p.name} is on track — no overdue tasks, no high risks`);
    }
    const blockerLine = healthReasonsLine(p.healthReasons);
    if (blockerLine) blockers.push(`${p.name}: ${blockerLine}`);
    const lastSign = [p.lastActivityAt, p.statedAt]
      .filter((t): t is string => !!t)
      .map((t) => dayKeyInZone(t))
      .sort()
      .pop();
    if (lastSign) {
      const quietDays = daysBetween(lastSign, todayKey);
      if (quietDays >= 7) {
        nextWeek.push(`Post a check-in on ${p.name} (no update in ${quietDays} ${plural(quietDays, "day", "days")})`);
      }
    }
  }

  const dueSoon = asks
    .filter((a) => {
      if (!a.deadline) return false;
      const away = daysBetween(todayKey, a.deadline);
      return away >= 0 && away <= NEXT_WEEK_DAYS;
    })
    .sort((a, b) => (a.deadline! < b.deadline! ? -1 : 1));
  for (const a of dueSoon) nextWeek.push(`${a.title} (${a.projectName}) — needed by ${formatDateKey(a.deadline!)}`);

  return { wins: wins.join("\n"), blockers: blockers.join("\n"), nextWeek: nextWeek.join("\n") };
}

/**
 * The Recap text for the whole payload: a dated header, a one-line count of
 * projects by ENGINE VERDICT (R3: counts count verdicts, nothing else --
 * the v156 count by stated status is gone), one line per project, then
 * the asks queue.
 * A section with nothing in it is omitted rather than padded -- an account
 * with no asks waiting gets no "Asks waiting:" heading over nothing.
 * When the page passes its (possibly edited) narrative sections (v160,
 * F-23), each non-empty one is emitted between the project lines and the
 * asks queue, one "- " line per line of text.
 */
export function buildRecap(payload: WeeklySyncData, todayISO: string, sections?: SyncSections, options?: { delight?: boolean }): string {
  const lines: string[] = [`Weekly sync — ${formatDateKeyLong(todayISO)}`];
  const { projects, asks } = payload;

  if (projects.length === 0) {
    lines.push("No active projects.");
  } else {
    const counts: [Health, number][] = [
      ["on_track", projects.filter((p) => p.health === "on_track").length],
      ["at_risk", projects.filter((p) => p.health === "at_risk").length],
      ["off_track", projects.filter((p) => p.health === "off_track").length],
    ];
    const groups = counts.filter(([, n]) => n > 0).map(([h, n]) => `${n} ${HEALTH_LABEL_LOWERCASE[h]}`);
    lines.push(`${projects.length} ${plural(projects.length, "project", "projects")}: ${groups.join(", ")}.`);
    lines.push("");
    for (const p of projects) lines.push(`- ${p.name}: ${statusHeadline(p)}`);
  }

  if (sections && projects.length > 0) {
    const blocks: [string, string][] = [
      ["Wins", sections.wins],
      ["Blockers", sections.blockers],
      ["Next week", sections.nextWeek],
    ];
    for (const [label, text] of blocks) {
      const items = text.split("\n").map((l) => l.trim()).filter(Boolean);
      if (items.length === 0) continue;
      lines.push("");
      lines.push(`${label}:`);
      for (const item of items) lines.push(`- ${item}`);
    }
  }

  if (asks.length > 0) {
    lines.push("");
    lines.push("Asks waiting:");
    for (const a of asks) lines.push(askLine(a));
  } else if (projects.length > 0 && options?.delight !== false) {
    // Egg 2 (v159): a week with projects and zero open asks earns one
    // quiet line at the end of the recap. Text-only, never blocks.
    // v163: the Delight toggle suppresses it (an unset option reads as
    // on, matching the setting's default).
    lines.push("");
    lines.push("Clean sweep: nobody is waiting on anybody.");
  }

  return lines.join("\n");
}

/**
 * v215 (audience reports): the Executive and Sponsor cuts of the same
 * payload. One set of numbers, three depths — the words differ, the
 * figures never do. A fact the payload does not carry is omitted, the
 * same rule the team recap has always kept.
 */

/** "waiting on Amy Approver; needed by Nov 12, 2026, waiting 14 days". */
function decisionTail(a: WeeklySyncAsk, todayKey: string): string {
  const who = a.recipients.length > 0 ? `waiting on ${a.recipients.join(", ")}` : "no one named yet";
  const when = a.deadline ? `needed by ${formatDateKey(a.deadline)}` : "no date set";
  const waited = daysBetween(dayKeyInZone(a.createdAt), todayKey);
  const age = waited > 0 ? `, waiting ${waited} ${plural(waited, "day", "days")}` : "";
  return `${who}; ${when}${age}`;
}

function countsLine(payload: WeeklySyncData): string {
  const { projects } = payload;
  const counts: [Health, number][] = [
    ["on_track", projects.filter((p) => p.health === "on_track").length],
    ["at_risk", projects.filter((p) => p.health === "at_risk").length],
    ["off_track", projects.filter((p) => p.health === "off_track").length],
  ];
  const groups = counts.filter(([, n]) => n > 0).map(([h, n]) => `${n} ${HEALTH_LABEL_LOWERCASE[h]}`);
  return `${projects.length} ${plural(projects.length, "project", "projects")}: ${groups.join(", ")}.`;
}

/**
 * The Executive cut: one screen. Decisions needed first, then the
 * exceptions only — a project the engine calls on track earns no lines
 * here beyond the count. Milestones ahead close it.
 */
export function buildExecutiveRecap(payload: WeeklySyncData, todayISO: string): string {
  const lines: string[] = [`Weekly sync — ${formatDateKeyLong(todayISO)} — Executive`];
  const { projects, asks } = payload;
  if (projects.length === 0) {
    lines.push("No active projects.");
    return lines.join("\n");
  }
  lines.push(countsLine(payload));

  lines.push("");
  lines.push("Decisions needed:");
  if (asks.length === 0) {
    lines.push("None waiting.");
  } else {
    asks.forEach((a, i) => {
      lines.push(`${i + 1}. ${a.title} (${a.projectName}) — ${decisionTail(a, todayISO)}`);
    });
  }

  const exceptions = projects.filter((p) => p.health !== "on_track");
  if (exceptions.length > 0) {
    lines.push("");
    lines.push("Exceptions:");
    for (const p of exceptions) {
      const reasons = healthReasonsLine(p.healthReasons);
      lines.push(`- ${p.name}: ${statusHeadline(p)}${reasons ? ` ${reasons}.` : ""}`);
    }
  }

  const milestones = payload.milestones ?? [];
  if (milestones.length > 0) {
    lines.push("");
    lines.push("Milestones ahead:");
    for (const m of milestones) lines.push(`- ${formatDateKey(m.date)}: ${m.title} (${m.projectName})`);
  }

  return lines.join("\n");
}

/** One sponsor project block: what's waiting, then the standing facts. */
function sponsorBlock(p: WeeklySyncProject, asks: WeeklySyncAsk[], todayISO: string): string[] {
  const lines: string[] = [`${p.name} — ${statusHeadline(p)}`];
  if (asks.length > 0) {
    lines.push("Waiting on a decision:");
    for (const a of asks) lines.push(`- ${a.title} — ${decisionTail(a, todayISO)}`);
  }
  const facts: string[] = [];
  if (p.overdueTasks > 0) facts.push(`${p.overdueTasks} ${plural(p.overdueTasks, "task", "tasks")} past due`);
  if (p.bac != null) {
    let budget = `Budget ${fmtMoney(p.bac)}, spent ${fmtMoney(p.spent ?? 0)}`;
    if (p.forecast != null) budget += `, forecast final cost ${fmtMoney(p.forecast)}`;
    if (p.cpi != null) budget += ` (CPI ${p.cpi.toFixed(2)})`;
    facts.push(budget);
  }
  if ((p.tasksTotal ?? 0) > 0) {
    const pct = p.percentComplete != null
      ? Math.round(p.percentComplete * 100)
      : Math.round(((p.tasksDone ?? 0) / (p.tasksTotal ?? 1)) * 100);
    facts.push(`${pct}% of work complete (${p.tasksDone ?? 0} of ${p.tasksTotal} tasks)`);
  }
  if ((p.highRisks ?? 0) > 0) facts.push(`${p.highRisks} high ${plural(p.highRisks ?? 0, "risk", "risks")} open`);
  else if ((p.openRisks ?? 0) > 0) facts.push(`${p.openRisks} ${plural(p.openRisks ?? 0, "risk", "risks")} open`);
  if ((p.pendingChanges ?? 0) > 0) facts.push(`${p.pendingChanges} scope ${plural(p.pendingChanges ?? 0, "change", "changes")} awaiting approval`);
  lines.push(facts.length > 0 ? `Status: ${facts.join(" · ")}` : "Status: nothing outstanding.");
  if ((p.topRisks ?? []).length > 0) {
    lines.push("Top risks:");
    for (const t of p.topRisks ?? []) lines.push(`- ${t}`);
  }
  if ((p.pendingChangeTitles ?? []).length > 0) {
    lines.push("Scope changes awaiting approval:");
    for (const t of p.pendingChangeTitles ?? []) lines.push(`- ${t}`);
  }
  return lines;
}

/**
 * The Sponsor cut: one block per project — the decisions waiting on the
 * sponsor first, then status against the plan in the sponsor's figures
 * (budget, forecast, work complete, risks, scope changes).
 */
export function buildSponsorRecap(payload: WeeklySyncData, todayISO: string): string {
  const lines: string[] = [`Weekly sync — ${formatDateKeyLong(todayISO)} — Sponsor`];
  const { projects, asks } = payload;
  if (projects.length === 0) {
    lines.push("No active projects.");
    return lines.join("\n");
  }
  projects.forEach((p, i) => {
    if (i > 0) lines.push("");
    lines.push(...sponsorBlock(p, asks.filter((a) => a.projectId === p.id), todayISO));
  });
  return lines.join("\n");
}
