import type { CharterApproval } from "../lib/api";
import type { ProjectSize } from "../lib/projectView";
import { CHARTER_LIGHT_FIELDS, type Charter, type CharterField } from "../lib/charter";
import { fmtDay } from "../lib/format";
import { dateInputValue } from "./team";

/** A moment shown as the reader's own calendar day ("Dec 4, 2026"). */
const onDay = (iso: string) => fmtDay(dateInputValue(new Date(iso)));

/** Each charter section in plain words, in document order, with the help shown while editing. */
export const CHARTER_SECTIONS: { key: CharterField; label: string; help: string; rows: number }[] = [
  { key: "purpose", label: "Purpose", help: "Why this project exists, in a few sentences.", rows: 3 },
  { key: "objectives", label: "Objectives", help: "What the project will achieve. One per line.", rows: 4 },
  { key: "scope_in", label: "In scope", help: "What the project will deliver.", rows: 4 },
  { key: "scope_out", label: "Out of scope", help: "What it will not do, so nobody expects it.", rows: 3 },
  { key: "sponsor", label: "Sponsor", help: "The person who approves the charter and backs the project.", rows: 1 },
  { key: "pm_authority", label: "Authority level", help: "What the project manager can approve without asking: spend, scope changes, dates.", rows: 2 },
  { key: "budget", label: "Summary budget", help: "The overall budget, in a sentence or a figure.", rows: 1 },
  { key: "timeline", label: "Summary timeline", help: "When it starts and when it should finish.", rows: 1 },
  { key: "success", label: "Success measures", help: "How you will know it worked.", rows: 2 },
  { key: "risks", label: "High-level risks", help: "The big things that could get in the way.", rows: 3 },
  { key: "exit_criteria", label: "Exit criteria", help: "What has to be true to close the project.", rows: 3 },
];

/** The four essentials a charter needs before a sponsor can approve it. */
export const CHARTER_ESSENTIALS: { key: CharterField; label: string }[] = [
  { key: "purpose", label: "Purpose" },
  { key: "objectives", label: "Objectives" },
  { key: "scope_in", label: "In scope" },
  { key: "sponsor", label: "Sponsor" },
];

/** Light projects show the five essentials, plus any section that already has text. */
export function visibleSections(size: ProjectSize | undefined, charter: Charter, showAll: boolean) {
  if (showAll || size !== "light") return CHARTER_SECTIONS;
  return CHARTER_SECTIONS.filter((s) => CHARTER_LIGHT_FIELDS.includes(s.key) || !!charter[s.key]?.trim());
}

export function hasCharter(charter: Charter | undefined, originalId?: string | null): boolean {
  return !!originalId || Object.values(charter ?? {}).some((v) => !!v?.trim());
}

export type ApprovalView = { label: string; detail: string; tone: "ok" | "soon" | "neutral"; canSend: boolean; sendLabel: string };

/** The sponsor approval in words, so the color is never the only signal. */
export function approvalView(a: CharterApproval | null): ApprovalView {
  if (!a) {
    return { label: "Not sent for approval", detail: "When the charter reads final, send it to your sponsor. They answer from a link, with no account needed.", tone: "neutral", canSend: true, sendLabel: "Send to sponsor for approval" };
  }
  const who = a.responderName || "Your sponsor";
  const changed = a.outdated ? " The charter has changed since then." : "";
  if (a.status === "approved") {
    return { label: `Approved by ${who}`, detail: `On ${onDay(a.respondedAt ?? a.requestedAt)}.${changed}`, tone: a.outdated ? "soon" : "ok", canSend: a.outdated, sendLabel: "Send the new version for approval" };
  }
  if (a.status === "changes_requested") {
    return { label: `${who} asked for changes`, detail: `On ${onDay(a.respondedAt ?? a.requestedAt)}. Update the charter, then send it again.`, tone: "soon", canSend: true, sendLabel: "Send it again for approval" };
  }
  return {
    label: "Waiting for your sponsor",
    detail: `Sent on ${onDay(a.requestedAt)}.${a.outdated ? " The charter has changed since you sent it." : ""}`,
    tone: "soon", canSend: a.outdated, sendLabel: "Send the new version instead",
  };
}
