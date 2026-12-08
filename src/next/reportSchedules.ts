// Scheduled reports (mockup R6: "How often? Once / Every Friday / Monthly").
// Wording and form rules for the Reports page. Pure, so it can be tested
// without rendering. The sending itself happens on the server
// (netlify/functions/send-reports.mts), at 8am in the sender's time zone.
import type { ReportSchedule } from "../lib/api";
import { fmtDay } from "../lib/format";
import { parseEmails } from "./people";

export type Often = "once" | "weekly" | "monthly";
export const OFTEN: { key: Often; label: string }[] = [
  { key: "once", label: "Once" },
  { key: "weekly", label: "Every week" },
  { key: "monthly", label: "Monthly" },
];
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MAX_RECIPIENTS = 10;

export function ordinal(n: number): string {
  const s = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
  return `${n}${s}`;
}

/** The addresses typed into the box, or a kind reason they cannot be used. */
export function readRecipients(text: string): { ok: string[] } | { error: string } {
  const { valid, invalid } = parseEmails(text);
  if (invalid.length) return { error: `${invalid[0]} does not look like an email address. Check it and try again.` };
  if (valid.length === 0) return { error: "Add at least one email address." };
  if (valid.length > MAX_RECIPIENTS) return { error: `A report can go to up to ${MAX_RECIPIENTS} people. Remove ${valid.length - MAX_RECIPIENTS} to continue.` };
  return { ok: valid.map((e) => e.toLowerCase()) };
}

/** "Every Friday at 8am your time" */
export function whenWords(s: Pick<ReportSchedule, "frequency" | "weekday" | "monthDay">): string {
  return s.frequency === "weekly"
    ? `Every ${WEEKDAYS[s.weekday ?? 5]} at 8am`
    : `Monthly on the ${ordinal(s.monthDay ?? 1)} at 8am`;
}

/** "Last sent Dec 11: sent to 2 of 2", "Paused", "Not sent yet" */
export function statusWords(s: Pick<ReportSchedule, "paused" | "lastSentOn" | "lastResult">): string {
  const last = s.lastSentOn ? `Last sent ${fmtDay(s.lastSentOn, { year: false })}${s.lastResult ? `: ${s.lastResult}` : ""}.` : s.lastResult ? `${s.lastResult[0].toUpperCase()}${s.lastResult.slice(1)}.` : "Not sent yet.";
  return s.paused ? `Paused. ${last}` : last;
}

/** What the main button says for each choice. */
export function sendLabel(often: Often, editing: boolean): string {
  if (editing) return "Save changes";
  return often === "once" ? "Send now" : "Schedule report";
}
