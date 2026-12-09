// Closing a project, in plain words. The five checklist items keep the keys
// the older design saved, so every past closure record still reads the same.
// Beside each item, the facts from the project, so nobody ticks from memory.
// Pure: tested without a browser.
import type { CharterApproval } from "../lib/api";
import { fmtMoney } from "../lib/format";

export type ClosureKey = "finalLessons" | "openItemsResolved" | "budgetReconciled" | "stakeholderSignoff" | "documentsArchived";

export const CLOSURE_ITEMS: { key: ClosureKey; label: string; area: string }[] = [
  { key: "finalLessons", label: "Lessons learned written down", area: "lessons" },
  { key: "openItemsResolved", label: "Open risks and issues closed or accepted", area: "risks" },
  { key: "budgetReconciled", label: "Final spending checked against the budget", area: "budget" },
  { key: "stakeholderSignoff", label: "Sponsor or key people signed off", area: "charter" },
  { key: "documentsArchived", label: "Files saved or handed over", area: "home" },
];

export type ClosureFacts = {
  lessons: number | null;
  openRisks: number | null;
  openIssues: number | null;
  budget: { total: number | null; spent: number } | null;
  approval: CharterApproval | null | undefined;
  files: number | null;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the project shows for one checklist item, or null if it couldn't be read. */
export function closureFact(key: ClosureKey, f: ClosureFacts): string | null {
  switch (key) {
    case "finalLessons":
      if (f.lessons === null) return null;
      return f.lessons === 0 ? "No lessons recorded yet." : `${plural(f.lessons, "lesson")} recorded.`;
    case "openItemsResolved": {
      if (f.openRisks === null || f.openIssues === null) return null;
      if (f.openRisks + f.openIssues === 0) return "No open risks or issues.";
      const parts = [f.openRisks && plural(f.openRisks, "risk"), f.openIssues && plural(f.openIssues, "issue")].filter(Boolean);
      return `${parts.join(" and ")} still open.`;
    }
    case "budgetReconciled":
      if (!f.budget) return null;
      if (f.budget.total === null) return f.budget.spent > 0 ? `${fmtMoney(f.budget.spent)} spent. No total budget was set.` : "No budget or spending recorded.";
      return `Spent ${fmtMoney(f.budget.spent)} of ${fmtMoney(f.budget.total)}${f.budget.spent > f.budget.total ? `, ${fmtMoney(f.budget.spent - f.budget.total)} over` : ""}.`;
    case "stakeholderSignoff":
      if (f.approval === undefined) return null;
      if (!f.approval) return "The charter was never sent for approval.";
      if (f.approval.status === "approved") return `Charter approved by ${f.approval.responderName ?? "the sponsor"}.`;
      if (f.approval.status === "changes_requested") return `${f.approval.responderName ?? "The sponsor"} asked for changes to the charter.`;
      return "The sponsor hasn't answered the charter approval yet.";
    case "documentsArchived":
      if (f.files === null) return null;
      return f.files === 0 ? "No files on this project." : `${plural(f.files, "file")} on this project.`;
  }
}

/** Whether a fact needs a second look before closing (shown with "!" and words, never color alone). */
export function closureNeedsLook(key: ClosureKey, f: ClosureFacts): boolean {
  switch (key) {
    case "finalLessons": return f.lessons === 0;
    case "openItemsResolved": return (f.openRisks ?? 0) + (f.openIssues ?? 0) > 0;
    case "budgetReconciled": return !!f.budget && f.budget.total !== null && f.budget.spent > f.budget.total;
    case "stakeholderSignoff": return f.approval !== undefined && (f.approval === null || f.approval.status !== "approved");
    case "documentsArchived": return false;
  }
}

export function closureDone(checklist: Record<string, boolean> | null | undefined): number {
  return CLOSURE_ITEMS.filter((i) => checklist?.[i.key]).length;
}
