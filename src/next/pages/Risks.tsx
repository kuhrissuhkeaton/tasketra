import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { api, type Assumption, type Decision, type Dependency, type Issue, type Project, type ProjectPeoplePayload, type Risk } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay, todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { decisionWords, meetingLabel } from "../meetings";
import { AskDecision, DecisionManage, WaitingDecision } from "./DecisionActions";
import { LinkedIssueForm } from "./LinkedIssueForm";
import {
  ASSUMPTION_STATUS_LABEL, ISSUE_STATUS_LABEL, LEVELS, LEVEL_LABEL, RISK_STATUS_LABEL, SEVERITY_LABEL,
  DEP_DIRECTION_LABEL, DEP_STATUS_LABEL, activeAssumptions, activeDependencies, activeIssues, activeRisks, dependencyLate,
  openDecisions, resolvedDependencies, riskMap, riskSentence, waitingOn, type Level,
} from "../risks";

type Data = { project: Project; risks: Risk[]; issues: Issue[]; assumptions: Assumption[]; decisions: Decision[]; dependencies: Dependency[]; people: string[] };
type Show = "risks" | "issues" | "assumptions" | "decisions" | "dependencies";
const SHOWS: Show[] = ["risks", "issues", "assumptions", "decisions", "dependencies"];
const SHOW_LABEL: Record<Show, string> = { risks: "Risks", issues: "Issues", assumptions: "Assumptions", decisions: "Decisions", dependencies: "Dependencies" };
type Kind = "risks" | "issues" | "assumptions" | "dependencies";
type RiskFilters = { search: string; owner: string; likelihood: string; impact: string; review: string };
const EMPTY_RISK_FILTERS: RiskFilters = { search: "", owner: "", likelihood: "", impact: "", review: "" };
type Words = { title: string; detail?: string };

