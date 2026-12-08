import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, type PeoplePayload, type PortfolioData, type Program, type ProgramsData, type WorkloadData } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay, todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { kindMessage } from "../people";
import { moneyShort, needsLead, programPeople, programReportText, programRows, programStats, type LeadItem, type ProgramRow, type ProgramStats } from "../programs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";

/**
 * Programs (mockup R28): several projects in one view. Everyone in a team
 * sees the same programs; only Admins create them and choose their
 * projects. Each person only ever sees the projects they can already open.
 */
export default function Programs() {
  const { programId } = useParams();
  const [data, setData] = useState<ProgramsData | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioData | null>(null);
  const [workload, setWorkload] = useState<WorkloadData | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    Promise.all([api.listPrograms(), api.getPortfolio()])
      .then(([d, p]) => { setData(d); setPortfolio(p); })
      .catch(() => setFailed(true));
    // Workload only adds the people numbers; the page works without it.
    api.getWorkload().then(setWorkload).catch(() => setWorkload(null));
  }, []);
  useEffect(load, [load]);

  const program = programId ? data?.programs.find((g) => g.id === programId) ?? null : null;
  const replace = (next: Program) => setData((d) => d && { ...d, programs: d.programs.some((g) => g.id === next.id) ? d.programs.map((g) => (g.id === next.id ? next : g)) : [...d.programs, next] });
  const drop = (id: string) => setData((d) => d && { ...d, programs: d.programs.filter((g) => g.id !== id) });

  if (failed) return <><Head title="Programs" /><LoadError what="your programs" onRetry={load} /></>;
  if (!data || !portfolio) return <><Head title="Programs" /><Loading label="Loading your programs" /></>;
  if (programId) {
    if (!program) return <><Head title="Programs" /><NotFound /></>;
    return <ProgramView program={program} portfolio={portfolio} workload={workload} onSaved={replace} onGone={drop} onRestored={load} />;
  }
  return <ProgramList data={data} portfolio={portfolio} onCreated={replace} />;
}

function Head({ title, crumb }: { title: string; crumb?: boolean }) {
  useDocumentTitle(title);
  return (
    <div className="nx-page-head">
      <div>
        <p className="nx-crumb">{crumb ? <Link to={`${NEXT_BASE}/programs`}>Programs</Link> : "Programs"}</p>
        <h1 className="nx-h1">{title}</h1>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <section className="nx-card nx-empty">
      <p className="nx-empty-title">That program is not here</p>
      <p>It may have been deleted, or it belongs to a team you are not in.</p>
      <Link to={`${NEXT_BASE}/programs`} className="nx-btn nx-btn-outline">See all programs</Link>
    </section>
  );
}

/* ---------- The list of programs ---------- */

