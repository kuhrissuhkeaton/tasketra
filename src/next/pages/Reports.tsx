import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type Decision, type PortfolioProjectSummary, type ReportSchedule, type Risk, type StageData, type Task } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { kindMessage } from "../people";
import { OFTEN, WEEKDAYS, ordinal, readRecipients, sendLabel, statusWords, whenWords, type Often } from "../reportSchedules";
import { useDocumentTitle } from "../../lib/documentTitle";
import { todayKeyInZone } from "../../lib/format";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { NEXT_BASE } from "../nav";
import { ALL_PROJECTS } from "../weeklyRollup";
import { AllProjectsReport } from "./AllProjectsReport";
import { AUDIENCES, SECTIONS, buildReport, defaultSections, reportAsText, type Audience, type BoardReport, type Section } from "../boardReport";

type ProjectData = { summary: PortfolioProjectSummary; stage: StageData; risks: Risk[]; decisions: Decision[]; tasks: Task[] };

/** Reports (mockups R6, R20): answer three questions, get a one-page summary. */
export default function Reports() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [projects, setProjects] = useState<PortfolioProjectSummary[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [data, setData] = useState<ProjectData | null>(null);
  const [failed, setFailed] = useState(false);
  const [audience, setAudience] = useState<Audience>("sponsor");
  const [sections, setSections] = useState<Section[]>(defaultSections("sponsor"));
  const [editing, setEditing] = useState<ReportSchedule | null>(null);
  const [schedules, setSchedules] = useState<ReportSchedule[] | null>(null);
  const [schedulesFailed, setSchedulesFailed] = useState(false);
  const { user } = useAuth();
  const paused = user?.plan === "paused";
  useDocumentTitle("Reports");

  async function loadList() {
    setListFailed(false);
    try {
      setProjects((await api.getPortfolio()).projects);
    } catch {
      setListFailed(true);
    }
  }
  useEffect(() => { loadList(); }, []);

  const open = useMemo(() => (projects ?? []).filter((p) => !p.closed_at), [projects]);
  const asked = params.get("project");
  const allProjects = asked === ALL_PROJECTS;
  const projectId = projects && !allProjects ? (projects.some((p) => p.id === asked) ? asked : open[0]?.id ?? projects[0]?.id ?? null) : null;

  async function loadProject(id: string) {
    setFailed(false);
    setData(null);
    try {
      const [portfolio, stage, risks, decisions, tasks] = await Promise.all([
        api.getPortfolio(id),
        api.getStage(id),
        api.listRisks(id),
        api.listDecisions(id),
        api.listTasks(id),
      ]);
      const summary = portfolio.projects.find((p) => p.id === id) ?? portfolio.projects[0];
      setData({ summary, stage, risks: risks.risks, decisions: decisions.decisions, tasks: tasks.tasks });
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { if (projectId) loadProject(projectId); }, [projectId]);

  const loadSchedules = useCallback((id: string) => {
    setSchedulesFailed(false);
    api.listReportSchedules(id).then((r) => setSchedules(r.schedules)).catch(() => setSchedulesFailed(true));
  }, []);
  useEffect(() => {
    setSchedules(null);
    setEditing(null);
    if (projectId) loadSchedules(projectId);
  }, [projectId, loadSchedules]);
  const putSchedule = (next: ReportSchedule) => setSchedules((cur) => (cur ? (cur.some((x) => x.id === next.id) ? cur.map((x) => (x.id === next.id ? next : x)) : [...cur, next]) : [next]));

  const todayKey = todayKeyInZone();
  const report = useMemo(() => (data ? buildReport({ ...data, audience, todayKey }) : null), [data, audience, todayKey]);

  if (listFailed) return <LoadError what="your projects" onRetry={loadList} />;
  if (!projects) return <Loading label="Loading your projects" />;
  if (projects.length === 0) {
    return (
      <>
        <Head />
        <section className="nx-card nx-empty">
          <p className="nx-empty-title">No projects to report on yet</p>
          <p>Start a project and its report writes itself from the plan, tasks, risks and budget.</p>
          <Link to={`${NEXT_BASE}/projects/new`} className="nx-btn nx-btn-primary">Start a project</Link>
        </section>
      </>
    );
  }

  const picker = (
    <div className="nx-field">
      <label htmlFor="nx-rb-project" className="nx-field-label">Project</label>
      <select id="nx-rb-project" className="nx-input" value={allProjects ? ALL_PROJECTS : projectId ?? ""} onChange={(e) => setParams({ project: e.target.value }, { replace: true })}>
        <option value={ALL_PROJECTS}>All my projects (weekly summary)</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.closed_at ? " (closed)" : ""}</option>)}
      </select>
    </div>
  );

  if (allProjects) {
    return (
      <>
        <Head />
        <AllProjectsReport picker={picker} />
      </>
    );
  }

  function pickAudience(a: Audience) {
    setAudience(a);
    setSections(defaultSections(a));
  }
  function toggle(s: Section) {
    setSections((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : SECTIONS.map((x) => x.key).filter((k) => k === s || cur.includes(k))));
  }
  function startEdit(sch: ReportSchedule) {
    setAudience(sch.audience);
    setSections(SECTIONS.map((x) => x.key).filter((k) => sch.sections.includes(k)));
    setEditing(sch);
  }
  async function copy() {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(reportAsText(report, sections));
      toast.show({ title: "Copied", detail: "Paste it into an email or chat." });
    } catch {
      toast.show({ title: "That did not copy", detail: "Your browser blocked it. Try Download as PDF instead." });
    }
  }

  return (
    <>
      <Head />
      <div className="nx-rb">
        <section className="nx-card nx-card-pad nx-rb-form nx-no-print" aria-label="Build a report">
          {picker}

          <fieldset className="nx-rb-q">
            <legend className="nx-rb-legend">1. Who is it for?</legend>
            <div className="nx-rb-choices" role="radiogroup" aria-label="Who is it for?">
              {AUDIENCES.map((a) => (
                <button key={a.key} type="button" role="radio" aria-checked={audience === a.key} className="nx-chip" onClick={() => pickAudience(a.key)}>{a.label}</button>
              ))}
            </div>
            <p className="nx-muted nx-rb-help">We pick the right level of detail for them. Executives get short, plain results.</p>
          </fieldset>

          <fieldset className="nx-rb-q">
            <legend className="nx-rb-legend">2. What to include</legend>
            <div className="nx-rb-checks">
              {SECTIONS.map((s) => (
                <label key={s.key} className="nx-check-row">
                  <input type="checkbox" checked={sections.includes(s.key)} onChange={() => toggle(s.key)} />
                  {s.label}
                </label>
              ))}
            </div>
          </fieldset>

          {paused ? (
            <p className="nx-muted nx-rb-help">Your account is paused, so reports cannot be emailed until you subscribe. You can still download or copy them.</p>
          ) : projectId && (
            <SendForm
              key={editing?.id ?? `new-${projectId}`}
              projectId={projectId}
              audience={audience}
              sections={sections}
              editing={editing}
              onSaved={(sch) => { putSchedule(sch); setEditing(null); }}
              onCancelEdit={() => setEditing(null)}
            />
          )}

          <div className="nx-rb-q">
            <p className="nx-rb-legend">Or share it yourself</p>
            <div className="nx-rb-actions">
              <button type="button" className="nx-btn nx-btn-outline" onClick={() => window.print()} disabled={!report}>Download as PDF</button>
              <button type="button" className="nx-btn nx-btn-outline" onClick={copy} disabled={!report}>Copy as text</button>
            </div>
            <p className="nx-muted nx-rb-help">Download as PDF opens your browser's print window. Choose "Save as PDF" there.</p>
          </div>
        </section>

        <div className="nx-rb-preview">
          <p className="nx-eyebrow nx-no-print">Preview, updates as you choose</p>
          {failed ? (
            <LoadError what="this project's report" onRetry={() => projectId && loadProject(projectId)} />
          ) : !report ? (
            <Loading label="Writing the report" />
          ) : (
            <Preview report={report} sections={sections} />
          )}
          {projectId && (
            <ScheduleList
              schedules={schedules}
              failed={schedulesFailed}
              onRetry={() => loadSchedules(projectId)}
              editingId={editing?.id ?? null}
              readOnly={paused}
              onEdit={startEdit}
              onChanged={putSchedule}
              onRemoved={(id) => { setSchedules((cur) => cur?.filter((x) => x.id !== id) ?? cur); if (editing?.id === id) setEditing(null); }}
              onRestored={() => loadSchedules(projectId)}
            />
          )}
        </div>
      </div>
    </>
  );
}

