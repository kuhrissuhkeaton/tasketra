import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Decision, type Project } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { meetingLabel } from "../meetings";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";

/** The day a decision was settled: when the answer was confirmed, else when it came in. */
export function decidedOn(d: Decision): string | null {
  return d.outcome_confirmed_at ?? d.responded_at ?? null;
}

/** Decided decisions, oldest first, so the record reads in the order things happened. */
export function decidedInOrder(decisions: Decision[]): Decision[] {
  return decisions
    .filter((d) => d.status === "resolved")
    .sort((a, b) => (decidedOn(a) ?? a.created_at).localeCompare(decidedOn(b) ?? b.created_at));
}

/** "Decided by Dana Ruiz on Dec 3, 2026", "Decided at Steering committee, Dec 8", or just "Decided". */
export function decidedLine(d: Decision): string {
  if (d.meeting) return `Decided at ${meetingLabel(d.meeting)}`;
  const day = decidedOn(d);
  return `Decided${d.responder_name ? ` by ${d.responder_name}` : ""}${day ? ` on ${fmtDay(day.slice(0, 10))}` : ""}`;
}

/**
 * The decision record: every decision this project has settled, in order,
 * with what was chosen, by whom and when. Made to print or save as a PDF
 * for an audit or a handover. Replaces the classic Export page.
 */
export default function DecisionRecord() {
  const { id = "" } = useParams();
  const [project, setProject] = useState<Project | null>(null);
  const [decided, setDecided] = useState<Decision[] | null>(null);
  const [failed, setFailed] = useState(false);
  useDocumentTitle(project ? `Decision record · ${project.name}` : "Decision record");

  async function load() {
    setFailed(false);
    try {
      const [{ project: p }, { decisions }] = await Promise.all([api.getProject(id), api.listDecisions(id)]);
      setProject(p);
      setDecided(decidedInOrder(decisions));
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setProject(null); setDecided(null); load(); }, [id]);

  if (failed) return <LoadError what="the decision record" onRetry={load} />;
  if (!project || !decided) return <Loading label="Loading the decision record" />;

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects/${id}`}>{project.name}</Link></p>
          <h1 className="nx-h1">Decision record</h1>
          <p className="nx-lede">Every decision this project has settled, in the order it happened. Print it or save it as a PDF for an audit or a handover.</p>
        </div>
      </div>
      <ProjectTabs projectId={id} />

      <div className="nx-stack nx-drec">
        <div className="nx-drec-actions nx-no-print">
          <button type="button" className="nx-btn nx-btn-primary" onClick={() => window.print()} disabled={decided.length === 0}>Print or save as PDF</button>
          <Link to={`${NEXT_BASE}/projects/${id}/risks?show=decisions`}>Back to decisions</Link>
        </div>

        <section className="nx-card nx-card-pad" aria-labelledby="nx-drec-title">
          <p className="nx-drec-print-head">{project.name}: Decision record</p>
          <h2 className="nx-settings-title" id="nx-drec-title">
            {decided.length === 0 ? "No decisions settled yet" : `${decided.length} ${decided.length === 1 ? "decision" : "decisions"} settled`}
          </h2>
          {decided.length === 0 ? (
            <p className="nx-muted">Once someone answers a decision, or you record one in a meeting, it appears here.</p>
          ) : (
            <ol className="nx-drec-list">
              {decided.map((d) => (
                <li key={d.id}>
                  <h3 className="nx-drec-title">{d.title}</h3>
                  {d.context && <p className="nx-drec-context">{d.context}</p>}
                  {d.chosen_option && <p><strong>Chosen:</strong> {d.chosen_option}</p>}
                  <p className="nx-muted">{decidedLine(d)}{d.owner?.name ? `. Owner: ${d.owner.name}` : ""}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
