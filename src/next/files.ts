// Files on a project (the Overview's Files card): wording and the same
// checks the server makes, so a wrong file is caught before it uploads.
// Pure, so it is tested without a browser.
import type { ProjectDocument } from "../lib/api";
import { dayKeyInZone, fmtBytes, todayKeyInZone } from "../lib/format";
import { addDays } from "../lib/today";

/** The kinds the server accepts (netlify/functions/documents.mts), by extension. */
const KINDS: Record<string, string> = {
  pdf: "PDF", doc: "Word", docx: "Word", xls: "Excel", xlsx: "Excel",
  jpg: "Image", jpeg: "Image", png: "Image", gif: "Image", webp: "Image",
};
export const FILE_ACCEPT = Object.keys(KINDS).map((e) => `.${e}`).join(",");
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** "PDF", "Word", "Excel", "Image" or "File". */
export function fileKind(name: string): string {
  return KINDS[extOf(name)] ?? "File";
}

/** A kind reason a file cannot be added, or null when it can. */
export function fileProblem(file: { name: string; size: number }): string | null {
  if (!KINDS[extOf(file.name)]) return `"${file.name}" can't be added. Use a PDF, Word, Excel or image file.`;
  if (file.size > MAX_FILE_BYTES) return `"${file.name}" is ${fmtBytes(file.size)}. Files can be up to 5 MB.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  return null;
}

/** "PDF · 1.2 MB · Added Dec 3" */
export function fileSub(d: Pick<ProjectDocument, "filename" | "size_bytes">, added: string): string {
  return `${fileKind(d.filename)} · ${fmtBytes(Number(d.size_bytes))} · Added ${added}`;
}

export const FILE_KIND_OPTIONS = [
  ["PDF", "PDF"], ["Word", "Word"], ["Excel", "Excel"], ["Image", "Images"], ["File", "Other file types"],
] as const;

type FileFilters = { search: string; type: string; added: string };
export const EMPTY_FILE_FILTERS: FileFilters = { search: "", type: "", added: "" };

export function filterProjectFiles(files: ProjectDocument[], filters: FileFilters, today = todayKeyInZone()): ProjectDocument[] {
  const words = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const firstDay = filters.added ? addDays(today, 1 - Number(filters.added)) : "";
  return files.filter((file) => {
    if (filters.type && fileKind(file.filename) !== filters.type) return false;
    if (!words.every((word) => file.filename.toLowerCase().includes(word))) return false;
    if (!firstDay) return true;
    const added = dayKeyInZone(file.created_at);
    return added >= firstDay && added <= today;
  });
}
