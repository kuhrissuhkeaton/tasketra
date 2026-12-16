import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type PortfolioProjectSummary, type Project, type Task, type TodayData, type WeeklyReport } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { HEALTH_LABEL } from "../../lib/healthLabels";
import { dayKeyInZone, fmtDay, todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { CheckInForm } from "./CheckIn";
import { draftReport, reportText, snapshot, sourceCount, weekOf, weekTitle, type Draft, type Format, type Health } from "../report";

type Data = { project: Project; report: WeeklyReport; tasks: Task[]; today: TodayData | null; summary: PortfolioProjectSummary | null };
const HEALTHS: Health[] = ["on_track", "at_risk", "off_track"];
const FORMATS: { key: Format | "pdf"; label: string }[] = [
  { key: "email", label: "Email" },
  { key: "chat", label: "Chat message" },
  { key: "pdf", label: "PDF" },
];

/**
 * The weekly status report (mockup U6), drafted from the week's work.
 * Edits stay in the report: they never change the plan itself.
 */
type PreviewUpdate = { id: string; body: string; kind: "report" | "checkin"; created_at: string };
type StatusPreview = {
  listUpdates: (projectId: string) => Promise<PreviewUpdate[]>;
  saveReport: (projectId: string, body: string, health: Health) => Promise<unknown>;
};

export default function Report({ preview }: { preview?: StatusPreview } = {}) {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [format, setFormat] = useState<Format | "pdf">("email");
  const [saving, setSaving] = useState(false);
  const [updates, setUpdates] = useState<PreviewUpdate[]>([]);
  const [writing, setWriting] = useState(false);
  const readOnly = user?.plan === "paused" || Boolean(preview && data?.project.closed_at);
  useDocumentTitle(data ? `Weekly status · ${data.project.name}` : "Weekly status");

  const todayKey = todayKeyInZone();
  const week = useMemo(() => weekOf(todayKey), [todayKey]);

  async function load() {
    setFailed(false);
    try {
      const [{ project }, report, { tasks }, today, portfolio, history] = await Promise.all([
        api.getProject(id),
        api.getWeeklyReport(id),
        api.listTasks(id),
        api.getToday(id).catch(() => null),
        api.getPortfolio(id).catch(() => null),
        preview?.listUpdates(id) ?? Promise.resolve([]),
      ]);
      const summary = portfolio?.projects.find((p) => p.id === id) ?? null;
      setData({ project, report, tasks, today, summary });
      setUpdates(history);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setData(null); setDraft(null); load(); }, [id]);

  const first = useMemo(
    () => data && draftReport({ report: data.report, today: data.today, tasks: data.tasks, week, health: data.summary?.health ?? null, stage: data.report.stage ?? data.project.stage ?? null }),
    [data, week],
  );
  useEffect(() => { if (first && !draft) setDraft(first); }, [first, draft]);

  if (failed) return <LoadError what="the report" onRetry={load} />;
  if (!data || !draft || !first) return <Loading label="Drafting your report" />;

  const base = `${NEXT_BASE}/projects/${id}`;
  const snap = snapshot(data.report, data.today);
  const count = sourceCount(data.report, data.today);
  const text = reportText(draft, data.project.name, week, format === "chat" ? "chat" : "email", snap);
  const edited = JSON.stringify(draft) !== JSON.stringify(first);
  const set = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch });

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: "Report copied", detail: format === "chat" ? "Paste it into your team chat." : "Paste it into an email." });
    } catch {
      toast.show({ title: "We could not copy that", detail: "Select the text in the preview and copy it yourself." });
    }
  }

  async function save() {
    setSaving(true);
    try {
      const body = reportText(draft!, data!.project.name, week, "email", snap);
      if (preview) {
        await preview.saveReport(id, body, draft!.health);
        await load();
      } else {
        await api.createStatusUpdate(id, body, draft!.health);
      }
      toast.show({ title: "Saved to this project's updates", detail: "Your team can see it in the project history." });
    } catch {
      toast.show({ title: "That did not save", detail: "Nothing was lost. Try again in a moment." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div style={{ minWidth: 0 }}>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects`}>Projects</Link> / <Link to={base}>{data.project.name}</Link> / Status</p>
          <h1 className="nx-h1">{weekTitle(week)}</h1>
        </div>
      </div>
      <ProjectTabs projectId={id} />

      <div className="nx-split">
        <article className="nx-card nx-card-pad nx-report" aria-label="Report">
          <p className="nx-print-only nx-report-print-title">{data.project.name}: {weekTitle(week)}</p>

          <section className="nx-report-section" aria-labelledby="nx-r-overall">
            <h2 className="nx-report-h" id="nx-r-overall">Overall</h2>
            <div className="nx-seg" role="radiogroup" aria-label="Overall health">
              {HEALTHS.map((h) => (
                <button key={h} type="button" role="radio" aria-checked={draft.health === h} className="nx-seg-btn" disabled={readOnly} onClick={() => set({ health: h })}>
                  {HEALTH_LABEL[h]}
                </button>
              ))}
            </div>
            <label className="nx-sr-only" htmlFor="nx-r-summary">Summary</label>
            <textarea id="nx-r-summary" className="nx-input nx-report-text" rows={3} value={draft.summary} disabled={readOnly} onChange={(e) => set({ summary: e.target.value })} />
          </section>

          <ListSection id="done" title="Done this week" source={`From ${data.report.tasksCompleted.length} completed ${data.report.tasksCompleted.length === 1 ? "task" : "tasks"}`}
            value={draft.done} empty="Nothing was finished this week." readOnly={readOnly} onChange={(v) => set({ done: v })} />
          <ListSection id="next" title="Next week" source={`From tasks due ${weekRange(week.nextStart, week.nextEnd)}`}
            value={draft.next} empty="Nothing is due next week." readOnly={readOnly} onChange={(v) => set({ next: v })} />
          <ListSection id="risks" title="Risks and decisions needed" source="From the risk log and waiting decisions"
            value={draft.risks} empty="No urgent risks or waiting decisions." readOnly={readOnly} onChange={(v) => set({ risks: v })} />

          <section className="nx-report-section" aria-labelledby="nx-r-snap">
            <div className="nx-report-head">
              <h2 className="nx-report-h" id="nx-r-snap">Snapshot</h2>
              <span className="nx-hint">Live from the plan</span>
            </div>
            <ul className="nx-snap">
              {snap.map((s) => <li key={s.label}><span className="nx-muted">{s.label}:</span> {s.value}</li>)}
            </ul>
          </section>

          <p className="nx-hint nx-no-print">
            Drafted from {count} {count === 1 ? "update" : "updates"} this week. Edit anything. Changes here do not alter the plan.{" "}
            {edited && !readOnly && <button type="button" className="nx-more" onClick={() => setDraft(first)}>Redraft</button>}
          </p>
        </article>

        <aside className="nx-card nx-card-pad nx-share nx-no-print" aria-labelledby="nx-share-title">
          <h2 className="nx-report-h" id="nx-share-title">Share it</h2>
          <div className="nx-field">
            <p className="nx-field-label" id="nx-format-label">Format</p>
            <div className="nx-seg" role="radiogroup" aria-labelledby="nx-format-label">
              {FORMATS.map((f) => (
                <button key={f.key} type="button" role="radio" aria-checked={format === f.key} className="nx-seg-btn" onClick={() => setFormat(f.key)}>{f.label}</button>
              ))}
            </div>
          </div>

          {format === "pdf" ? (
            <>
              <p className="nx-hint">Opens your browser's print window. Choose "Save as PDF" to keep a copy.</p>
              <button type="button" className="nx-btn nx-btn-primary" onClick={() => window.print()}>Print or save as PDF</button>
            </>
          ) : (
            <>
              <label className="nx-field-label" htmlFor="nx-r-preview">Preview</label>
              <textarea id="nx-r-preview" className="nx-input nx-report-preview" readOnly value={text} rows={12} />
              <button type="button" className="nx-btn nx-btn-primary" onClick={copy}>Copy {format === "chat" ? "chat message" : "for email"}</button>
            </>
          )}

          {!readOnly && (
            <div className="nx-share-save">
              <button type="button" className="nx-btn nx-btn-outline" disabled={saving} onClick={save}>{saving ? "Saving..." : "Save to project updates"}</button>
              <p className="nx-hint">Keeps this week's report in the project history.</p>
            </div>
          )}
          <p className="nx-hint">Sending and scheduling from Tasketra are not ready yet. For now, copy the report into your email or chat.</p>
        </aside>
      </div>
      {preview && (
        <section className="nx-card nx-card-pad nx-no-print" aria-labelledby="nx-status-updates">
          <h2 className="nx-report-h" id="nx-status-updates">Project updates</h2>
          {!readOnly && (writing
            ? <CheckInForm projectId={id} onCancel={() => setWriting(false)} onPosted={async () => { setWriting(false); await load(); if (!edited) setDraft(null); }} />
            : <button type="button" className="nx-btn nx-btn-outline" onClick={() => setWriting(true)}>Write a check-in</button>)}
          {updates.length === 0 && <p className="nx-muted">No updates have been posted yet.</p>}
          {updates.map((update) => (
            <details key={update.id} className="nx-report-section">
              <summary>{update.kind === "report" ? "Weekly status report" : "Check-in"} · {fmtDay(dayKeyInZone(update.created_at))}</summary>
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{update.body}</p>
            </details>
          ))}
        </section>
      )}
    </>
  );
}

const weekRange = (a: string, b: string) => `${fmtDay(a, { year: false })} to ${fmtDay(b, { year: false })}`;

function ListSection({ id, title, source, value, empty, readOnly, onChange }: {
  id: string; title: string; source: string; value: string; empty: string; readOnly: boolean; onChange: (v: string) => void;
}) {
  const rows = Math.max(2, value.split("\n").length + 1);
  return (
    <section className="nx-report-section" aria-labelledby={`nx-r-${id}`}>
      <div className="nx-report-head">
        <h2 className="nx-report-h" id={`nx-r-${id}`}>{title}</h2>
        <span className="nx-hint">{source}</span>
      </div>
      <label className="nx-sr-only" htmlFor={`nx-r-${id}-text`}>{title}, one item per line</label>
      <textarea
        id={`nx-r-${id}-text`}
        className="nx-input nx-report-text nx-report-list"
        rows={rows}
        value={value}
        placeholder={empty}
        disabled={readOnly}
        onChange={(e) => onChange(e.target.value)}
      />
      {!readOnly && <p className="nx-hint nx-no-print">One item per line.</p>}
    </section>
  );
}
