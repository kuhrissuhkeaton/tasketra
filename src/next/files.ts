// Files on a project (the Overview's Files card): wording and the same
// checks the server makes, so a wrong file is caught before it uploads.
// Pure, so it is tested without a browser.
import type { ProjectDocument } from "../lib/api";
import { fmtBytes } from "../lib/format";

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
export function fileSub(d: ProjectDocument, added: string): string {
  return `${fileKind(d.filename)} · ${fmtBytes(Number(d.size_bytes))} · Added ${added}`;
}
