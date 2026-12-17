import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, importTaskError, parseProjectCsv, type ImportTask } from "../../lib/projectImport";
import { useDocumentTitle } from "../../lib/documentTitle";
import { kindMessage } from "../people";
import { projectHref } from "../project";

type Column = keyof ImportTask;
type Mapping = Record<Column, string>;
const EMPTY: Mapping = { title: "", dueDate: "", description: "" };
const FIELDS: readonly [Column, string][] = [["title", "Task name"], ["dueDate", "Due date"], ["description", "Description"]];
const ALIASES: Record<Column, string[]> = {
  title: ["task", "task name", "task title", "action item", "name", "title"],
  dueDate: ["due", "due date", "due on", "deadline"],
  description: ["description", "notes", "details"],
};
const EXAMPLE_ROWS = [
  ["Review charter", "2027-01-15", "Confirm the scope"],
  ["Schedule kickoff", "", "Invite the project team"],
];
const EXAMPLE_CSV = [FIELDS.map(([, label]) => label), ...EXAMPLE_ROWS].map((row) => row.join(",")).join("\r\n") + "\r\n";

export default function ProjectImport() {
  useDocumentTitle("Import tasks");
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [source, setSource] = useState<ReturnType<typeof parseProjectCsv> | null>(null);
  const [map, setMap] = useState<Mapping>(EMPTY);
  const [preview, setPreview] = useState<{ id: string; tasks: ImportTask[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reading = useRef(0);
  const submitting = useRef(false);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    const request = ++reading.current;
    setSource(null);
    setPreview(null);
    setError("");
    if (!file) return;
    if (file.size > IMPORT_MAX_BYTES) { setError("Choose a CSV smaller than 128 KB."); return; }
    try {
      const parsed = parseProjectCsv(await file.text());
      if (request !== reading.current) return;
      setSource(parsed);
      const guesses = { ...EMPTY };
      for (const [field] of FIELDS) {
        const index = parsed.headers.findIndex((header) => ALIASES[field].includes(header.toLowerCase()));
        if (index >= 0) guesses[field] = String(index);
      }
      setMap(guesses);
    } catch (err) {
      if (request === reading.current) setError(kindMessage(err, "That CSV could not be read."));
    }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!source || !map.title) return;
    setError("");
    const at = (row: string[], column: Column) => map[column] === "" ? "" : row[Number(map[column])];
    setPreview({ id: crypto.randomUUID(), tasks: source.rows.map((row) => ({ title: at(row, "title"), dueDate: at(row, "dueDate"), description: at(row, "description") })) });
  }

  const invalid = preview?.tasks.filter(importTaskError).length ?? 0;

  async function commit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview || invalid || !name.trim() || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const { project } = await api.importProjectTasks(preview.id, name.trim(), preview.tasks);
      navigate(projectHref(project.id, "tasks"), { replace: true });
    } catch (err) {
      setError(kindMessage(err, "We could not import the tasks. Your review is still here."));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function edit(index: number, field: Column, value: string) {
    setPreview((current) => current && { ...current, tasks: current.tasks.map((task, i) => i === index ? { ...task, [field]: value } : task) });
  }

  return (
    <>
      <div className="nx-page-head">
        <div><p className="nx-crumb"><Link to="/projects">Projects</Link></p><h1 className="nx-h1">Import tasks from CSV</h1></div>
      </div>
      {preview ? (
        <form className="nx-card nx-card-pad nx-import" onSubmit={commit}>
          <h2>Review tasks</h2>
          <p role="status">{preview.tasks.length} tasks · {invalid} to correct</p>
          <label className="nx-field"><span className="nx-field-label">Project name</span>
            <input className="nx-input" required maxLength={200} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
          </label>
          <div className="nx-import-table">
            <table><thead><tr><th scope="col">Row</th>{FIELDS.map(([field, label]) => <th key={field} scope="col">{label}</th>)}<th scope="col">Check</th></tr></thead>
              <tbody>{preview.tasks.map((task, index) => (
                <tr key={index}><th scope="row">{index + 1}</th>
                  {FIELDS.map(([field, label]) => (
                    <td key={field}><input className="nx-input" aria-label={`Row ${index + 1} ${label}`} value={task[field]}
                      disabled={busy} onChange={(event) => edit(index, field, event.target.value)} /></td>
                  ))}
                  <td>{importTaskError(task) ?? "Ready"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {error && <p role="alert" className="nx-error">{error}</p>}
          <div className="nx-help-actions">
            <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => { setError(""); setPreview(null); }}>Back to mapping</button>
            <button type="submit" className="nx-btn nx-btn-primary" disabled={busy || invalid > 0 || !name.trim()}>{busy ? "Importing…" : "Create project and import tasks"}</button>
          </div>
        </form>
      ) : (
        <form className="nx-card nx-card-pad nx-import" onSubmit={review}>
          <h2>Choose a CSV and map its columns</h2>
          <p id="nx-import-format" className="nx-muted">
            Put the column headings in the first row and one task on each row below. Only a task name is required.
            If you include a due date, use YYYY-MM-DD. Save the sheet as a CSV with up to {IMPORT_MAX_ROWS} tasks.
          </p>
          {!source && (
            <section className="nx-import-example" aria-labelledby="nx-import-example-title">
              <h3 id="nx-import-example-title">Example spreadsheet</h3>
              <table>
                <thead><tr>{FIELDS.map(([field, label]) => <th key={field} scope="col">{label}</th>)}</tr></thead>
                <tbody>{EXAMPLE_ROWS.map(([title, dueDate, description]) => (
                  <tr key={title}><td>{title}</td><td>{dueDate}</td><td>{description}</td></tr>
                ))}</tbody>
              </table>
              <a className="nx-btn nx-btn-outline" download="tasketra-task-import-template.csv"
                href={`data:text/csv;charset=utf-8,${encodeURIComponent(EXAMPLE_CSV)}`}>Download starter CSV</a>
            </section>
          )}
          <label className="nx-field"><span className="nx-field-label">CSV file</span>
            <input className="nx-input" type="file" accept=".csv,text/csv" aria-describedby="nx-import-format" onChange={upload} />
          </label>
          {source && <p className="nx-muted">Match your spreadsheet headings to the Tasketra fields below. For example, map Action Item to Task name and Deadline to Due date.</p>}
          {source && FIELDS.map(([field, label]) => (
            <div className="nx-daily-project" key={field}>
              <label htmlFor={`nx-import-${field}`}>{label}</label>
              <select className="nx-input" id={`nx-import-${field}`} required={field === "title"} value={map[field]}
                onChange={(event) => setMap({ ...map, [field]: event.target.value })}>
                <option value="">{field === "title" ? "Choose a column" : "Skip this field"}</option>
                {source.headers.map((header, index) => <option key={index} value={index}>{header}</option>)}
              </select>
            </div>
          ))}
          {error && <p role="alert" className="nx-error">{error}</p>}
          <button type="submit" className="nx-btn nx-btn-primary" disabled={!source || !map.title}>Review tasks</button>
        </form>
      )}
    </>
  );
}
