import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type Decision, type PortfolioProjectSummary, type Risk, type StageData, type Task } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { todayKeyInZone } from "../../lib/format";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { NEXT_BASE } from "../nav";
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
  const projectId = projects ? (projects.some((p) => p.id === asked) ? asked : open[0]?.id ?? projects[0]?.id ?? null) : null;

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

  function pickAudience(a: Audience) {
    setAudience(a);
    setSections(defaultSections(a));
  }
  function toggle(s: Section) {
    setSections((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : SECTIONS.map((x) => x.key).filter((k) => k === s || cur.includes(k))));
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
          <div className="nx-field">
            <label htmlFor="nx-rb-project" className="nx-field-label">Project</label>
            <select id="nx-rb-project" className="nx-input" value={projectId ?? ""} onChange={(e) => setParams({ project: e.target.value }, { replace: true })}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.closed_at ? " (closed)" : ""}</option>)}
            </select>
          </div>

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

          <div className="nx-rb-q">
            <p className="nx-rb-legend">3. Share it</p>
            <div className="nx-rb-actions">
              <button type="button" className="nx-btn nx-btn-primary" onClick={() => window.print()} disabled={!report}>Download as PDF</button>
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
        </div>
      </div>
    </>
  );
}

function Head() {
  return (
    <div className="nx-page-head">
      <div>
        <p className="nx-crumb">Reports</p>
        <h1 className="nx-h1">Build a report</h1>
        <p className="nx-lede">Answer three questions. We write the rest from your project data.</p>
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