/** Risks and decisions (mockup R3): everything that could go wrong or needs an answer, with one owner each. */
export default function Risks() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const show: Show = SHOWS.includes(params.get("show") as Show) ? (params.get("show") as Show) : "risks";
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [riskFilters, setRiskFilters] = useState(EMPTY_RISK_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);
  const linkedDecision = show === "decisions" ? params.get("decision") : null;
  const linkedRisk = show === "risks" ? params.get("risk") : null;
  const linkedIssue = show === "issues" ? params.get("issue") : null;
  const linkedAssumption = show === "assumptions" ? params.get("assumption") : null;
  const linkedDependency = show === "dependencies" ? params.get("dependency") : null;
  const linkedItem = linkedDecision || linkedRisk || linkedIssue || linkedAssumption || linkedDependency;
  useEffect(() => { setOpenId(linkedItem); }, [linkedItem, id]);
  useEffect(() => { if (linkedRisk) setRiskFilters(EMPTY_RISK_FILTERS); }, [linkedRisk]);
  useEffect(() => { setRiskFilters(EMPTY_RISK_FILTERS); }, [id]);
  const causeRef = useRef<HTMLInputElement>(null);
  const readOnly = user?.plan === "paused";
  useDocumentTitle(data ? `Risks and decisions · ${data.project.name}` : "Risks and decisions");

  async function load() {
    setFailed(false);
    try {
      const [{ project }, { risks }, { issues }, { assumptions }, { decisions }, { dependencies }, people] = await Promise.all([
        api.getProject(id),
        api.listRisks(id),
        api.listIssues(id),
        api.listAssumptions(id).catch(() => ({ assumptions: [] as Assumption[] })),
        api.listDecisions(id).catch(() => ({ decisions: [] as Decision[] })),
        api.listDependencies(id).catch(() => ({ dependencies: [] as Dependency[] })),
        api.getProjectPeople(id).catch(() => null as ProjectPeoplePayload | null),
      ]);
      setData({ project, risks, issues, assumptions, decisions, dependencies, people: [...new Set((people?.people ?? []).map((p) => p.name).filter(Boolean))] });
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setData(null); load(); }, [id]);

  /** After asking or confirming: fetch just the decisions again. */
  async function reloadDecisions() {
    try {
      const { decisions } = await api.listDecisions(id);
      setData((d) => d && { ...d, decisions });
    } catch {
      await load();
    }
  }

  /** Save a change at once, offer Undo, and put it back if it fails. */
  async function save<K extends Kind, T extends Data[K][number]>(
    kind: K, item: T, patch: Partial<T>, words: Words,
  ) {
    const before: Partial<T> = {};
    for (const k of Object.keys(patch) as (keyof T)[]) before[k] = item[k];
    const apply = (p: Partial<T>) => setData((d) => d && { ...d, [kind]: (d[kind] as T[]).map((x) => (x.id === item.id ? { ...x, ...p } : x)) });
    const send = (p: Partial<T>) =>
      kind === "risks" ? api.updateRisk(item.id, p as Partial<Risk>)
        : kind === "issues" ? api.updateIssue(item.id, p as Partial<Issue>)
          : kind === "assumptions" ? api.updateAssumption(item.id, p as Partial<Assumption>)
            : api.updateDependency(item.id, p as Partial<Dependency>);
    apply(patch);
    try {
      await send(patch);
      toast.show({ ...words, undo: async () => { apply(before); try { await send(before); } catch { await load(); } } });
    } catch {
      apply(before);
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  /** Remove a dependency, with Undo that brings it back. */
  async function remove(d: Dependency) {
    const drop = () => setData((x) => x && { ...x, dependencies: x.dependencies.filter((y) => y.id !== d.id) });
    const back = () => setData((x) => x && { ...x, dependencies: x.dependencies.some((y) => y.id === d.id) ? x.dependencies : [...x.dependencies, d] });
    drop();
    setOpenId(null);
    try {
      await api.deleteDependency(d.id);
      toast.show({ title: `Removed "${d.title}"`, undo: async () => { back(); try { await api.restoreDependency(d.id); } catch { await load(); } } });
    } catch {
      back();
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  if (params.get("show") === "changes") {
    const target = new URLSearchParams(params);
    target.delete("show");
    return <Navigate replace to={{ pathname: `${NEXT_BASE}/projects/${id}/risks/changes`, search: target.toString() }} />;
  }
  if (failed) return <LoadError what="the risks and decisions" onRetry={load} />;
  if (!data) return <Loading label="Loading risks and decisions" />;

  const base = `${NEXT_BASE}/projects/${id}`;
  const risks = activeRisks(data.risks);
  const issues = activeIssues(data.issues);
  const assumptions = activeAssumptions(data.assumptions);
  const decisions = openDecisions(data.decisions);
  const dependencies = activeDependencies(data.dependencies);
  const selectedRisk = show === "risks" ? data.risks.find((risk) => risk.id === openId) : undefined;
  const requestedRisk = data.risks.find((risk) => risk.id === linkedRisk && risk.status === "resolved");
  const requestedIssue = data.issues.find((issue) => issue.id === linkedIssue && issue.status === "resolved");
  const counts: Record<Show, number> = { risks: risks.length, issues: issues.length, assumptions: assumptions.length, decisions: decisions.length, dependencies: dependencies.length };
  // Dependencies are part of the plan, so only those who can change the plan edit them.
  const canPlan = data.project.can_manage === true && !readOnly;
  const pick = (s: Show) => { setOpenId(null); setParams(s === "risks" ? {} : { show: s }, { replace: true }); };
  const added = <T,>(kind: Kind, item: T, title: string) => {
    setData((d) => d && { ...d, [kind]: [...(d[kind] as T[]), item] });
    setOpenId((item as { id: string }).id);
    toast.show({ title, detail: "Give it one owner and a next step." });
  };

  const saveRisk = (risk: Risk, patch: Partial<Risk>, words: Words) => save("risks", risk, patch, words);
  function closeRisk(id: string) {
    setOpenId(null);
    const row = document.getElementById(`nx-risk-open-${id}`);
    (row ?? document.getElementById("nx-risk-search"))?.focus();
  }

  return (
    <>
      <div className="nx-page-head">
        <div style={{ minWidth: 0 }}>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects`}>Projects</Link> / <Link to={base}>{data.project.name}</Link> / Risks and decisions</p>
          <h1 className="nx-h1">Risks and decisions</h1>
          <p className="nx-lede">Everything that could go wrong or needs an answer, with one owner each.</p>
        </div>
        <div className="nx-help-actions">
          <Link className="nx-btn nx-btn-outline" to={`${base}/risks/changes`}>Change requests</Link>
          <Link className="nx-btn nx-btn-outline" to={`${base}/risks/quality`}>Quality checks</Link>
          {!readOnly && <button type="button" className="nx-btn nx-btn-primary"
            onClick={() => { pick("risks"); setTimeout(() => causeRef.current?.focus(), 0); }}>Add a risk</button>}
        </div>
      </div>
      <ProjectTabs projectId={id} />

      <div className="nx-split">
        <div className="nx-stack nx-risk-main">
          <section className="nx-card" aria-label="Log">
            <div className="nx-tabs nx-tabs-log" role="tablist" aria-label="Show">
              {SHOWS.map((s) => (
                <button key={s} type="button" role="tab" id={`nx-tab-${s}`} aria-controls="nx-log-panel" aria-selected={show === s} className="nx-tab" onClick={() => pick(s)}>
                  {SHOW_LABEL[s]} ({counts[s]})
                </button>
              ))}
            </div>
            <div id="nx-log-panel" role="tabpanel" aria-labelledby={`nx-tab-${show}`}>
              {show === "risks" && (
                <RiskList risks={requestedRisk ? [...risks, requestedRisk] : risks} filters={riskFilters}
                  setFilters={setRiskFilters} readOnly={readOnly} openId={openId} setOpenId={setOpenId} />
              )}
              {show === "issues" && (
                <>
                  {!readOnly && <QuickAdd label="New issue" placeholder="Something that is already going wrong" onAdd={async (title) => { const { issue } = await api.createIssue(id, title); added("issues", issue, "Issue added"); }} />}
                  <IssueList base={base} sourceRisks={data.risks} issues={requestedIssue ? [...issues, requestedIssue] : issues} people={data.people} readOnly={readOnly} openId={openId} setOpenId={setOpenId} save={(i, p, w) => save("issues", i, p, w)} />
                </>
              )}
              {show === "assumptions" && (
                <>
                  {!readOnly && <QuickAdd label="New assumption" placeholder="Something you are counting on being true" onAdd={async (text) => { const { assumption } = await api.createAssumption(id, text); added("assumptions", assumption, "Assumption added"); }} />}
                  <AssumptionList items={assumptions} people={data.people} readOnly={readOnly} openId={openId} setOpenId={setOpenId} save={(a, p, w) => save("assumptions", a, p, w)} />
                </>
              )}
              {show === "dependencies" && (
                <>
                  {canPlan && <QuickAdd label="New dependency" placeholder="Something you need from another team or supplier" onAdd={async (title) => { const { dependency } = await api.createDependency(id, title); added("dependencies", dependency, "Dependency added"); }} />}
                  <DependencyList items={dependencies} resolved={resolvedDependencies(data.dependencies)} people={data.people} readOnly={!canPlan} openId={openId} setOpenId={setOpenId}
                    save={(d, p, w) => save("dependencies", d, p, w)} remove={remove} />
                </>
              )}
              {show === "decisions" && (
                <DecisionList decisions={decisions} decided={data.decisions.filter((d) => d.status === "resolved")} projectId={id}
                  readOnly={readOnly} openId={openId} setOpenId={setOpenId} onChanged={reloadDecisions} />
              )}
            </div>
          </section>
          {selectedRisk && <RiskMap risks={data.risks} />}
        </div>

        <div className="nx-stack nx-risk-rail">
          {selectedRisk && <RiskEditor key={selectedRisk.id} risk={selectedRisk} people={data.people}
            projectId={id} base={base} issues={data.issues} readOnly={readOnly} save={saveRisk}
            onClose={() => closeRisk(selectedRisk.id)} onIssueCreated={(issue) => {
              setData((d) => d && { ...d, issues: [...d.issues.filter((item) => item.id !== issue.id), issue] });
              setParams({ show: "issues", issue: issue.id });
              toast.show({ title: "Issue created", detail: "The original risk is linked." });
            }} />}
          {!readOnly && (
            <AddRisk causeRef={causeRef} onAdd={async (title, likelihood, impact) => {
              const { risk } = await api.createRisk(id, title, undefined, likelihood, impact);
              pick("risks");
              setRiskFilters(EMPTY_RISK_FILTERS);
              added("risks", risk, "Risk added");
            }} />
          )}
          {!selectedRisk && <RiskMap risks={data.risks} />}
          <section className="nx-card nx-card-pad" aria-labelledby="nx-waiting-title">
            <h2 className="nx-report-h" id="nx-waiting-title">Decisions waiting on others</h2>
            {decisions.length === 0 ? (
              <p className="nx-hint">Nothing is waiting on anyone.</p>
            ) : (
              <ul className="nx-plain-list">
                {decisions.slice(0, 4).map((d) => (
                  <li key={d.id}>
                    <strong>{d.title}</strong>
                    <span className="nx-muted">{waitingOn(d)}{d.deadline ? `, due ${fmtDay(d.deadline, { year: false })}` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

type ListProps<T> = {
  people: string[];
  readOnly: boolean;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  save: (item: T, patch: Partial<T>, words: Words) => void;
};

function RiskList({ risks, filters, setFilters, ...p }: Pick<ListProps<Risk>, "readOnly" | "openId" | "setOpenId"> & {
  risks: Risk[];
  filters: RiskFilters;
  setFilters: (filters: RiskFilters) => void;
}) {
  if (risks.length === 0) return <Empty title="No open risks" text="Write one down as soon as you think of it. A risk is anything that might go wrong." />;
  const today = todayKeyInZone();
  const owners = [...new Set(risks.flatMap(({ owner_name }) => owner_name?.trim() || []))].sort((a, b) => a.localeCompare(b));
  const term = filters.search.trim().toLowerCase();
  const filtering = Object.values(filters).some(Boolean);
  const matching = risks.map((risk, number) => ({ risk, number })).filter(({ risk }) => {
    const date = risk.next_review_date?.slice(0, 10);
    const owner = risk.owner_name?.trim();
    const matchesReview = filters.review === "due" ? Boolean(date && date <= today) : filters.review === "unscheduled" ? !date : true;
    return matchesReview &&
      (!filters.owner || filters.owner === (owner ? `name:${owner}` : "unassigned")) &&
      (!filters.likelihood || filters.likelihood === risk.probability) &&
      (!filters.impact || filters.impact === risk.impact) &&
      [risk.title, risk.description, risk.mitigation].some((value) => value?.toLowerCase().includes(term));
  });

  return (
    <>
      <div className="nx-toolbar nx-risk-filters">
        <label className="nx-field">
          <span className="nx-field-label">Search risks</span>
          <input id="nx-risk-search" className="nx-input" type="search" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
        </label>
        <label className="nx-field">
          <span className="nx-field-label">Filter by owner</span>
          <select className="nx-input" value={filters.owner} onChange={(e) => setFilters({ ...filters, owner: e.target.value })}>
            <option value="">All owners</option>
            <option value="unassigned">Unassigned</option>
            {filters.owner.startsWith("name:") && !owners.includes(filters.owner.slice(5)) &&
              <option value={filters.owner}>{filters.owner.slice(5)}</option>}
            {owners.map((owner) => <option key={owner} value={`name:${owner}`}>{owner}</option>)}
          </select>
        </label>
        {(["likelihood", "impact"] as const).map((field) => (
          <label className="nx-field" key={field}>
            <span className="nx-field-label">{field === "likelihood" ? "Filter by likelihood" : "Filter by impact"}</span>
            <select className="nx-input" value={filters[field]} onChange={(e) => setFilters({ ...filters, [field]: e.target.value })}>
              <option value="">Any</option>
              {LEVELS.map((level) => <option key={level} value={level}>{LEVEL_LABEL[level]}</option>)}
            </select>
          </label>
        ))}
        <label className="nx-field">
          <span className="nx-field-label">Filter by review date</span>
          <select className="nx-input" value={filters.review} onChange={(e) => setFilters({ ...filters, review: e.target.value })}>
            <option value="">Any review date</option>
            <option value="due">Due today or overdue</option>
            <option value="unscheduled">No date set</option>
          </select>
        </label>
        {filtering && <button type="button" className="nx-btn nx-btn-outline" onClick={() => setFilters(EMPTY_RISK_FILTERS)}>Clear filters</button>}
      </div>
      {filtering && <p className="nx-hint nx-risk-filter-results" role="status">
        {matching.length === 0 ? "No open risks match these filters." : `${matching.length} of ${risks.length} open risks shown`}
      </p>}
      <ul className="nx-list">
        {matching.map(({ risk: r, number }) => {
          const review = r.next_review_date?.slice(0, 10);
          return (
            <Item key={r.id} id={r.id} {...p}
              title={r.title}
              tag={`R${number + 1}`}
              facts={[`Likelihood: ${LEVEL_LABEL[r.probability]}`, `Impact: ${LEVEL_LABEL[r.impact]}`, `Owner: ${r.owner_name || "No one yet"}`, ...(r.status === "monitoring" ? ["Watching"] : []), review ? `Review: ${fmtDay(review)}${review < today ? " (overdue)" : ""}` : "No review date"]}
              next={r.mitigation ? `Next step: ${r.mitigation}` : "No next step yet"}
              warn={!r.owner_name || !r.mitigation}
              buttonId={`nx-risk-open-${r.id}`}
              editorId={p.openId === r.id ? "nx-risk-editor" : undefined}
            />
          );
        })}
      </ul>
    </>
  );
}

function RiskEditor({ risk: r, projectId, base, issues, people, readOnly, save, onClose, onIssueCreated }: {
  risk: Risk;
  projectId: string;
  base: string;
  issues: Issue[];
  people: string[];
  readOnly: boolean;
  save: ListProps<Risk>["save"];
  onClose: () => void;
  onIssueCreated: (issue: Issue) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [title, setTitle] = useState(r.title);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => { setTitle(r.title); }, [r.title]);
  const review = r.next_review_date?.slice(0, 10);
  const linked = issues.filter((issue) => issue.source_risk_id === r.id);

  return (
    <section id="nx-risk-editor" className="nx-card nx-card-pad nx-risk-editor" aria-labelledby="nx-risk-detail-title">
      <div className="nx-detail-top">
        <h2 id="nx-risk-detail-title" ref={heading} tabIndex={-1} className="nx-card-head-title">Risk details</h2>
        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={onClose}>Close details</button>
      </div>
      <div className="nx-log-edit">
        <label className="nx-field">
          <span className="nx-field-label">Risk title</span>
          <input className="nx-input" value={title} disabled={readOnly} maxLength={500}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => {
              const text = title.trim();
              if (!text) setTitle(r.title);
              else if (text !== r.title) save(r, { title: text }, { title: "Risk title saved" });
            }}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        </label>
        <div className="nx-edit-grid">
          <LevelSelect label="Likelihood" value={r.probability} disabled={readOnly} onChange={(v) => save(r, { probability: v }, { title: `Likelihood set to ${LEVEL_LABEL[v]}` })} />
          <LevelSelect label="Impact" value={r.impact} disabled={readOnly} onChange={(v) => save(r, { impact: v }, { title: `Impact set to ${LEVEL_LABEL[v]}` })} />
          <OwnerField value={r.owner_name} people={people} disabled={readOnly} onSave={(v) => save(r, { owner_name: v }, { title: v ? `Owner set to ${v}` : "Owner removed" })} />
          <label className="nx-field">
            <span className="nx-field-label">Next review</span>
            <input type="date" className="nx-input" value={review ?? ""} disabled={readOnly}
              onChange={(e) => save({ ...r, next_review_date: review ?? null }, { next_review_date: e.target.value || null },
                { title: e.target.value ? "Review date saved" : "Review date cleared" })} />
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Status</span>
            <select className="nx-input" value={r.status} disabled={readOnly} onChange={(e) => save(r, { status: e.target.value as Risk["status"] }, { title: `Marked ${RISK_STATUS_LABEL[e.target.value as Risk["status"]].toLowerCase()}` })}>
              {(Object.keys(RISK_STATUS_LABEL) as Risk["status"][]).map((s) => <option key={s} value={s}>{RISK_STATUS_LABEL[s]}</option>)}
            </select>
          </label>
        </div>
        <TextField label="Next step" value={r.mitigation} placeholder="What will you do to make it less likely or less harmful?" disabled={readOnly}
          onSave={(v) => save(r, { mitigation: v }, { title: "Next step saved" })} />
        {linked.length > 0 && <ul className="nx-plain-list">
          {linked.map((issue) => <li key={issue.id}>
            <Link to={`${base}/risks?show=issues&issue=${issue.id}`}>Linked issue: {issue.title}</Link>
          </li>)}
        </ul>}
        {!readOnly && r.status !== "resolved" &&
          <LinkedIssueForm projectId={projectId} risk={r} onCreated={onIssueCreated} />}
        <TextField label="Risk description" value={r.description} placeholder="Describe what might happen and why it matters." disabled={readOnly}
          onSave={(value) => save(r, { description: value }, { title: "Risk description saved" })} />
      </div>
    </section>
  );
}

function IssueList({ issues, base, sourceRisks, ...p }: ListProps<Issue> & { issues: Issue[]; base: string; sourceRisks: Risk[] }) {
  if (issues.length === 0) return <Empty title="No open issues" text="An issue is a risk that has already happened. None right now." />;
  return (
    <ul className="nx-list">
      {issues.map((x, i) => (
        <Item key={x.id} id={x.id} {...p}
          title={x.title}
          tag={`I${i + 1}`}
          facts={[`Severity: ${SEVERITY_LABEL[x.severity]}`, `Owner: ${x.owner_name || "No one yet"}`, ISSUE_STATUS_LABEL[x.status]]}
          next={!x.owner_name ? "Needs an owner" : undefined}
          warn={!x.owner_name}
        >
          {x.source_risk_snapshot && <div className="nx-linked-risk">
            <p>Source risk: {sourceRisks.some((risk) => risk.id === x.source_risk_id)
              ? <Link to={`${base}/risks?risk=${x.source_risk_id}`}>{x.source_risk_snapshot.title}</Link>
              : x.source_risk_snapshot.title}
            </p>
            <p className="nx-hint">
              Original assessment · {LEVEL_LABEL[x.source_risk_snapshot.probability]} likelihood · {LEVEL_LABEL[x.source_risk_snapshot.impact]} impact
            </p>
          </div>}
          {x.source_risk_snapshot && x.description && <p className="nx-row-sub nx-linked-issue-impact">{x.description}</p>}
          <div className="nx-edit-grid">
            <label className="nx-field">
              <span className="nx-field-label">Severity</span>
              <select className="nx-input" value={x.severity} disabled={p.readOnly} onChange={(e) => p.save(x, { severity: e.target.value as Issue["severity"] }, { title: `Severity set to ${SEVERITY_LABEL[e.target.value as Issue["severity"]]}` })}>
                {(Object.keys(SEVERITY_LABEL) as Issue["severity"][]).map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s]}</option>)}
              </select>
            </label>
            <label className="nx-field">
              <span className="nx-field-label">Status</span>
              <select className="nx-input" value={x.status} disabled={p.readOnly} onChange={(e) => p.save(x, { status: e.target.value as Issue["status"] }, { title: `Marked ${ISSUE_STATUS_LABEL[e.target.value as Issue["status"]].toLowerCase()}` })}>
                {(Object.keys(ISSUE_STATUS_LABEL) as Issue["status"][]).map((s) => <option key={s} value={s}>{ISSUE_STATUS_LABEL[s]}</option>)}
              </select>
            </label>
            <OwnerField value={x.owner_name} people={p.people} disabled={p.readOnly} onSave={(v) => p.save(x, { owner_name: v }, { title: v ? `Owner set to ${v}` : "Owner removed" })} />
          </div>
        </Item>
      ))}
    </ul>
  );
}

function AssumptionList({ items, ...p }: ListProps<Assumption> & { items: Assumption[] }) {
  if (items.length === 0) return <Empty title="Nothing left to check" text="An assumption is something you are counting on. Write it down so someone checks it." />;
  return (
    <ul className="nx-list">
      {items.map((a, i) => (
        <Item key={a.id} id={a.id} {...p}
          title={a.statement}
          tag={`A${i + 1}`}
          facts={[ASSUMPTION_STATUS_LABEL[a.status], `Owner: ${a.owner_name || "No one yet"}`, a.check_by ? `Check by ${fmtDay(a.check_by, { year: false })}` : "No check date"]}
          next={!a.owner_name ? "Needs an owner" : a.status === "invalidated" ? "Review what this changes in the project plan." : undefined}
          warn={a.status === "invalidated" || !a.owner_name}
        >
          <div className="nx-edit-grid">
            <label className="nx-field">
              <span className="nx-field-label">Status</span>
              <select className="nx-input" value={a.status} disabled={p.readOnly} onChange={(e) => p.save(a, { status: e.target.value as Assumption["status"] }, { title: `Marked ${ASSUMPTION_STATUS_LABEL[e.target.value as Assumption["status"]].toLowerCase()}` })}>
                {(Object.keys(ASSUMPTION_STATUS_LABEL) as Assumption["status"][]).map((s) => <option key={s} value={s}>{ASSUMPTION_STATUS_LABEL[s]}</option>)}
              </select>
            </label>
            <label className="nx-field">
              <span className="nx-field-label">Check by</span>
              <input type="date" className="nx-input" value={a.check_by?.slice(0, 10) ?? ""} disabled={p.readOnly}
                onChange={(e) => p.save(a, { check_by: e.target.value || null }, { title: e.target.value ? `Check by ${fmtDay(e.target.value, { year: false })}` : "Check date removed" })} />
            </label>
            <OwnerField value={a.owner_name} people={p.people} disabled={p.readOnly} onSave={(v) => p.save(a, { owner_name: v }, { title: v ? `Owner set to ${v}` : "Owner removed" })} />
          </div>
        </Item>
      ))}
    </ul>
  );
}

function DependencyList({ items, resolved, remove, ...p }: ListProps<Dependency> & { items: Dependency[]; resolved: Dependency[]; remove: (d: Dependency) => void }) {
  const today = todayKeyInZone();
  const row = (d: Dependency, tag: string) => {
    const late = dependencyLate(d, today);
    const when = d.needed_by ? `Needed by ${fmtDay(d.needed_by, { year: false })}` : "No needed-by date";
    return (
      <Item key={d.id} id={d.id} {...p}
        title={d.title}
        tag={tag}
        facts={[DEP_STATUS_LABEL[d.status], DEP_DIRECTION_LABEL[d.direction], `Owner: ${d.owner_name || "No one yet"}`, when]}
        next={late ? "Late: the needed-by day has passed" : d.status !== "resolved" && !d.owner_name ? "Needs an owner" : undefined}
        warn={late || (d.status !== "resolved" && !d.owner_name)}
      >
        <TextField label="What you need" value={d.title} placeholder="Something you need from another team or supplier" disabled={p.readOnly}
          onSave={(v) => { if (v) p.save(d, { title: v }, { title: "Dependency renamed" }); }} />
        <div className="nx-edit-grid nx-edit-grid-2">
          <label className="nx-field">
            <span className="nx-field-label">Status</span>
            <select className="nx-input" value={d.status} disabled={p.readOnly} onChange={(e) => p.save(d, { status: e.target.value as Dependency["status"] }, { title: `Marked ${DEP_STATUS_LABEL[e.target.value as Dependency["status"]].toLowerCase()}` })}>
              {(Object.keys(DEP_STATUS_LABEL) as Dependency["status"][]).map((s) => <option key={s} value={s}>{DEP_STATUS_LABEL[s]}</option>)}
            </select>
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Who it comes from</span>
            <select className="nx-input" value={d.direction} disabled={p.readOnly} onChange={(e) => p.save(d, { direction: e.target.value as Dependency["direction"] }, { title: `Set to ${DEP_DIRECTION_LABEL[e.target.value as Dependency["direction"]].toLowerCase()}` })}>
              {(Object.keys(DEP_DIRECTION_LABEL) as Dependency["direction"][]).map((s) => <option key={s} value={s}>{DEP_DIRECTION_LABEL[s]}</option>)}
            </select>
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Needed by</span>
            <input type="date" className="nx-input" value={d.needed_by?.slice(0, 10) ?? ""} disabled={p.readOnly}
              onChange={(e) => p.save(d, { needed_by: e.target.value || null }, { title: e.target.value ? `Needed by ${fmtDay(e.target.value, { year: false })}` : "Needed-by date removed" })} />
          </label>
          <OwnerField value={d.owner_name} people={p.people} disabled={p.readOnly} onSave={(v) => p.save(d, { owner_name: v }, { title: v ? `Owner set to ${v}` : "Owner removed" })} />
        </div>
        <TextField label="Details" value={d.description} placeholder="Who you are waiting on, and what happens if it is late" disabled={p.readOnly}
          onSave={(v) => p.save(d, { description: v }, { title: "Details saved" })} />
        {!p.readOnly && (
          <div className="nx-inline">
            {d.status !== "resolved" && (
              <button type="button" className="nx-btn nx-btn-primary nx-btn-sm" onClick={() => p.save(d, { status: "resolved" }, { title: `"${d.title}" is resolved` })}>Mark resolved</button>
            )}
            <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Remove ${d.title}`} onClick={() => remove(d)}>Remove</button>
          </div>
        )}
      </Item>
    );
  };
  return (
    <>
      {items.length === 0 ? (
        <Empty title="Nothing to wait for" text="A dependency is something the project needs from another team or a supplier before it can move on." />
      ) : (
        <ul className="nx-list">{items.map((d, i) => row(d, `W${i + 1}`))}</ul>
      )}
      {resolved.length > 0 && (
        <section aria-labelledby="nx-dep-done-title" className="nx-decided">
          <h3 className="nx-eyebrow" id="nx-dep-done-title">Resolved ({resolved.length})</h3>
          <ul className="nx-list">{resolved.map((d) => row(d, "Done"))}</ul>
        </section>
      )}
      {p.readOnly && <p className="nx-hint nx-log-foot">Only the project's managers can change dependencies.</p>}
    </>
  );
}