/* ---------- Email it: once now, every week, or monthly ---------- */

function SendForm({ projectId, audience, sections, editing, onSaved, onCancelEdit }: {
  projectId: string; audience: Audience; sections: Section[]; editing: ReportSchedule | null;
  onSaved: (s: ReportSchedule) => void; onCancelEdit: () => void;
}) {
  const toast = useToast();
  const ids = { to: useId(), note: useId(), day: useId(), date: useId(), err: useId(), help: useId() };
  const [often, setOften] = useState<Often>(editing ? editing.frequency : "once");
  const [weekday, setWeekday] = useState(editing?.weekday ?? 5);
  const [monthDay, setMonthDay] = useState(editing?.monthDay ?? 1);
  const [to, setTo] = useState(editing ? editing.recipients.join(", ") : "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sections.length === 0) { setError("Choose at least one thing to include."); return; }
    const r = readRecipients(to);
    if ("error" in r) { setError(r.error); return; }
    setError(null);
    setBusy(true);
    const input = {
      audience, sections, recipients: r.ok, note: note.trim() || null,
      ...(often === "weekly" ? { frequency: "weekly" as const, weekday } : often === "monthly" ? { frequency: "monthly" as const, monthDay } : {}),
    };
    try {
      if (editing) {
        const { schedule } = await api.updateReportSchedule(editing.id, input);
        onSaved(schedule);
        toast.show({ title: "Report updated", detail: `${whenWords(schedule)}, to ${schedule.recipients.length} ${schedule.recipients.length === 1 ? "person" : "people"}.` });
      } else if (often === "once") {
        const { sent, total } = await api.sendReportNow(projectId, input);
        toast.show({ title: sent === total ? "Report sent" : `Sent to ${sent} of ${total}`, detail: sent === total ? `It is on its way to ${total === 1 ? r.ok[0] : `${total} people`}.` : "Some addresses did not accept it. Check them and try again." });
        setTo("");
        setNote("");
      } else {
        const { schedule } = await api.createReportSchedule(projectId, input);
        onSaved(schedule);
        toast.show({ title: "Report scheduled", detail: `${whenWords(schedule)} your time. The first one goes out on the next ${often === "weekly" ? WEEKDAYS[weekday] : `${ordinal(monthDay)} of the month`}.` });
        setTo("");
        setNote("");
      }
    } catch (err) {
      setError(kindMessage(err, often === "once" && !editing ? "The report did not send. Try again in a moment." : "The report was not saved. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="nx-rb-send" onSubmit={submit} noValidate aria-labelledby="nx-rb-send-title">
      <fieldset className="nx-rb-q">
        <legend className="nx-rb-legend" id="nx-rb-send-title">{editing ? "Change this scheduled report" : "3. How often?"}</legend>
        <div className="nx-rb-choices" role="radiogroup" aria-label="How often?">
          {OFTEN.filter((o) => !editing || o.key !== "once").map((o) => (
            <button key={o.key} type="button" role="radio" aria-checked={often === o.key} className="nx-chip" onClick={() => setOften(o.key)}>{o.label}</button>
          ))}
        </div>
        {often === "weekly" && (
          <label className="nx-field nx-rb-when" htmlFor={ids.day}>
            <span className="nx-field-label">On</span>
            <select id={ids.day} className="nx-input" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </label>
        )}
        {often === "monthly" && (
          <label className="nx-field nx-rb-when" htmlFor={ids.date}>
            <span className="nx-field-label">On the</span>
            <select id={ids.date} className="nx-input" value={monthDay} onChange={(e) => setMonthDay(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{ordinal(d)}</option>)}
            </select>
          </label>
        )}
        <p className="nx-muted nx-rb-help">{often === "once" ? "It goes out as soon as you press Send now." : "It goes out at 8am your time, written fresh from the project each time."}</p>
      </fieldset>

      <div className="nx-rb-q">
        <label className="nx-field" htmlFor={ids.to}>
          <span className="nx-field-label">{editing ? "Send to" : "4. Send to"}</span>
          <textarea id={ids.to} className="nx-input" rows={2} value={to} onChange={(e) => setTo(e.target.value)} placeholder="sponsor@example.com, board@example.org"
            aria-describedby={error ? `${ids.help} ${ids.err}` : ids.help} aria-invalid={error ? true : undefined} />
        </label>
        <p className="nx-muted nx-rb-help" id={ids.help}>Up to 10 email addresses, separated by commas. Anyone can get it, even without Tasketra. Each email has its own unsubscribe link, and replies come to you.</p>
        {editing && editing.unsubscribed.length > 0 && (
          <p className="nx-hint">{editing.unsubscribed.join(", ")} unsubscribed and will not get it, even if added again.</p>
        )}
        <label className="nx-field nx-rb-note" htmlFor={ids.note}>
          <span className="nx-field-label">A note at the top (optional)</span>
          <textarea id={ids.note} className="nx-input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>

      {error && <p className="nx-error" id={ids.err} role="alert">{error}</p>}
      <div className="nx-rb-actions">
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>{busy ? (often === "once" && !editing ? "Sending" : "Saving") : sendLabel(often, Boolean(editing))}</button>
        {editing && <button type="button" className="nx-btn nx-btn-outline" onClick={onCancelEdit}>Cancel</button>}
      </div>
    </form>
  );
}

/* ---------- The project's scheduled reports ---------- */

function ScheduleList({ schedules, failed, onRetry, editingId, readOnly, onEdit, onChanged, onRemoved, onRestored }: {
  schedules: ReportSchedule[] | null; failed: boolean; onRetry: () => void; editingId: string | null; readOnly: boolean;
  onEdit: (s: ReportSchedule) => void; onChanged: (s: ReportSchedule) => void; onRemoved: (id: string) => void; onRestored: () => void;
}) {
  const toast = useToast();
  const [confirming, setConfirming] = useState<string | null>(null);

  async function setPaused(s: ReportSchedule, paused: boolean) {
    try {
      const { schedule } = await api.updateReportSchedule(s.id, { paused });
      onChanged(schedule);
      toast.show({ title: paused ? "Report paused" : "Report turned back on", detail: paused ? "Nothing is sent until you turn it back on." : `${whenWords(schedule)} your time.` });
    } catch (err) {
      toast.show({ title: "That did not save", detail: kindMessage(err, "Try again in a moment.") });
    }
  }

  async function remove(s: ReportSchedule) {
    setConfirming(null);
    try {
      await api.deleteReportSchedule(s.id);
      onRemoved(s.id);
      toast.show({
        title: "Scheduled report deleted",
        detail: "Nobody gets it any more.",
        undo: async () => { try { await api.updateReportSchedule(s.id, { restore: true }); } finally { onRestored(); } },
      });
    } catch (err) {
      toast.show({ title: "It was not deleted", detail: kindMessage(err, "Try again in a moment.") });
    }
  }

  return (
    <section className="nx-card nx-card-pad nx-rb-sched nx-no-print" aria-labelledby="nx-rb-sched-title">
      <h2 className="nx-settings-title" id="nx-rb-sched-title">Scheduled reports for this project</h2>
      {failed ? (
        <p className="nx-muted">The scheduled reports did not load. <button type="button" className="nx-link-btn" onClick={onRetry}>Try again</button></p>
      ) : !schedules ? (
        <p className="nx-muted" role="status">Loading scheduled reports</p>
      ) : schedules.length === 0 ? (
        <p className="nx-muted">None yet. Choose Every week or Monthly on the left to send this report on its own.</p>
      ) : (
        <ul className="nx-rb-sched-list">
          {schedules.map((s) => (
            <li key={s.id} className={`nx-rb-sched-item${editingId === s.id ? " nx-rb-sched-editing" : ""}`}>
              <div className="nx-rb-sched-main">
                <p className="nx-row-title">
                  {whenWords(s)} · {AUDIENCES.find((a) => a.key === s.audience)?.label ?? "Report"}
                  {s.paused && <span className="nx-pill nx-pill-neutral nx-rb-sched-pill">Paused</span>}
                </p>
                <p className="nx-row-sub">To {s.recipients.length ? s.recipients.join(", ") : "nobody (everyone unsubscribed)"}</p>
                <p className="nx-row-sub">{statusWords(s)} Set up by {s.createdByName}.</p>
              </div>
              {s.canManage && !readOnly && (
                confirming === s.id ? (
                  <div className="nx-confirm" role="group" aria-label="Delete this scheduled report?">
                    <span>Stop sending and delete it?</span>
                    <button type="button" className="nx-btn nx-btn-danger nx-btn-sm" onClick={() => remove(s)}>Delete</button>
                    <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => setConfirming(null)}>Keep it</button>
                  </div>
                ) : (
                  <div className="nx-rb-sched-actions">
                    <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => onEdit(s)} aria-label={`Edit the report sent ${whenWords(s).toLowerCase()}`}>Edit</button>
                    <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => setPaused(s, !s.paused)}>{s.paused ? "Turn back on" : "Pause"}</button>
                    <button type="button" className="nx-link-btn" onClick={() => setConfirming(s.id)}>Delete</button>
                  </div>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Head() {
  return (
    <div className="nx-page-head">
      <div>
        <p className="nx-crumb">Reports</p>
        <h1 className="nx-h1">Build a report</h1>
        <p className="nx-lede">Answer a few questions. We write the rest from your project data, and can email it for you.</p>
      </div>
    </div>
  );
}

export function Preview({ report: r, sections }: { report: BoardReport; sections: Section[] }) {
  const has = (s: Section) => sections.includes(s);
  const tiles: { label: string; value: string; sub: string; kind?: string }[] = [];
  if (has("health") && r.health) tiles.push({ label: "Overall", value: r.health.label, sub: "From the project's health check", kind: r.health.kind });
  if (has("progress")) tiles.push({ label: "Tasks done", value: `${r.tasks.done} of ${r.tasks.total}`, sub: r.tasks.total ? `${Math.round((r.tasks.done / r.tasks.total) * 100)}% complete` : "No tasks yet" });
  if (has("budget")) tiles.push(r.budget ? { label: "Budget", value: r.budget.total, sub: r.budget.spentPercent === null ? `${r.budget.spent} spent` : `${r.budget.spentPercent}% spent` } : { label: "Budget", value: "Not set", sub: "Add a budget to show it here" });
  if (has("risks")) tiles.push({ label: "Top risks", value: `${r.risks.high} high`, sub: r.risks.total === 0 ? "No open risks" : r.risks.unowned === 0 ? (r.risks.total === 1 ? "It has an owner" : "All have owners") : `${r.risks.unowned} without an owner` });

  return (
    <article className="nx-card nx-rb-doc" aria-label={`Report: ${r.projectName}`}>
      <header className="nx-rb-doc-head">
        <p className="nx-rb-week">{r.weekOf}</p>
        <h2 className="nx-rb-title">{r.projectName}</h2>
        <p className="nx-muted">{r.prepared}</p>
      </header>

      {tiles.length > 0 && (
        <dl className="nx-rb-tiles">
          {tiles.map((t) => (
            <div key={t.label} className="nx-rb-tile">
              <dt>{t.label}</dt>
              <dd className={t.kind ? `nx-rb-tile-${t.kind}` : undefined}>{t.value}</dd>
              <dd className="nx-rb-tile-sub">{t.sub}</dd>
            </div>
          ))}
        </dl>
      )}

      {has("progress") && (
        <section className="nx-rb-sec" aria-labelledby="nx-rb-where">
          <h3 id="nx-rb-where">Where we are</h3>
          <p>{r.where}</p>
          <h3>Progress by stage</h3>
          <ul className="nx-rb-bars">
            {r.stages.map((s) => (
              <li key={s.stage}>
                <span className="nx-rb-bar-label">{s.label}{s.current && <span className="nx-sr-only"> (current stage)</span>}</span>
                <span className="nx-rb-bar" role="progressbar" aria-label={`${s.label} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.percent}>
                  <span style={{ width: `${s.percent}%` }} className={s.current ? "nx-rb-bar-current" : undefined} />
                </span>
                <span className="nx-rb-bar-pct">{s.percent}%</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {has("decisions") && (
        <section className="nx-rb-sec" aria-labelledby="nx-rb-needs">
          <h3 id="nx-rb-needs">What we need from you</h3>
          {r.needs.length ? <ol>{r.needs.map((n) => <li key={n}>{n}</li>)}</ol> : <p className="nx-muted">No decisions are waiting right now.</p>}
        </section>
      )}

      {has("risks") && (
        <section className="nx-rb-sec" aria-labelledby="nx-rb-risks">
          <h3 id="nx-rb-risks">Top risks</h3>
          {r.risks.lines.length ? (
            <ol>{r.risks.lines.map((l) => <li key={l.id}>{l.text} <span className="nx-muted">({l.level} impact)</span></li>)}</ol>
          ) : <p className="nx-muted">No open risks.</p>}
        </section>
      )}

      {has("workload") && (
        <section className="nx-rb-sec" aria-labelledby="nx-rb-work">
          <h3 id="nx-rb-work">Open work by person</h3>
          {r.workload.length ? (
            <ul className="nx-rb-work">{r.workload.map((w) => <li key={w.owner}><b>{w.owner}</b>: {w.open} open{w.late > 0 && `, ${w.late} late`}</li>)}</ul>
          ) : <p className="nx-muted">No open tasks.</p>}
        </section>
      )}

      <footer className="nx-rb-foot">Made with Tasketra. Figures update automatically from the project.</footer>
    </article>
  );
}
