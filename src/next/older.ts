// Older records: read-only tables, with a CSV download, for parts of
// Tasketra that the new design retires (Dec 2026 usage: change requests,
// lessons, compliance and the comms plan had no real use; quality, vendors
// and RACI had a little). Pure, so it is tested without a browser.
import type { ChangeRequest, CommPlanItem, ComplianceItem, Lesson, ProcurementItem, QualityItem, RaciData } from "../lib/api";
import { RACI_ROLE_LABEL } from "../lib/raci";
import { fmtDay } from "../lib/format";

export type Column<T> = { label: string; get: (row: T) => string };
export type OlderSection = { key: string; title: string; what: string; columns: Column<any>[]; rows: any[]; file: string };

export type OlderData = {
  changes: ChangeRequest[];
  lessons: Lesson[];
  quality: QualityItem[];
  procurement: ProcurementItem[];
  compliance: ComplianceItem[];
  comms: CommPlanItem[];
  raci: RaciData | null;
};

const day = (d: string | null | undefined) => (d ? fmtDay(d) : "");
const text = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const words = (v: string) => v.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const money = (v: number | null) => (v === null || v === undefined ? "" : `$${Number(v).toLocaleString("en-US")}`);

const CR_STATUS: Record<ChangeRequest["status"], string> = { proposed: "Waiting for a decision", approved: "Approved", rejected: "Turned down", implemented: "Done" };
const LESSON_KIND: Record<Lesson["category"], string> = { went_well: "Went well", went_poorly: "Went badly", action_item: "Do next time" };
const QUALITY_STATUS: Record<QualityItem["status"], string> = { open: "Open", in_progress: "Being checked", passed: "Passed", failed: "Failed" };
const COMPLIANCE_STATUS: Record<ComplianceItem["status"], string> = { not_started: "Not started", in_progress: "In progress", compliant: "Met", non_compliant: "Not met" };
const PROCUREMENT_KIND: Record<ProcurementItem["category"], string> = { vendor: "Vendor", contract: "Contract", purchase_order: "Purchase order" };