function DecisionList({ decisions, decided, projectId, readOnly, openId, setOpenId, onChanged }: {
  decisions: Decision[]; decided: Decision[]; projectId: string; readOnly: boolean;
  openId: string | null; setOpenId: (id: string | null) => void; onChanged: () => Promise<void>;
}) {
  const recent = [...decided].sort((a, b) => (b.outcome_confirmed_at ?? b.responded_at ?? b.created_at).localeCompare(a.outcome_confirmed_at ?? a.responded_at ?? a.created_at)).slice(0, 10);
  return (
    <>
      {decisions.length === 0 ? (
        <Empty title="No decisions waiting" text="When you need an answer from someone, ask for it below so it has a name and a date." />
      ) : (
        <ul className="nx-list">
          {decisions.map((d, i) => (
            <WaitingDecision key={d.id} d={d} tag={`D${i + 1}`} readOnly={readOnly} open={openId === d.id}
              onToggle={() => setOpenId(openId === d.id ? null : d.id)} onChanged={onChanged} />
          ))}
        </ul>
      )}
      {recent.length > 0 && (
        <section aria-labelledby="nx-decided-title" className="nx-decided">
          <h3 className="nx-eyebrow" id="nx-decided-title">Decided{decided.length > recent.length ? ` (latest ${recent.length} of ${decided.length})` : ` (${decided.length})`}</h3>
          <ul className="nx-list">
            {recent.map((d) => (
              <li key={d.id} className="nx-row nx-log-row">
                <div className="nx-row-main">
                  <p className="nx-row-title">{decisionWords(d)}</p>
                  <p className="nx-row-sub">
                    {d.meeting ? (
                      <>Decided at <Link to={`${NEXT_BASE}/projects/${projectId}/meetings/${d.meeting.id}`}>{meetingLabel(d.meeting)}</Link></>
                    ) : (
                      <>Decided{d.responder_name ? ` by ${d.responder_name}` : ""}</>
                    )}
                  </p>
                  {!readOnly && <DecisionManage d={d} canEdit={false} onChanged={onChanged} />}
                </div>
              </li>
            ))}
          </ul>
          <p className="nx-drec-link"><Link to={`${NEXT_BASE}/projects/${projectId}/decision-record`}>See the full decision record</Link> <span className="nx-muted">Every settled decision, ready to print.</span></p>
        </section>
      )}
      {!readOnly && <AskDecision projectId={projectId} onAsked={onChanged} />}
      <p className="nx-hint nx-log-foot">Decisions made in a meeting can be recorded from the meeting.</p>
    </>
  );
}

