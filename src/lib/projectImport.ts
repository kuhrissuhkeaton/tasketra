export const IMPORT_MAX_ROWS = 200;
export const IMPORT_MAX_BYTES = 128 * 1024;
export type ImportTask = { title: string; dueDate: string; description: string };

export function parseProjectCsv(text: string): { headers: string[]; rows: string[][] } {
  const input = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closed = false;

  function finishField() {
    row.push(field.trim());
    field = "";
    closed = false;
  }
  function finishRow() {
    finishField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
    if (rows.length > IMPORT_MAX_ROWS + 1) throw new Error(`Import up to ${IMPORT_MAX_ROWS} tasks at a time.`);
  }

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === ",") finishField();
    else if (char === "\n") finishRow();
    else if (char === '"' && !field && !closed) quoted = true;
    else if (char === '"' || closed) throw new Error("Check the quotation marks in your CSV.");
    else field += char;
  }
  if (quoted) throw new Error("One quoted field in the CSV did not close.");
  finishRow();

  const [headers, ...data] = rows;
  if (!headers?.length || !data.length) throw new Error("Include a header row and at least one task.");
  if (headers.length > 30 || headers.some((header) => !header || header.length > 100)) {
    throw new Error("Use up to 30 columns with short, nonempty headings.");
  }
  if (data.some((record) => record.length !== headers.length)) {
    throw new Error("Each task row needs the same number of columns as the header. Quote values that contain commas.");
  }
  return { headers, rows: data };
}

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function importTaskError(task: ImportTask): string | null {
  if (!task.title.trim() || task.title.trim().length > 300) return "Enter a task name between 1 and 300 characters.";
  if (task.dueDate.trim() && !isDate(task.dueDate.trim())) return "Use YYYY-MM-DD for the due date, or leave it blank.";
  if (task.description.trim().length > 4000) return "Keep the description to 4,000 characters.";
  return null;
}
