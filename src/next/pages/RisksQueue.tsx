import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type RaidQueue, type RaidQueueItem } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay, todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { LoadError, Loading } from "../states";

const KIND_LABEL: Record<RaidQueueItem["kind"], string> = {
  risk: "Risk", issue: "Issue", assumption: "Assumption", dependency: "Dependency", decision: "Decision",
};

const FOLLOW_UP: Record<RaidQueueItem["kind"], string> = {
  risk: "Review the risk", issue: "Review the issue", assumption: "Check the assumption",
  dependency: "Follow up on the dependency", decision: "Follow up for a decision",
};

export default function RisksQueue() {
  useDocumentTitle("Risks and decisions");
  const [queue, setQueue] = useState<RaidQueue | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [project, setProject] = useState("");
  const [owner, setOwner] = useState("");
  const [kind, setKind] = useState("");
  const [attentionOnly, setAttentionOnly] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    api.getRaidQueue().then((data) => {
      if (active) setQueue(data);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [retry]);

  const today = todayKeyInZone();
  const projects = new Map(queue?.projects.map((row) => [row.id, row.name]));
  const owners = [...new Set(queue?.items.flatMap((item) => item.owner?.trim() || []))].sort((a, b) => a.localeCompare(b));
  const visible = (queue?.items ?? []).map((item) => {
    const due = item.due_date?.slice(0, 10);
    const overdue = Boolean(due && due < today);
    const attention = item.priority || !item.owner?.trim() || Boolean(due && due <= today);
    return { item, due, overdue, attention };
  }).filter(({ item, attention }) =>
    (!project || item.project_id === project) && (!kind || item.kind === kind) &&
    (!owner || owner === (item.owner?.trim() ? `name:${item.owner.trim()}` : "unassigned")) &&
    (!attentionOnly || attention),
  ).sort((a, b) => Number(b.attention) - Number(a.attention) ||
    (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.item.title.localeCompare(b.item.title));

  return (
    <>
      <div className="nx-page-head">
        <div>
          <h1 className="nx-h1">Risks and decisions</h1>
          <p className="nx-lede">Review open items across your projects.</p>
        </div>
      </div>
      {failed ? <LoadError what="your risks and decisions" onRetry={() => setRetry((n) => n + 1)} />
        : !queue ? <Loading label="Loading risks and decisions" />
        : queue.projects.length === 0 ? (
          <section className="nx-card nx-empty">
            <p className="nx-empty-title">No open projects yet</p>
            <Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/projects`}>View projects</Link>
          </section>
        ) : (
          <>
            <div className="nx-toolbar nx-agenda-filters">
              <label className="nx-field">
                <span className="nx-field-label">Project</span>
                <select className="nx-input" value={project} onChange={(e) => setProject(e.target.value)}>
                  <option value="">All projects</option>
                  {queue.projects.map((row) => <option value={row.id} key={row.id}>{row.name}</option>)}
                </select>
              </label>
              <label className="nx-field">
                <span className="nx-field-label">Owner</span>
                <select className="nx-input" value={owner} onChange={(e) => setOwner(e.target.value)}>
                  <option value="">All owners</option>
                  <option value="unassigned">Unassigned</option>
                  {owners.map((name) => <option value={`name:${name}`} key={name}>{name}</option>)}
                </select>
              </label>
              <label className="nx-field">
                <span className="nx-field-label">Item type</span>
                <select className="nx-input" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="">All types</option>
                  {Object.entries(KIND_LABEL).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                </select>
              </label>
              <label className="nx-check-row">
                <input type="checkbox" checked={attentionOnly} onChange={(e) => setAttentionOnly(e.target.checked)} />
                Needs attention
              </label>
              {project && <Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/projects/${project}/risks`}>Open project register</Link>}
            </div>
            <section className="nx-card" aria-labelledby="nx-raid-queue">
              <h2 className="nx-card-title" id="nx-raid-queue">Open items <span className="nx-count">{visible.length}</span></h2>
              {visible.length === 0 ? <p className="nx-card-pad nx-muted">No open items match these filters.</p> : (
                <ul className="nx-list">
                  {visible.map(({ item, due, overdue }) => (
                    <li className="nx-row nx-agenda-row" key={`${item.kind}:${item.id}`}>
                      <div className="nx-row-main">
                        <Link className="nx-row-title" to={`${NEXT_BASE}/projects/${item.project_id}/risks?show=${item.kind === "dependency" ? "dependencies" : `${item.kind}s`}&${item.kind}=${item.id}`}>{item.title}</Link>
                        <p className="nx-row-sub">{KIND_LABEL[item.kind]} · {projects.get(item.project_id)} · {item.owner?.trim() || "Unassigned"}</p>
                        <p className="nx-row-sub">Next step: {!item.owner?.trim() ? "Assign an owner" : item.next_step?.trim() || FOLLOW_UP[item.kind]}</p>
                      </div>
                      {due && <time dateTime={due} className={overdue ? "nx-warn" : undefined}>
                        {fmtDay(due)}{overdue && " · Overdue"}
                      </time>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
    </>
  );
}