function ProgramList({ data, portfolio, onCreated }: { data: ProgramsData; portfolio: PortfolioData; onCreated: (p: Program) => void }) {
  useDocumentTitle("Programs");
  const { user } = useAuth();
  const paused = user?.plan === "paused";
  const adminOf = data.teams.filter((w) => w.canManage);
  const [adding, setAdding] = useState(false);
  const health = new Map(portfolio.projects.map((p) => [p.id, p.health]));

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">Programs</p>
          <h1 className="nx-h1">Programs</h1>
          <p className="nx-lede">Group related projects to see them in one view.</p>
        </div>
        {adminOf.length > 0 && !paused && !adding && data.programs.length > 0 && (
          <button type="button" className="nx-btn nx-btn-primary" onClick={() => setAdding(true)}>New program</button>
        )}
      </div>

      {(adding || (data.programs.length === 0 && adminOf.length > 0 && !paused)) && (
        <NewProgram teams={adminOf} onCreated={onCreated} onCancel={data.programs.length > 0 ? () => setAdding(false) : undefined} />
      )}

      {data.programs.length === 0 && (adminOf.length === 0 || paused) && (
        <section className="nx-card nx-empty">
          <p className="nx-empty-title">No programs yet</p>
          <p>{paused ? "Your account is paused, so new programs cannot be added until you subscribe." : "Programs are set up by your team's Admins. Once one includes a project you work on, it shows here."}</p>
        </section>
      )}

      {data.programs.length > 0 && (
        <ul className="nx-prog-list" aria-label="Programs">
          {data.programs.map((g) => {
            const behind = g.projects.filter((p) => health.get(p.id) === "off_track" || health.get(p.id) === "at_risk").length;
            return (
              <li key={g.id} className="nx-card nx-card-pad nx-prog-item">
                <Link to={`${NEXT_BASE}/programs/${g.id}`} className="nx-row-title">{g.name}</Link>
                {g.description && <p className="nx-muted nx-prog-desc">{g.description}</p>}
                <p className="nx-row-sub">
                  {g.projects.length === 0 ? "No projects you can open yet" : `${g.projects.length} ${g.projects.length === 1 ? "project" : "projects"}`}
                  {behind > 0 && ` · ${behind} need attention`}
                  {g.leadName && ` · Led by ${g.leadName}`}
                  {data.teams.length > 1 && ` · ${g.workspaceName}`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function NewProgram({ teams, onCreated, onCancel }: { teams: ProgramsData["teams"]; onCreated: (p: Program) => void; onCancel?: () => void }) {
  const navigate = useNavigate();
  const ids = { name: useId(), desc: useId(), ws: useId(), err: useId() };
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [workspaceId, setWorkspaceId] = useState(teams[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Give the program a name first."); return; }
    setSaving(true);
    setError(null);
    try {
      const { program } = await api.createProgram(workspaceId, name.trim(), description.trim() || null);
      onCreated(program);
      navigate(`${NEXT_BASE}/programs/${program.id}?edit=projects`);
    } catch (err) {
      setError(kindMessage(err, "The program was not created. Try again in a moment."));
      setSaving(false);
    }
  }

  return (
    <form className="nx-card nx-card-pad nx-prog-form" onSubmit={submit} aria-labelledby="nx-prog-new" noValidate>
      <h2 className="nx-settings-title" id="nx-prog-new">Start a program</h2>
      <p className="nx-muted">Everyone in your team will see it. You choose its projects next.</p>
      <label className="nx-field" htmlFor={ids.name}>
        <span className="nx-field-label">Program name</span>
        <input id={ids.name} className="nx-input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? ids.err : undefined} placeholder="For example, Digital Services Program" />
      </label>
      <label className="nx-field" htmlFor={ids.desc}>
        <span className="nx-field-label">What it is for (optional)</span>
        <textarea id={ids.desc} className="nx-input" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      {teams.length > 1 && (
        <label className="nx-field" htmlFor={ids.ws}>
          <span className="nx-field-label">Team</span>
          <select id={ids.ws} className="nx-input" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
            {teams.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
      )}
      {error && <p className="nx-error" id={ids.err} role="alert">{error}</p>}
      <div className="nx-detail-actions">
        <button type="submit" className="nx-btn nx-btn-primary" disabled={saving}>{saving ? "Creating" : "Create program"}</button>
        {onCancel && <button type="button" className="nx-btn nx-btn-outline" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

/* ---------- One program ---------- */

function ProgramView({ program, portfolio, workload, onSaved, onGone, onRestored }: {
  program: Program; portfolio: PortfolioData; workload: WorkloadData | null;
  onSaved: (p: Program) => void; onGone: (id: string) => void; onRestored: () => void;
}) {
  useDocumentTitle(program.name);
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const paused = user?.plan === "paused";
  const canEdit = program.canManage && !paused;
  const todayKey = todayKeyInZone();
  // Phones start on Cards: a six-column table does not fit a narrow screen.
  const [view, setView] = useState<"table" | "cards">(() => (typeof window !== "undefined" && window.matchMedia?.("(max-width: 720px)").matches ? "cards" : "table"));
  const [search] = useSearchParams();
  const [editing, setEditing] = useState(() => search.get("edit") === "projects");
  const [copied, setCopied] = useState(false);

  const rows = useMemo(() => programRows(program, portfolio), [program, portfolio]);
  const people = useMemo(() => programPeople(workload, rows.map((r) => r.id), todayKey), [workload, rows, todayKey]);
  const stats = useMemo(() => programStats(rows, portfolio.openRisks, people), [rows, portfolio.openRisks, people]);
  const items = useMemo(() => needsLead(rows, portfolio, people, todayKey), [rows, portfolio, people, todayKey]);

  async function copyReport() {
    const text = programReportText(program, rows, stats, items, todayKey);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.show({ title: "Program report copied", detail: "Paste it into an email or a document." });
    } catch {
      toast.show({ title: "Copying did not work here", detail: "Select the report text on the page and copy it instead." });
    }
  }

  async function remove() {
    try {
      await api.deleteProgram(program.id);
      onGone(program.id);
      navigate(`${NEXT_BASE}/programs`);
      toast.show({
        title: `Deleted ${program.name}`,
        detail: "Its projects are not changed.",
        undo: async () => { try { await api.updateProgram(program.id, { restore: true }); } finally { onRestored(); } },
      });
    } catch (err) {
      toast.show({ title: "The program was not deleted", detail: kindMessage(err, "Try again in a moment.") });
    }
  }

  const lede = program.description || (rows.length === 0
    ? "No projects you can open are in this program yet."
    : `${rows.length} ${rows.length === 1 ? "project" : "projects"}, one view. Open any project to go deeper.`);

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/programs`}>Programs</Link></p>
          <h1 className="nx-h1">{program.name}</h1>
          <p className="nx-lede">{lede}</p>
          {program.leadName && <p className="nx-muted">Program lead: {program.leadName}</p>}
        </div>
        <div className="nx-prog-actions">
          {rows.length > 0 && (
            <div className="nx-seg" role="radiogroup" aria-label="Show projects as">
              {(["table", "cards"] as const).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={view === v} className="nx-seg-btn" onClick={() => setView(v)}>{v === "table" ? "Table" : "Cards"}</button>
              ))}
            </div>
          )}
          {rows.length > 0 && <button type="button" className="nx-btn nx-btn-outline" onClick={copyReport}>{copied ? "Copied" : "Copy program report"}</button>}
          {canEdit && !editing && <button type="button" className="nx-btn nx-btn-primary" onClick={() => setEditing(true)}>Edit program</button>}
        </div>
      </div>

      {editing && canEdit && (
        <ManageProgram program={program} portfolio={portfolio} onSaved={onSaved} onClose={() => setEditing(false)} onDelete={remove} />
      )}

      {rows.length > 0 && (
        <>
          <Stats stats={stats} peopleKnown={workload !== null} />
          {view === "table" ? <ProjectTable rows={rows} /> : <ProjectCards rows={rows} />}
          <LeadCard items={items} />
        </>
      )}

      {rows.length === 0 && !editing && (
        <section className="nx-card nx-empty">
          <p className="nx-empty-title">Nothing to show yet</p>
          <p>{canEdit ? "Choose which projects belong in this program." : "When an Admin adds projects you can open, they show here."}</p>
          {canEdit && <button type="button" className="nx-btn nx-btn-primary" onClick={() => setEditing(true)}>Choose projects</button>}
        </section>
      )}

      {!program.canManage && rows.length > 0 && (
        <p className="nx-hint nx-prog-note">Only your team's Admins can change this program. You see the projects in it that you can open.</p>
      )}
    </>
  );
}

function Stats({ stats, peopleKnown }: { stats: ProgramStats; peopleKnown: boolean }) {
  return (
    <div className="nx-stats nx-prog-stats">
      <Stat label="Projects" value={String(stats.projects)} note={`${stats.onTrack} on track`} />
      <Stat label="Total budget" value={stats.hasBudget ? moneyShort(stats.budget) : "--"} note={stats.hasBudget ? `${moneyShort(stats.spent)} spent` : "No budgets set yet"} />
      <Stat label="People involved" value={peopleKnown ? String(stats.people) : "--"} note={!peopleKnown ? "Could not load" : stats.over ? `${stats.over} over capacity` : "Nobody over capacity"} warn={stats.over > 0} />
      <Stat label="Shared risks" value={String(stats.risks)} note={stats.risksWithoutOwner ? `${stats.risksWithoutOwner} need ${stats.risksWithoutOwner === 1 ? "an owner" : "owners"}` : stats.risks ? "All have owners" : "No open risks"} warn={stats.risksWithoutOwner > 0} />
    </div>
  );
}

function Stat({ label, value, note, warn }: { label: string; value: string; note: string; warn?: boolean }) {
  return (
    <div className="nx-card nx-card-pad nx-stat">
      <p className="nx-stat-label">{label}</p>
      <p className="nx-stat-value">{value}</p>
      <p className={`nx-hint${warn ? " nx-warn" : ""}`}>{note}</p>
    </div>
  );
}

function HealthPill({ row }: { row: ProgramRow }) {
  if (row.closed) return <span className="nx-pill nx-pill-neutral">Closed</span>;
  if (!row.health) return <span className="nx-muted">Not known yet</span>;
  return <span className={`nx-pill nx-pill-${row.health.kind}`}>{row.health.label}</span>;
}

function Milestone({ row }: { row: ProgramRow }) {
  if (!row.milestone) return <span className="nx-muted">None set</span>;
  return <>{row.milestone.title}, {fmtDay(row.milestone.date, { year: false })}</>;
}

function ProjectTable({ rows }: { rows: ProgramRow[] }) {
  return (
    <div className="nx-card nx-table-wrap" role="region" aria-label="Projects in this program" tabIndex={0}>
      <table className="nx-table nx-cat-table nx-prog-table">
        <caption className="nx-sr-only">Each project's health, progress, budget and next milestone</caption>
        <thead>
          <tr>
            <th scope="col">Project</th>
            <th scope="col">Health</th>
            <th scope="col">Progress</th>
            <th scope="col" className="nx-num">Budget</th>
            <th scope="col" className="nx-num">Spent</th>
            <th scope="col">Next milestone</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row" className="nx-cat-name"><Link to={r.href}>{r.name}</Link></th>
              <td><HealthPill row={r} /></td>
              <td>
                <span className="nx-prog-progress">
                  <span className="nx-mini-progress" aria-hidden="true"><span style={{ width: `${r.percent}%` }} /></span>
                  <span>{r.percent}%</span>
                </span>
              </td>
              <td className="nx-num">{r.budget ? moneyShort(r.budget) : <span className="nx-muted">Not set</span>}</td>
              <td className="nx-num">{r.spentPercent !== null ? `${r.spentPercent}%` : r.spent ? moneyShort(r.spent) : <span className="nx-muted">--</span>}</td>
              <td><Milestone row={r} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProjectCards({ rows }: { rows: ProgramRow[] }) {
  return (
    <ul className="nx-prog-cards" aria-label="Projects in this program">
      {rows.map((r) => (
        <li key={r.id} className="nx-card nx-card-pad nx-prog-card">
          <div className="nx-prog-card-head">
            <Link to={r.href} className="nx-row-title">{r.name}</Link>
            <HealthPill row={r} />
          </div>
          {r.why && <p className="nx-hint">{r.why}</p>}
          <div className="nx-prog-progress">
            <span className="nx-mini-progress" aria-hidden="true"><span style={{ width: `${r.percent}%` }} /></span>
            <span>{r.progress}</span>
          </div>
          <dl className="nx-prog-facts">
            <div><dt>Budget</dt><dd>{r.budget ? `${moneyShort(r.spent)} of ${moneyShort(r.budget)} spent` : "Not set"}</dd></div>
            <div><dt>Next milestone</dt><dd><Milestone row={r} /></dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function LeadCard({ items }: { items: LeadItem[] }) {
  return (
    <section className="nx-card nx-card-pad nx-prog-lead" aria-labelledby="nx-prog-lead">
      <h2 className="nx-settings-title" id="nx-prog-lead">Needs the program lead</h2>
      {items.length === 0 ? (
        <p className="nx-muted">Nothing needs you right now. Every project is on track and every risk has an owner.</p>
      ) : (
        <ul className="nx-prog-lead-list">
          {items.map((i) => (
            <li key={i.key}>
              <span>{i.text}</span>
              <Link to={i.href} className="nx-link-muted">{i.link}</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- Admins: name, lead, projects, delete ---------- */

function ManageProgram({ program, portfolio, onSaved, onClose, onDelete }: {
  program: Program; portfolio: PortfolioData; onSaved: (p: Program) => void; onClose: () => void; onDelete: () => void;
}) {
  const toast = useToast();
  const ids = { name: useId(), desc: useId(), lead: useId(), err: useId() };
  const [name, setName] = useState(program.name);
  const [description, setDescription] = useState(program.description ?? "");
  const [lead, setLead] = useState(program.leadUserId ?? "");
  const [people, setPeople] = useState<PeoplePayload["members"] | null>(null);
  const inProgram = useMemo(() => new Set(program.projects.map((p) => p.id)), [program.projects]);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(inProgram));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    api.getPeople(program.workspaceId).then((p) => setPeople(p.members)).catch(() => setPeople([]));
  }, [program.workspaceId]);

  // Projects the Admin can open: the program's, then the rest of their open ones.
  const options = useMemo(() => {
    const open = portfolio.projects.filter((p) => !p.closed_at || inProgram.has(p.id));
    const known = new Set(open.map((p) => p.id));
    const extra = program.projects.filter((p) => !known.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
    return [...open.map((p) => ({ id: p.id, name: p.name })), ...extra].sort((a, b) => Number(inProgram.has(b.id)) - Number(inProgram.has(a.id)) || a.name.localeCompare(b.name));
  }, [portfolio.projects, program.projects, inProgram]);

  function toggle(id: string) {
    setChosen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Give the program a name first."); return; }
    const before = program;
    const addProjectIds = [...chosen].filter((id) => !inProgram.has(id));
    const removeProjectIds = [...inProgram].filter((id) => !chosen.has(id));
    setSaving(true);
    setError(null);
    try {
      const { program: next } = await api.updateProgram(program.id, {
        name: name.trim(), description: description.trim() || null, leadUserId: lead || null, addProjectIds, removeProjectIds,
      });
      onSaved(next);
      onClose();
      toast.show({
        title: "Program saved",
        detail: addProjectIds.length || removeProjectIds.length ? `${next.projects.length} ${next.projects.length === 1 ? "project" : "projects"} in it now.` : undefined,
        undo: async () => {
          const { program: back } = await api.updateProgram(before.id, {
            name: before.name, description: before.description, leadUserId: before.leadUserId, addProjectIds: removeProjectIds, removeProjectIds: addProjectIds,
          });
          onSaved(back);
        },
      });
    } catch (err) {
      setError(kindMessage(err, "Your changes were not saved. Try again in a moment."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="nx-card nx-card-pad nx-prog-form" onSubmit={save} aria-labelledby="nx-prog-edit" noValidate>
      <h2 className="nx-settings-title" id="nx-prog-edit">Edit program</h2>
      <div className="nx-prog-form-grid">
        <label className="nx-field" htmlFor={ids.name}>
          <span className="nx-field-label">Program name</span>
          <input id={ids.name} className="nx-input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? ids.err : undefined} />
        </label>
        <label className="nx-field" htmlFor={ids.lead}>
          <span className="nx-field-label">Program lead</span>
          <select id={ids.lead} className="nx-input" value={lead} onChange={(e) => setLead(e.target.value)} disabled={!people}>
            <option value="">Nobody yet</option>
            {(people ?? []).map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
            {program.leadUserId && people && !people.some((m) => m.userId === program.leadUserId) && <option value={program.leadUserId}>{program.leadName ?? "Current lead"}</option>}
          </select>
        </label>
        <label className="nx-field nx-prog-wide" htmlFor={ids.desc}>
          <span className="nx-field-label">What it is for (optional)</span>
          <textarea id={ids.desc} className="nx-input" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
      </div>

      <fieldset className="nx-prog-pick">
        <legend className="nx-field-label">Projects in this program</legend>
        <p className="nx-hint">A project can be in one program at a time. Choosing one that is already in another program moves it here. People only see the projects they can already open.</p>
        {options.length === 0 ? (
          <p className="nx-muted">You have no projects to add yet.</p>
        ) : (
          <ul className="nx-prog-pick-list">
            {options.map((o) => (
              <li key={o.id}>
                <label className="nx-meet-check">
                  <input type="checkbox" checked={chosen.has(o.id)} onChange={() => toggle(o.id)} />
                  <span>{o.name}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      {error && <p className="nx-error" id={ids.err} role="alert">{error}</p>}
      <div className="nx-detail-actions">
        <button type="submit" className="nx-btn nx-btn-primary" disabled={saving}>{saving ? "Saving" : "Save program"}</button>
        <button type="button" className="nx-btn nx-btn-outline" onClick={onClose}>Cancel</button>
        {!confirming ? (
          <button type="button" className="nx-link-btn nx-prog-delete" onClick={() => setConfirming(true)}>Delete program</button>
        ) : (
          <div className="nx-confirm" role="group" aria-label="Delete this program?">
            <span>Delete this program? Its projects stay as they are.</span>
            <button type="button" className="nx-btn nx-btn-danger nx-btn-sm" onClick={onDelete}>Delete</button>
            <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => setConfirming(false)}>Keep it</button>
          </div>
        )}
      </div>
    </form>
  );
}