/** Only the areas this project has records in, in a fixed order. */
export function olderSections(d: OlderData): OlderSection[] {
  const all: OlderSection[] = [
    {
      key: "raci", title: "Roles (RACI)", file: "roles-raci",
      what: "Who does each part of the work, who answers for it, who is asked and who is told.",
      ...raciTable(d.raci),
    },
    {
      key: "quality", title: "Quality checks", file: "quality-checks",
      what: "Standards, reviews and defects that were tracked for this project.",
      rows: d.quality,
      columns: [
        { label: "Check", get: (r: QualityItem) => r.title },
        { label: "Kind", get: (r: QualityItem) => words(r.category) },
        { label: "Status", get: (r: QualityItem) => QUALITY_STATUS[r.status] ?? words(r.status) },
        { label: "Owner", get: (r: QualityItem) => text(r.owner_name) },
        { label: "Details", get: (r: QualityItem) => text(r.description) },
        { label: "Added", get: (r: QualityItem) => day(r.created_at) },
      ],
    },
    {
      key: "procurement", title: "Vendors and purchases", file: "vendors",
      what: "Vendors, contracts and purchase orders.",
      rows: d.procurement,
      columns: [
        { label: "Vendor", get: (r: ProcurementItem) => r.vendor_name },
        { label: "Kind", get: (r: ProcurementItem) => PROCUREMENT_KIND[r.category] ?? words(r.category) },
        { label: "Status", get: (r: ProcurementItem) => words(r.status) },
        { label: "Cost", get: (r: ProcurementItem) => money(r.cost) },
        { label: "Starts", get: (r: ProcurementItem) => day(r.start_date) },
        { label: "Ends", get: (r: ProcurementItem) => day(r.end_date) },
        { label: "Owner", get: (r: ProcurementItem) => text(r.owner_name) },
        { label: "Details", get: (r: ProcurementItem) => text(r.description) },
      ],
    },
    {
      key: "changes", title: "Change requests", file: "change-requests",
      what: "Requests to change the scope, schedule or budget, and what was decided.",
      rows: d.changes,
      columns: [
        { label: "Change", get: (r: ChangeRequest) => r.title },
        { label: "Status", get: (r: ChangeRequest) => CR_STATUS[r.status] ?? words(r.status) },
        { label: "Asked by", get: (r: ChangeRequest) => text(r.requested_by) },
        { label: "Decided by", get: (r: ChangeRequest) => text(r.decided_by) },
        { label: "Days added", get: (r: ChangeRequest) => text(r.schedule_impact_days) },
        { label: "Cost", get: (r: ChangeRequest) => money(r.budget_impact) },
        { label: "Sign-offs", get: (r: ChangeRequest) => (r.ccb_approvals?.length ? String(r.ccb_approvals.length) : "") },
        { label: "Why", get: (r: ChangeRequest) => text(r.reason) },
        { label: "Details", get: (r: ChangeRequest) => text(r.description) },
        { label: "Added", get: (r: ChangeRequest) => day(r.created_at) },
      ],
    },
    {
      key: "compliance", title: "Compliance", file: "compliance",
      what: "Rules, policies and contract terms the project had to meet.",
      rows: d.compliance,
      columns: [
        { label: "Requirement", get: (r: ComplianceItem) => r.title },
        { label: "Kind", get: (r: ComplianceItem) => words(r.category) },
        { label: "Status", get: (r: ComplianceItem) => COMPLIANCE_STATUS[r.status] ?? words(r.status) },
        { label: "Due", get: (r: ComplianceItem) => day(r.due_date) },
        { label: "Owner", get: (r: ComplianceItem) => text(r.owner_name) },
        { label: "Details", get: (r: ComplianceItem) => text(r.description) },
      ],
    },
    {
      key: "comms", title: "Communication plan", file: "communication-plan",
      what: "Who hears about the project, about what, how and how often.",
      rows: d.comms,
      columns: [
        { label: "Who", get: (r: CommPlanItem) => r.audience },
        { label: "About", get: (r: CommPlanItem) => r.topic },
        { label: "How often", get: (r: CommPlanItem) => words(r.frequency) },
        { label: "How", get: (r: CommPlanItem) => words(r.channel) },
        { label: "Owner", get: (r: CommPlanItem) => text(r.owner_name) },
        { label: "Notes", get: (r: CommPlanItem) => text(r.notes) },
      ],
    },
    {
      key: "lessons", title: "Lessons learned", file: "lessons-learned",
      what: "What went well, what did not, and what to do next time.",
      rows: d.lessons,
      columns: [
        { label: "Lesson", get: (r: Lesson) => r.summary },
        { label: "Kind", get: (r: Lesson) => LESSON_KIND[r.category] ?? words(r.category) },
        { label: "Owner", get: (r: Lesson) => text(r.owner_name) },
        { label: "Status", get: (r: Lesson) => (r.status === "done" ? "Done" : "Open") },
        { label: "Details", get: (r: Lesson) => text(r.details) },
        { label: "Added", get: (r: Lesson) => day(r.created_at) },
      ],
    },
  ];
  return all.filter((s) => s.rows.length > 0);
}

type RaciRowT = RaciData["rows"][number];

/** RACI as a grid: one row per phase or task, one column per person, the role in words. */
function raciTable(raci: RaciData | null): Pick<OlderSection, "rows" | "columns"> {
  if (!raci || raci.assignments.length === 0) return { rows: [], columns: [] };
  const used = raci.people.filter((p) => raci.assignments.some((a) => a.personKey === p.key));
  const rows = raci.rows.filter((r) => raci.assignments.some((a) => a.itemId === r.id));
  const role = (itemId: string, personKey: string) => {
    const a = raci.assignments.find((x) => x.itemId === itemId && x.personKey === personKey);
    return a ? RACI_ROLE_LABEL[a.role] ?? a.role : "";
  };
  return {
    rows,
    columns: [
      { label: "Work", get: (r: RaciRowT) => r.title },
      ...used.map((p) => ({ label: p.role ? `${p.name} (${p.role})` : p.name, get: (r: RaciRowT) => role(r.id, p.key) })),
    ],
  };
}

/** One CSV cell: quoted when needed, and never read as a formula by a spreadsheet. */
export function csvCell(v: string): string {
  let s = v ?? "";
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(section: Pick<OlderSection, "columns" | "rows">): string {
  const lines = [section.columns.map((c) => csvCell(c.label)).join(",")];
  for (const r of section.rows) lines.push(section.columns.map((c) => csvCell(c.get(r))).join(","));
  return lines.join("\r\n") + "\r\n";
}

/** "case-system-vendors.csv" */
export function csvName(projectName: string, file: string): string {
  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "project";
  return `${slug}-${file}.csv`;
}
