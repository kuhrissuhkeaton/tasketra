import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type BudgetData, type BudgetLine, type CostEntry, type Project } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay, fmtMoney, todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { MONTH_NAMES, budgetSummary, lineTotals, parseMoney, paceWords, reserveLeft, spendByFiscalYear, spentByLine } from "../budget";

const FAILED = { title: "That did not save", detail: "Nothing was lost. Try again in a moment." };
const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Budget (mockup R2): planned, committed and spent, in plain terms. */
export default function Budget() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [project, setProject] = useState<Project | null>(null);
  const [data, setData] = useState<BudgetData | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const readOnly = user?.plan === "paused";
  useDocumentTitle(project ? `Budget · ${project.name}` : "Budget");

  async function load() {
    setFailed(false);
    try {
      const [p, b] = await Promise.all([api.getProject(id), api.getBudget(id)]);
      setProject(p.project);
      setData(b);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setData(null); load(); }, [id]);

  if (failed) return <LoadError what="the budget" onRetry={load} />;
  if (!data || !project) return <Loading label="Loading the budget" />;

  const base = `${NEXT_BASE}/projects/${id}`;
  const s = budgetSummary(data);
  const pace = paceWords(data.metrics.cpi);
  const lines = data.budgetLines ?? [];
  const fiscal = data.fiscalYearStartMonth ?? null;
  const totals = lineTotals(lines, data.costEntries);
  const spentIn = spentByLine(data.costEntries);
  const lineName = new Map(lines.map((l) => [l.id, l.category]));
  const left = (s.total ?? 0) - totals.obligated;
  const entries = [...data.costEntries].sort((a, b) => b.incurred_date.localeCompare(a.incurred_date) || b.created_at.localeCompare(a.created_at));
  const byYear = spendByFiscalYear(data.costEntries, fiscal);
  const setLines = (next: (ls: BudgetLine[]) => BudgetLine[]) => setData((d) => d && { ...d, budgetLines: next(d.budgetLines ?? []) });

  async function saveBudget(total: number | null, reserve: number | null, month: number | null) {
    const before = { b: data!.budgetAtCompletion, r: data!.contingencyReserve, f: data!.fiscalYearStartMonth ?? null };
    const put = (b: number | null, r: number | null, f: number | null) => setData((d) => d && { ...d, budgetAtCompletion: b, contingencyReserve: r, fiscalYearStartMonth: f });
    put(total, reserve, month);
    try {
      await api.setBudget(id, total, reserve, month);
      setEditing(false);
      toast.show({
        title: "Budget saved",
        undo: async () => {
          put(before.b, before.r, before.f);
          try { await api.setBudget(id, before.b, before.r, before.f); } catch { await load(); }
        },
      });
      load(); // the pace figures are worked out on the server
    } catch {
      put(before.b, before.r, before.f);
      toast.show(FAILED);
    }
  }

  async function addEntry(description: string, amount: number, date: string, lineId: string | null) {
    const { costEntry } = await api.addCostEntry(id, description, amount, date, lineId);
    setData((d) => d && { ...d, costEntries: [...d.costEntries, { ...costEntry, budget_line_id: lineId }], metrics: { ...d.metrics, ac: d.metrics.ac + amount } });
    toast.show({ title: "Spending added", detail: `${fmtMoney(amount)} for ${description}${lineId ? ` in ${lineName.get(lineId)}` : ""}` });
    load();
  }

  async function removeEntry(e: CostEntry) {
    setData((d) => d && { ...d, costEntries: d.costEntries.filter((x) => x.id !== e.id), metrics: { ...d.metrics, ac: d.metrics.ac - e.amount } });
    try {
      await api.deleteCostEntry(e.id);
      toast.show({
        title: "Spending removed",
        detail: e.description,
        undo: async () => { try { await api.addCostEntry(id, e.description, e.amount, e.incurred_date.slice(0, 10), e.budget_line_id ?? null); } finally { await load(); } },
      });
      load();
    } catch {
      await load();
      toast.show(FAILED);
    }
  }

  async function addLine(category: string, planned: number, committed: number) {
    const { budgetLine } = await api.addBudgetLine(id, category, planned, committed);
    setLines((ls) => [...ls, budgetLine]);
    toast.show({ title: "Category added", detail: `${category}: ${fmtMoney(planned)} planned` });
  }

  async function editLine(line: BudgetLine, patch: { category: string; planned: number; committed: number }) {
    const before = { category: line.category, planned: line.planned, committed: line.committed };
    const put = (p: typeof before) => setLines((ls) => ls.map((l) => (l.id === line.id ? { ...l, ...p } : l)));
    put(patch);
    try {
      await api.updateBudgetLine(line.id, patch);
      toast.show({
        title: "Category saved",
        detail: patch.category,
        undo: async () => { put(before); try { await api.updateBudgetLine(line.id, before); } catch { await load(); } },
      });
    } catch {
      put(before);
      toast.show(FAILED);
    }
  }

  async function removeLine(line: BudgetLine) {
    setLines((ls) => ls.filter((l) => l.id !== line.id));
    try {
      await api.deleteBudgetLine(line.id);
      toast.show({
        title: "Category removed",
        detail: `${line.category}. Its spending stays in the total, not in a category.`,
        undo: async () => { try { await api.restoreBudgetLine(line.id); } finally { await load(); } },
      });
    } catch {
      await load();
      toast.show(FAILED);
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div style={{ minWidth: 0 }}>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects`}>Projects</Link> / <Link to={base}>{project.name}</Link> / Budget</p>
          <h1 className="nx-h1">Budget</h1>
          <p className="nx-lede">Planned, committed and spent, in plain terms. Committed means signed or approved but not yet paid.</p>
        </div>
        {!readOnly && s.total !== null && !editing && <button type="button" className="nx-btn nx-btn-outline" onClick={() => setEditing(true)}>Change the budget</button>}
      </div>
      <ProjectTabs projectId={id} />

      {(s.total === null || editing) && !readOnly ? (
        <BudgetForm total={data.budgetAtCompletion} reserve={data.contingencyReserve} month={fiscal} first={s.total === null} onSave={saveBudget} onCancel={s.total === null ? undefined : () => setEditing(false)} />
      ) : s.total === null ? (
        <section className="nx-card nx-empty"><p className="nx-empty-title">No budget set yet</p><p>Your account is paused, so the budget cannot be set right now.</p></section>
      ) : null}

      {s.total !== null && (
        <>
          <div className={`nx-stats${s.reserve > 0 ? " nx-stats-5" : ""}`}>
            <Stat label="Total budget" value={fmtMoney(s.total)} note={s.reserve ? `Includes ${fmtMoney(s.reserve)} reserve` : "No reserve set aside"} />
            <Stat label="Committed" value={fmtMoney(totals.committed)} note={lines.length ? `${pctOf(totals.committed, s.total)}% of budget` : "Add categories to track it"} />
            <Stat label="Spent so far" value={fmtMoney(s.spent)} note={`${s.spentPct}% of budget`} />
            <Stat label="Left to commit or spend" value={fmtMoney(left)} note={left < 0 ? "Over budget" : `${pctOf(left, s.total)}% of budget`} warn={left < 0} />
            {s.reserve > 0 && (() => {
              const r = reserveLeft(s.total, s.reserve, totals.obligated);
              return <Stat label="Reserve left" value={fmtMoney(r)} note={r === s.reserve ? "Untouched" : r === 0 ? "All of it is used" : `${fmtMoney(s.reserve - r)} drawn on`} warn={r < s.reserve} />;
            })()}
          </div>

          <section className="nx-card nx-card-pad nx-budget-bar-card" aria-labelledby="nx-bb-title">
            <div className="nx-report-head">
              <h2 className="nx-report-h" id="nx-bb-title">Spent against the plan</h2>
              {pace && <span className={`nx-pill nx-pill-${pace.kind}`}>{pace.label}</span>}
            </div>
            <div className="nx-budget-bar" role="img" aria-label={`${s.spentPct}% of the budget spent${s.plannedPct !== null ? `; ${s.plannedPct}% of the work was due by now` : ""}`}>
              <span className="nx-budget-spent" style={{ width: `${Math.min(100, s.spentPct)}%` }} />
              {s.reservePct > 0 && <span className="nx-budget-reserve" style={{ width: `${s.reservePct}%` }} />}
              {s.plannedPct !== null && <span className="nx-budget-plan" style={{ left: `${Math.min(100, s.plannedPct)}%` }} />}
            </div>
            <ul className="nx-legend">
              <li><span className="nx-key nx-key-critical" aria-hidden="true" /> Spent {s.spentPct}%</li>
              {s.reservePct > 0 && <li><span className="nx-key nx-key-reserve" aria-hidden="true" /> Reserve {s.reservePct}%</li>}
              {s.plannedPct !== null && <li><span className="nx-key nx-key-planline" aria-hidden="true" /> Work due by now {s.plannedPct}%</li>}
            </ul>
            {pace && <p className="nx-hint">{pace.detail}</p>}
          </section>

          <Categories
            lines={lines}
            spentIn={spentIn}
            totals={totals}
            budget={s.total}
            reserve={s.reserve}
            readOnly={readOnly}
            onAdd={addLine}
            onEdit={editLine}
            onRemove={removeLine}
          />

          <section className="nx-card nx-budget-block" aria-labelledby="nx-spend-title">
              <div className="nx-card-head"><h2 className="nx-card-head-title" id="nx-spend-title">Spending</h2><span className="nx-hint" style={{ margin: 0 }}>{entries.length} {entries.length === 1 ? "entry" : "entries"}</span></div>
              {!readOnly && <AddSpend lines={lines} onAdd={addEntry} />}
              {entries.length === 0 ? (
                <div className="nx-empty nx-empty-flat"><p className="nx-empty-title">Nothing spent yet</p><p>Add each invoice or payment as it happens, so the budget stays true.</p></div>
              ) : (
                <ul className="nx-list">
                  {entries.map((e) => (
                    <li key={e.id} className="nx-row">
                      <div className="nx-row-main">
                        <p className="nx-row-title" title={e.description}>{e.description}</p>
                        <p className="nx-row-sub">{fmtDay(e.incurred_date)}{lines.length > 0 ? ` · ${(e.budget_line_id && lineName.get(e.budget_line_id)) || "Not in a category"}` : ""}</p>
                      </div>
                      <span className="nx-money">{fmtMoney(e.amount)}</span>
                      {!readOnly && <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Remove ${e.description}`} onClick={() => removeEntry(e)}>Remove</button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="nx-card nx-card-pad nx-budget-block" aria-labelledby="nx-fy-title">
              <h2 className="nx-report-h" id="nx-fy-title">Spent by fiscal year</h2>
              <p className="nx-hint">{fiscal && fiscal !== 1 ? `Your fiscal year starts in ${MONTH_NAMES[fiscal - 1]}.` : "Counted by calendar year. Change the budget to set when your fiscal year starts."}</p>
              {byYear.length === 0 ? (
                <p className="nx-hint">Nothing spent yet.</p>
              ) : (
                <ul className="nx-plain-list nx-fy-list">
                  {byYear.map((y) => (
                    <li key={y.key}>
                      <span><strong>{y.label}</strong> <span className="nx-muted">({y.range})</span></span>
                      <span className="nx-money">{fmtMoney(y.amount)}</span>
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

function Stat({ label, value, note, warn }: { label: string; value: string; note: string; warn?: boolean }) {
  return (
    <div className="nx-card nx-card-pad nx-stat">
      <p className="nx-stat-label">{label}</p>
      <p className="nx-stat-value">{value}</p>
      <p className={`nx-hint${warn ? " nx-warn" : ""}`}>{note}</p>
    </div>
  );
}

function Categories({ lines, spentIn, totals, budget, reserve, readOnly, onAdd, onEdit, onRemove }: {
  lines: BudgetLine[];
  spentIn: Map<string, number>;
  totals: ReturnType<typeof lineTotals>;
  budget: number;
  reserve: number;
  readOnly: boolean;
  onAdd: (category: string, planned: number, committed: number) => Promise<void>;
  onEdit: (line: BudgetLine, patch: { category: string; planned: number; committed: number }) => Promise<void>;
  onRemove: (line: BudgetLine) => Promise<void>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  // The reserve sits outside the categories: compare them with the rest of the budget.
  const gap = budget - reserve - totals.planned;
  const besides = reserve > 0 ? ", not counting the reserve" : "";
  return (
    <section className="nx-card nx-cats" aria-labelledby="nx-cats-title">
      <div className="nx-card-head">
        <h2 className="nx-card-head-title" id="nx-cats-title">Categories</h2>
        {lines.length > 0 && (
          <span className={`nx-hint${gap < 0 ? " nx-warn" : ""}`} style={{ margin: 0 }}>
            {gap === 0 ? `Categories add up to the budget${besides}` : gap > 0 ? `${fmtMoney(gap)} of the budget is not in a category yet${besides}` : `Categories plan ${fmtMoney(-gap)} more than the budget${besides}`}
          </span>
        )}
      </div>
      {lines.length === 0 ? (
        <div className="nx-empty nx-empty-flat">
          <p className="nx-empty-title">No categories yet</p>
          <p>Split the budget into a few categories, like vendor, licenses and training, to see planned, committed and spent side by side.</p>
        </div>
      ) : (
        <div className="nx-table-wrap" role="region" aria-label="Budget by category" tabIndex={0}>
          <table className="nx-table nx-cat-table">
            <caption className="nx-sr-only">Planned, committed and spent for each category</caption>
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col" className="nx-cat-bar-col">Plan against spend</th>
                <th scope="col" className="nx-num">Planned</th>
                <th scope="col" className="nx-num">Committed</th>
                <th scope="col" className="nx-num">Spent</th>
                {!readOnly && <th scope="col"><span className="nx-sr-only">Change</span></th>}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const spent = spentIn.get(l.id) ?? 0;
                if (editingId === l.id) {
                  return (
                    <tr key={l.id}>
                      <td colSpan={readOnly ? 5 : 6}>
                        <LineForm initial={l} onDone={() => setEditingId(null)} onSave={async (c, p, m) => { setEditingId(null); await onEdit(l, { category: c, planned: p, committed: m }); }} />
                      </td>
                    </tr>
                  );
                }
                const over = l.planned > 0 && Math.max(spent, l.committed) > l.planned;
                return (
                  <tr key={l.id}>
                    <th scope="row" className="nx-cat-name">{l.category}</th>
                    <td className="nx-cat-bar-col">
                      <span className="nx-cat-bar" role="img" aria-label={`${pctOf(l.committed, l.planned)}% committed, ${pctOf(spent, l.planned)}% spent${over ? ", over plan" : ""}`}>
                        <span className="nx-cat-committed" style={{ width: `${Math.min(100, pctOf(l.committed, l.planned))}%` }} />
                        <span className="nx-cat-spent" style={{ width: `${Math.min(100, pctOf(spent, l.planned))}%` }} />
                      </span>
                      {over && <span className="nx-warn nx-cat-over">Over plan</span>}
                    </td>
                    <td className="nx-num">{fmtMoney(l.planned)}</td>
                    <td className="nx-num">{fmtMoney(l.committed)}</td>
                    <td className="nx-num">{fmtMoney(spent)}</td>
                    {!readOnly && (
                      <td className="nx-cat-actions">
                        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Edit: ${l.category}`} onClick={() => setEditingId(l.id)}>Edit</button>
                        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Remove: ${l.category}`} onClick={() => onRemove(l)}>Remove</button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {totals.unsorted > 0 && (
                <tr className="nx-cat-unsorted">
                  <th scope="row" className="nx-cat-name">Not in a category</th>
                  <td className="nx-cat-bar-col"><span className="nx-hint" style={{ margin: 0 }}>Spending not sorted yet</span></td>
                  <td className="nx-num">--</td>
                  <td className="nx-num">--</td>
                  <td className="nx-num">{fmtMoney(totals.unsorted)}</td>
                  {!readOnly && <td />}
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td className="nx-cat-bar-col" />
                <td className="nx-num">{fmtMoney(totals.planned)}</td>
                <td className="nx-num">{fmtMoney(totals.committed)}</td>
                <td className="nx-num">{fmtMoney(totals.spentInLines + totals.unsorted)}</td>
                {!readOnly && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {lines.length > 0 && (
        <ul className="nx-legend nx-cats-legend">
          <li><span className="nx-key nx-key-committed" aria-hidden="true" /> Committed</li>
          <li><span className="nx-key nx-key-critical" aria-hidden="true" /> Spent</li>
        </ul>
      )}
      {!readOnly && <div className="nx-cats-add"><LineForm onSave={onAdd} /></div>}
    </section>
  );
}

/** Add a category, or change one in place. */
function LineForm({ initial, onSave, onDone }: {
  initial?: BudgetLine;
  onSave: (category: string, planned: number, committed: number) => Promise<void>;
  onDone?: () => void;
}) {
  const [category, setCategory] = useState(initial?.category ?? "");
  const [planned, setPlanned] = useState(initial ? String(initial.planned) : "");
  const [committed, setCommitted] = useState(initial && initial.committed ? String(initial.committed) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const idp = initial ? `nx-line-${initial.id}` : "nx-line-new";
  return (
    <form className="nx-lineform" noValidate aria-label={initial ? `Edit ${initial.category}` : "Add a category"} onSubmit={async (e) => {
      e.preventDefault();
      const p = planned.trim() ? parseMoney(planned) : 0;
      const c = committed.trim() ? parseMoney(committed) : 0;
      if (!category.trim()) { setError("Name the category, like Training."); return; }
      if (p === null) { setError("Enter the planned amount as a number, like 50000."); return; }
      if (c === null) { setError("Enter the committed amount as a number, or leave it empty."); return; }
      setError(null); setBusy(true);
      try {
        await onSave(category.trim(), p, c);
        if (!initial) { setCategory(""); setPlanned(""); setCommitted(""); }
      } catch {
        setError("We could not save that. Try again in a moment.");
      } finally { setBusy(false); }
    }}>
      <label className="nx-field" htmlFor={`${idp}-cat`}><span className="nx-field-label">Category</span><input id={`${idp}-cat`} className="nx-input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Training" maxLength={120} /></label>
      <label className="nx-field" htmlFor={`${idp}-plan`}><span className="nx-field-label">Planned</span><input id={`${idp}-plan`} className="nx-input" inputMode="decimal" value={planned} onChange={(e) => setPlanned(e.target.value)} placeholder="$50,000" /></label>
      <label className="nx-field" htmlFor={`${idp}-com`}><span className="nx-field-label">Committed (optional)</span><input id={`${idp}-com`} className="nx-input" inputMode="decimal" value={committed} onChange={(e) => setCommitted(e.target.value)} placeholder="$0" /></label>
      <div className="nx-lineform-actions">
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>{initial ? "Save" : "Add category"}</button>
        {onDone && <button type="button" className="nx-btn nx-btn-outline" onClick={onDone}>Cancel</button>}
      </div>
      {error && <p className="nx-error" role="alert" style={{ gridColumn: "1 / -1", margin: 0 }}>{error}</p>}
    </form>
  );
}

function BudgetForm({ total, reserve, month, first, onSave, onCancel }: {
  total: number | null; reserve: number | null; month: number | null; first: boolean;
  onSave: (t: number | null, r: number | null, month: number | null) => void; onCancel?: () => void;
}) {
  const [t, setT] = useState(total?.toString() ?? "");
  const [r, setR] = useState(reserve?.toString() ?? "");
  const [m, setM] = useState(month ? String(month) : "");
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="nx-card nx-card-pad nx-budget-form" noValidate onSubmit={(e) => {
      e.preventDefault();
      const tv = parseMoney(t);
      const rv = r.trim() ? parseMoney(r) : null;
      if (tv === null || tv <= 0) { setError("Enter the total budget as a number, like 250000."); return; }
      if (r.trim() && (rv === null || rv < 0)) { setError("Enter the reserve as a number, or leave it empty."); return; }
      if (rv !== null && rv > tv) { setError("The reserve is part of the total, so it cannot be bigger."); return; }
      setError(null);
      onSave(tv, rv, m ? Number(m) : null);
    }}>
      <h2 className="nx-report-h">{first ? "Set the budget" : "Change the budget"}</h2>
      {first && <p className="nx-hint">One number is enough to start. You can add categories and spending as you go.</p>}
      <div className="nx-edit-grid">
        <label className="nx-field"><span className="nx-field-label">Total budget</span><input className="nx-input" inputMode="decimal" value={t} onChange={(e) => setT(e.target.value)} placeholder="$250,000" aria-invalid={!!error} /></label>
        <label className="nx-field"><span className="nx-field-label">Reserve (optional)</span><input className="nx-input" inputMode="decimal" value={r} onChange={(e) => setR(e.target.value)} placeholder="$25,000" /></label>
        <label className="nx-field"><span className="nx-field-label">Fiscal year starts in</span>
          <select className="nx-input" value={m} onChange={(e) => setM(e.target.value)}>
            <option value="">January (calendar year)</option>
            {MONTH_NAMES.slice(1).map((name, i) => <option key={name} value={String(i + 2)}>{name}</option>)}
          </select>
        </label>
      </div>
      <p className="nx-hint">The reserve is money inside the total, set aside for surprises.</p>
      {error && <p className="nx-error" role="alert">{error}</p>}
      <div className="nx-detail-actions" style={{ borderTop: 0, paddingTop: 0 }}>
        <button type="submit" className="nx-btn nx-btn-primary">Save budget</button>
        {onCancel && <button type="button" className="nx-btn nx-btn-outline" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function AddSpend({ lines, onAdd }: { lines: BudgetLine[]; onAdd: (description: string, amount: number, date: string, lineId: string | null) => Promise<void> }) {
  const [what, setWhat] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayKeyInZone());
  const [lineId, setLineId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className={`nx-addspend${lines.length ? " nx-addspend-cat" : ""}`} noValidate onSubmit={async (e) => {
      e.preventDefault();
      const n = parseMoney(amount);
      if (!what.trim()) { setError("Say what the money was for."); return; }
      if (n === null || n <= 0) { setError("Enter the amount as a number, like 1250."); return; }
      setError(null); setBusy(true);
      try { await onAdd(what.trim(), n, date, lineId || null); setWhat(""); setAmount(""); } catch { setError("We could not add that. Try again in a moment."); } finally { setBusy(false); }
    }}>
      <label className="nx-field"><span className="nx-field-label">What for</span><input className="nx-input" value={what} onChange={(e) => setWhat(e.target.value)} placeholder="IV&V invoice, November" maxLength={300} /></label>
      <label className="nx-field"><span className="nx-field-label">Amount</span><input className="nx-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="$1,250" /></label>
      <label className="nx-field"><span className="nx-field-label">Date</span><input className="nx-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      {lines.length > 0 && (
        <label className="nx-field"><span className="nx-field-label">Category</span>
          <select className="nx-input" value={lineId} onChange={(e) => setLineId(e.target.value)}>
            <option value="">Not in a category</option>
            {lines.map((l) => <option key={l.id} value={l.id}>{l.category}</option>)}
          </select>
        </label>
      )}
      <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>Add</button>
      {error && <p className="nx-error" role="alert" style={{ gridColumn: "1 / -1", margin: 0 }}>{error}</p>}
    </form>
  );
}