/** One row of the log: a summary, and the editor when opened. */
function Item({ id, title, tag, facts, next, warn, openId, setOpenId, readOnly, children, buttonId, editorId }: {
  id: string; title: string; tag: string; facts: string[]; next?: string; warn: boolean;
  openId: string | null; setOpenId: (id: string | null) => void; readOnly: boolean; children?: React.ReactNode; buttonId?: string; editorId?: string;
}) {
  const open = openId === id;
  return (
    <li className={`nx-row nx-log-row${open ? " nx-row-on" : ""}`}>
      <div className="nx-row-main">
        <p className="nx-row-title"><span className="nx-tag nx-tag-soft">{tag}</span> {title}</p>
        <p className="nx-row-sub">{facts.join(" · ")}</p>
        {next && <p className={`nx-row-sub${warn ? " nx-warn" : ""}`}>{next}</p>}
        {open && children && <div className="nx-log-edit">{children}</div>}
      </div>
      <button id={buttonId} type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-controls={editorId} aria-expanded={open} aria-label={`${open ? "Close" : readOnly ? "View" : "Edit"}: ${title}`} onClick={() => setOpenId(open ? null : id)}>
        {open ? "Close" : readOnly ? "View" : "Edit"}
      </button>
    </li>
  );
}

function LevelSelect({ label, value, disabled, onChange }: { label: string; value: Level; disabled: boolean; onChange: (v: Level) => void }) {
  return (
    <label className="nx-field">
      <span className="nx-field-label">{label}</span>
      <select className="nx-input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as Level)}>
        {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
      </select>
    </label>
  );
}

function OwnerField({ value, people, disabled, onSave }: { value: string | null; people: string[]; disabled: boolean; onSave: (v: string | null) => void }) {
  const [text, setText] = useState(value ?? "");
  useEffect(() => setText(value ?? ""), [value]);
  const listId = useRef(`nx-people-${Math.random().toString(36).slice(2)}`).current;
  const commit = () => { const v = text.trim() || null; if (v !== (value || null)) onSave(v); };
  return (
    <label className="nx-field">
      <span className="nx-field-label">Owner</span>
      <input className="nx-input" list={listId} value={text} disabled={disabled} placeholder="One person" maxLength={200}
        onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
      <datalist id={listId}>{people.map((n) => <option key={n} value={n} />)}</datalist>
    </label>
  );
}

function TextField({ label, value, placeholder, disabled, onSave }: { label: string; value: string | null; placeholder: string; disabled: boolean; onSave: (v: string | null) => void }) {
  const [text, setText] = useState(value ?? "");
  useEffect(() => setText(value ?? ""), [value]);
  return (
    <label className="nx-field">
      <span className="nx-field-label">{label}</span>
      <textarea className="nx-input nx-report-text" rows={2} value={text} disabled={disabled} placeholder={placeholder}
        onChange={(e) => setText(e.target.value)} onBlur={() => { const v = text.trim() || null; if (v !== (value || null)) onSave(v); }} />
    </label>
  );
}

function QuickAdd({ label, placeholder, onAdd }: { label: string; placeholder: string; onAdd: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = `nx-qa-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <form className="nx-quickadd nx-quickadd-flat" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (!text.trim()) { setError("Write it down first."); return; }
      setError(null); setBusy(true);
      try { await onAdd(text.trim()); setText(""); } catch { setError("We could not add it. Try again in a moment."); } finally { setBusy(false); }
    }}>
      <label className="nx-sr-only" htmlFor={inputId}>{label}</label>
      <input id={inputId} className="nx-input" placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} />
      <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>Add</button>
      {error && <p className="nx-error" role="alert" style={{ flexBasis: "100%", margin: 0 }}>{error}</p>}
    </form>
  );
}

/** "If ___, then ___": a risk in the PM's own words. */
function AddRisk({ causeRef, onAdd }: { causeRef: React.RefObject<HTMLInputElement | null>; onAdd: (title: string, likelihood: Level, impact: Level) => Promise<void> }) {
  const [cause, setCause] = useState("");
  const [effect, setEffect] = useState("");
  const [likelihood, setLikelihood] = useState<Level>("medium");
  const [impact, setImpact] = useState<Level>("medium");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sentence = riskSentence(cause, effect);
  return (
    <form className="nx-card nx-card-pad nx-addrisk" noValidate aria-labelledby="nx-addrisk-title" onSubmit={async (e) => {
      e.preventDefault();
      if (!sentence) { setError("Finish both halves of the sentence."); return; }
      setError(null); setBusy(true);
      try { await onAdd(sentence, likelihood, impact); setCause(""); setEffect(""); } catch { setError("We could not add the risk. Try again in a moment."); } finally { setBusy(false); }
    }}>
      <h2 className="nx-report-h" id="nx-addrisk-title">Adding a risk? Finish this sentence.</h2>
      <label className="nx-sentence">
        <span>If</span>
        <input ref={causeRef} className="nx-input" value={cause} onChange={(e) => setCause(e.target.value)} placeholder="the contract award is protested" aria-label="If" maxLength={240} />
      </label>
      <label className="nx-sentence">
        <span>then</span>
        <input className="nx-input" value={effect} onChange={(e) => setEffect(e.target.value)} placeholder="Gate 1 slips by up to six weeks" aria-label="then" maxLength={240} />
      </label>
      <div className="nx-edit-grid">
        <LevelSelect label="How likely?" value={likelihood} disabled={false} onChange={setLikelihood} />
        <LevelSelect label="How bad?" value={impact} disabled={false} onChange={setImpact} />
      </div>
      {error && <p className="nx-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>Add the risk</button>
      <p className="nx-hint">We turn your sentence into a risk. Then give it one owner and a next step.</p>
    </form>
  );
}

/** Likelihood by impact, as a real table so the counts are read out. */
function RiskMap({ risks }: { risks: Risk[] }) {
  const map = riskMap(risks);
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-map-title">
      <h2 className="nx-report-h" id="nx-map-title">Risk map</h2>
      <table className="nx-riskmap">
        <caption className="nx-sr-only">Open risks by likelihood and impact</caption>
        <thead>
          <tr>
            <td />
            {LEVELS.map((l) => <th key={l} scope="col">{LEVEL_LABEL[l]}<span className="nx-sr-only"> likelihood</span></th>)}
          </tr>
        </thead>
        <tbody>
          {map.map((row) => (
            <tr key={row.impact}>
              <th scope="row">{LEVEL_LABEL[row.impact]}<span className="nx-sr-only"> impact</span></th>
              {row.cells.map((c) => (
                <td key={c.likelihood} className={`nx-heat nx-heat-${heat(c.likelihood, row.impact)}${c.count ? "" : " nx-heat-zero"}`}>{c.count || <span aria-label="none">·</span>}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="nx-hint">Across: how likely. Down: how bad. Top right needs attention first.</p>
    </section>
  );
}

function heat(likelihood: Level, impact: Level): "low" | "mid" | "high" {
  const s = LEVELS.indexOf(likelihood) + LEVELS.indexOf(impact);
  return s >= 3 ? "high" : s === 2 ? "mid" : "low";
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="nx-empty nx-empty-flat">
      <p className="nx-empty-title">{title}</p>
      <p>{text}</p>
    </div>
  );
}
