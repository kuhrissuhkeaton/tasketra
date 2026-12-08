import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type TimeOff, type WorkloadData } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay, todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { capacityMap, fit, fmtHours, holidaysIn, hoursGrid, initials, load, suggestFix, workloadGrid, type HoursRow, type PersonRow, type Week } from "../workload";

type View = "hours" | "count";

/**
 * Workload (mockups R1, R10): who has room before you assign more. Hours
 * planned against each person's hours a week, or, before anyone estimates
 * hours, the number of tasks due each week.
 */
export default function Workload() {
  useDocumentTitle("Workload");
  const { user } = useAuth();
  const toast = useToast();
  const readOnly = user?.plan === "paused";
  const [data, setData] = useState<WorkloadData | null>(null);
  const [failed, setFailed] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [view, setView] = useState<View | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  const fetchIt = () => { setFailed(false); api.getWorkload().then(setData).catch(() => setFailed(true)); };
  useEffect(fetchIt, []);

  const todayKey = todayKeyInZone();
  const projects = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of data?.tasks ?? []) m.set(t.projectId, t.projectName);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);

  if (failed) return <LoadError what="the workload" onRetry={fetchIt} />;
  if (!data) return <Loading label="Loading the workload" />;

  const grid = workloadGrid(data.tasks, data.windowStart, todayKey, projectId || undefined);
  const caps = capacityMap(data.capacity);
  const hours = hoursGrid(data.tasks, data.windowStart, todayKey, caps, projectId || undefined, data.timeOff);
  const anyHours = data.tasks.some((t) => t.effortHours !== null && t.effortHours !== undefined) || (data.capacity?.length ?? 0) > 0;
  const shown: View = view ?? (anyHours ? "hours" : "count");
  const fix = shown === "hours" ? suggestFix(hours.people, hours.weeks) : null;
  const fixKey = fix ? `${fix.task.id}:${fix.to}` : null;

  /** Set or clear one person's hours a week, at once, with Undo. */
  async function saveCapacity(person: string, next: number | null) {
    const before = data!.capacity ?? [];
    const prior = before.find((c) => c.person.trim().toLowerCase() === person.trim().toLowerCase());
    const put = (list: typeof before) => setData((d) => d && { ...d, capacity: list });
    const without = before.filter((c) => c !== prior);
    put(next === null ? without : [...without, { person, hoursPerWeek: next }]);
    try {
      await api.setCapacity(person, next);
      toast.show({
        title: next === null ? `Hours a week cleared for ${person}` : `${person}: ${fmtHours(next)} a week`,
        undo: async () => {
          put(before);
          try { await api.setCapacity(prior?.person ?? person, prior ? prior.hoursPerWeek : null); } catch { fetchIt(); }
        },
      });
    } catch {
      put(before);
      toast.show({ title: "That did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  const putOff = (next: (list: TimeOff[]) => TimeOff[]) => setData((d) => d && { ...d, timeOff: next(d.timeOff ?? []) });

  /** Record days off (or a holiday for everyone), with Undo. */
  async function addOff(person: string | null, start: string, end: string, note: string) {
    const { timeOff } = await api.addTimeOff(person, start, end, note || undefined);
    putOff((l) => [...l, timeOff].sort((a, b) => a.startDate.localeCompare(b.startDate)));
    toast.show({
      title: person ? `Time off added for ${person}` : "Holiday added for everyone",
      detail: offDates(timeOff),
      undo: async () => {
        putOff((l) => l.filter((t) => t.id !== timeOff.id));
        try { await api.deleteTimeOff(timeOff.id); } catch { fetchIt(); }
      },
    });
  }

  async function removeOff(t: TimeOff) {
    putOff((l) => l.filter((x) => x.id !== t.id));
    try {
      await api.deleteTimeOff(t.id);
      toast.show({
        title: "Time off removed",
        detail: `${t.person ?? "Everyone"}, ${offDates(t)}`,
        undo: async () => {
          try {
            const { timeOff } = await api.addTimeOff(t.person, t.startDate, t.endDate, t.note ?? undefined);
            putOff((l) => [...l, timeOff].sort((a, b) => a.startDate.localeCompare(b.startDate)));
          } catch { fetchIt(); }
        },
      });
    } catch {
      putOff((l) => [...l, t]);
      toast.show({ title: "That did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">Workload</p>
          <h1 className="nx-h1">Workload</h1>
          <p className="nx-lede">See who has room before you assign work.{shown === "hours" ? " Red means over capacity, and the words say so too." : ""}</p>
        </div>
        <div className="nx-head-tools">
        <div className="nx-seg nx-seg-sm" role="radiogroup" aria-label="Show">
          {(["hours", "count"] as View[]).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={shown === v} className="nx-seg-btn" onClick={() => setView(v)}>
              {v === "hours" ? "Hours" : "Tasks due"}
            </button>
          ))}
        </div>
        {projects.length > 1 && (
          <label className="nx-field nx-inline-field">
            <span className="nx-field-label">Project</span>
            <select className="nx-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">All projects</option>
              {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
        </div>
      </div>

      {grid.people.length === 0 && grid.noOwnerCount === 0 ? (
        <section className="nx-card nx-empty">
          <p className="nx-empty-title">No open work to show</p>
          <p>Give tasks an owner and a date, and each person's weeks show up here.</p>
          <Link to={`${NEXT_BASE}/projects`} className="nx-btn nx-btn-primary">Go to projects</Link>
        </section>
      ) : (
        <>
          {shown === "hours" && fix && fixKey !== dismissed && (
            <section className="nx-card nx-card-pad nx-fix" aria-labelledby="nx-fix-title">
              <p className="nx-eyebrow">Suggested fix</p>
              <h2 className="nx-report-h" id="nx-fix-title">{fix.owner} is over by {fmtHours(fix.over)} the week of {fix.week.label.replace(/^Week of /, "")}</h2>
              <p>Move "{fix.task.title}" ({fmtHours(fix.hours)}) to {fix.to}, who has {fmtHours(fix.toFree)} free that week. Nothing else shifts.</p>
              <div className="nx-detail-actions" style={{ borderTop: 0, paddingTop: 0 }}>
                <Link className="nx-btn nx-btn-primary" to={`${NEXT_BASE}/projects/${fix.task.projectId}/tasks/${fix.task.id}`}>Open the task to move it</Link>
                <button type="button" className="nx-btn nx-btn-outline" onClick={() => setDismissed(fixKey)}>Not now</button>
              </div>
            </section>
          )}
          {shown === "hours" && !data.tasks.some((t) => t.effortHours !== null && t.effortHours !== undefined) && (
            <p className="nx-card nx-card-pad nx-hint nx-wl-note" role="note">
              No task has hours yet. Open a task and add its hours of work, and each person's weeks fill in here.
            </p>
          )}
          <div className="nx-wl-desk">
          {shown === "hours" ? (
            <HoursTable rows={hours.people} weeks={hours.weeks} timeOff={data.timeOff} readOnly={readOnly} onSave={saveCapacity} />
          ) : (
          <div className="nx-card nx-wl" role="region" aria-label="Tasks due by person and week" tabIndex={0}>
            <table className="nx-wl-table">
              <caption className="nx-sr-only">Open tasks due for each person, by week</caption>
              <thead>
                <tr>
                  <th scope="col" className="nx-wl-person">Person</th>
                  {grid.weeks.map((w) => <th key={w.start} scope="col">{w.label}</th>)}
                  <th scope="col">Late</th>
                  <th scope="col">No date</th>
                </tr>
              </thead>
              <tbody>
                {grid.people.map((p) => {
                  return (
                    <tr key={p.owner}>
                      <th scope="row" className="nx-wl-person">
                        <span className="nx-wl-who">
                          <span className="nx-avatar nx-avatar-sm" aria-hidden="true">{initials(p.owner)}</span>
                          <span className="nx-wl-name">
                            <span className="nx-ellipsis" title={p.owner}>{p.owner}</span>
                            <span className="nx-row-sub">{p.total} open</span>
                          </span>
                        </span>
                      </th>
                      {p.weeks.map((n, i) => (
                        <td key={grid.weeks[i].start} className={`nx-wl-cell nx-load-${load(n)}`}>
                          <strong>{n}</strong><span>{n === 1 ? "task due" : "tasks due"}</span>
                        </td>
                      ))}
                      <td className={`nx-wl-cell${p.late ? " nx-load-late" : " nx-load-none"}`}><strong>{p.late}</strong><span>late</span></td>
                      <td className="nx-wl-cell nx-load-none"><strong>{p.undated}</strong><span>no date</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
          </div>
          <PhoneWeek
            view={shown}
            hours={hours.people}
            counts={grid.people}
            weeks={hours.weeks}
            timeOff={data.timeOff}
            readOnly={readOnly}
            onSave={saveCapacity}
          />

          {shown === "hours" && (
            <TimeOffCard entries={data.timeOff ?? []} people={hours.people.map((p) => p.owner).sort((a, b) => a.localeCompare(b))} readOnly={readOnly} onAdd={addOff} onRemove={removeOff} />
          )}

          <div className="nx-grid-2">
            <section className="nx-card nx-card-pad" aria-labelledby="nx-noowner">
              <h2 className="nx-report-h" id="nx-noowner">Tasks with no owner</h2>
              <p className="nx-big-number">{grid.noOwnerCount}</p>
              {shown === "hours" && hours.noOwnerHours > 0 && <p className="nx-hint">{fmtHours(hours.noOwnerHours)} of work waiting for someone.</p>}
              {grid.noOwnerCount === 0 ? (
                <p className="nx-hint">Every open task has an owner.</p>
              ) : (
                <>
                  <p className="nx-hint">These are not counted in anyone's {shown === "hours" ? "hours" : "weeks"} yet. Give each one owner.</p>
                  <ul className="nx-plain-list">
                    {grid.noOwner.map((u) => (
                      <li key={u.projectId}>
                        <Link to={`${NEXT_BASE}/projects/${u.projectId}/tasks`}>{u.projectName}</Link>
                        <span className="nx-muted">{u.count} without an owner</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
            <section className="nx-card nx-card-pad" aria-labelledby="nx-wl-how">
              <h2 className="nx-report-h" id="nx-wl-how">How this is counted</h2>
              {shown === "hours" ? (
                <p className="nx-hint">Each task's hours are spread across the weekdays it is open, from its start (or today) to its due date, against each person's hours a week. Late and undated work is totalled on its own. Tasks with no hours yet are not counted. Each weekday off, holidays included, takes a fifth off that week's hours, and no work is planned on it.</p>
              ) : (
                <p className="nx-hint">Open tasks due each week, Sunday to Saturday, for each owner. Darker means more is due. Late tasks are counted on their own.</p>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}

function HoursTable({ rows, weeks, timeOff, readOnly, onSave }: {
  rows: HoursRow[];
  weeks: Week[];
  timeOff: TimeOff[] | undefined;
  readOnly: boolean;
  onSave: (person: string, hours: number | null) => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <>
      <div className="nx-card nx-wl" role="region" aria-label="Hours planned by person and week" tabIndex={0}>
        <table className="nx-wl-table">
          <caption className="nx-sr-only">Hours planned for each person, by week, against their hours a week</caption>
          <thead>
            <tr>
              <th scope="col" className="nx-wl-person">Person</th>
              {weeks.map((w) => {
                const hol = holidaysIn(w, timeOff);
                return (
                  <th key={w.start} scope="col">
                    {w.label}
                    {hol.length > 0 && <span className="nx-wl-holiday">Holiday: {hol.map((d) => fmtDay(d, { year: false })).join(", ")}</span>}
                  </th>
                );
              })}
              <th scope="col">Late</th>
              <th scope="col">No date</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.owner}>
                <th scope="row" className="nx-wl-person">
                  <span className="nx-wl-who">
                    <span className="nx-avatar nx-avatar-sm" aria-hidden="true">{initials(p.owner)}</span>
                    <span className="nx-wl-name">
                      <span className="nx-ellipsis" title={p.owner}>{p.owner}</span>
                      {editing === p.owner ? (
                        <CapacityForm person={p.owner} current={p.capacity} onDone={() => setEditing(null)} onSave={onSave} />
                      ) : (
                        <span className="nx-row-sub">
                          {p.capacity === null ? "Hours a week not set" : `${fmtHours(p.capacity)} a week`}
                          {!readOnly && (
                            <button type="button" className="nx-linkbtn" aria-label={`${p.capacity === null ? "Set" : "Change"} hours a week for ${p.owner}`} onClick={() => setEditing(p.owner)}>
                              {p.capacity === null ? "Set" : "Change"}
                            </button>
                          )}
                        </span>
                      )}
                      {p.unestimated > 0 && <span className="nx-row-sub">{p.unestimated} {p.unestimated === 1 ? "task has" : "tasks have"} no hours yet</span>}
                    </span>
                  </span>
                </th>
                {p.weeks.map((h, i) => {
                  const f = fit(h, p.weekCapacity[i]);
                  const off = p.daysOff[i];
                  return (
                    <td key={weeks[i].start} className={`nx-wl-cell nx-fit-${f.kind}`}>
                      <strong>{f.label}</strong><span>{f.note}</span>
                      {off > 0 && <span className="nx-wl-off">{off === 1 ? "1 day off" : `${off} days off`}</span>}
                    </td>
                  );
                })}
                <td className={`nx-wl-cell${p.late ? " nx-load-late" : " nx-load-none"}`}><strong>{fmtHours(p.late)}</strong><span>late</span></td>
                <td className="nx-wl-cell nx-load-none"><strong>{fmtHours(p.undated)}</strong><span>no date</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function CapacityForm({ person, current, onSave, onDone, idSuffix = "" }: {
  person: string; current: number | null; onSave: (person: string, hours: number | null) => Promise<void>; onDone: () => void; idSuffix?: string;
}) {
  const [value, setValue] = useState(current === null ? "40" : String(current));
  const [error, setError] = useState<string | null>(null);
  const id = `nx-cap-${person.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}${idSuffix}`;
  return (
    <form className="nx-cap-form" noValidate onSubmit={(e) => {
      e.preventDefault();
      const n = Number(value.trim());
      if (!value.trim() || !Number.isFinite(n) || n < 0 || n > 168) { setError("Enter hours from 0 to 168."); return; }
      onDone();
      onSave(person, n);
    }}>
      <label className="nx-sr-only" htmlFor={id}>Hours a week for {person}</label>
      <input id={id} className="nx-input nx-input-sm" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} autoFocus />
      <span className="nx-row-sub">h a week</span>
      <button type="submit" className="nx-btn nx-btn-primary nx-btn-sm">Save</button>
      {current !== null && <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => { onDone(); onSave(person, null); }}>Clear</button>}
      <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={onDone}>Cancel</button>
      {error && <span className="nx-error" id={`${id}-err`} role="alert">{error}</span>}
    </form>
  );
}

/**
 * Phones (mockup R10): one week at a time, one card per person, instead of
 * a wide table. The same numbers as the table, in the same words.
 */
function PhoneWeek({ view, hours, counts, weeks, timeOff, readOnly, onSave }: {
  view: View;
  hours: HoursRow[];
  counts: PersonRow[];
  weeks: Week[];
  timeOff: TimeOff[] | undefined;
  readOnly: boolean;
  onSave: (person: string, hours: number | null) => Promise<void>;
}) {
  const [i, setI] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const week = weeks[i];
  return (
    <section className="nx-wl-phone" aria-labelledby="nx-wl-phone-week">
      <div className="nx-weekpick">
        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label="Previous week" disabled={i === 0} onClick={() => setI(i - 1)}>&larr;</button>
        <h2 className="nx-weekpick-label" id="nx-wl-phone-week" aria-live="polite">
          {week.label}
          {holidaysIn(week, timeOff).length > 0 && <span className="nx-wl-holiday">Holiday: {holidaysIn(week, timeOff).map((d) => fmtDay(d, { year: false })).join(", ")}</span>}
        </h2>
        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label="Next week" disabled={i === weeks.length - 1} onClick={() => setI(i + 1)}>&rarr;</button>
      </div>
      <ul className="nx-wl-cards">
        {view === "hours"
          ? hours.map((p) => {
            const h = p.weeks[i];
            const cap = p.weekCapacity[i];
            const f = fit(h, cap);
            const width = cap ? Math.min(100, Math.round((h / cap) * 100)) : h > 0 && cap === 0 ? 100 : 0;
            const off = p.daysOff[i];
            const extra = [p.late ? `${fmtHours(p.late)} late` : "", p.undated ? `${fmtHours(p.undated)} with no date` : "", p.unestimated ? `${p.unestimated} without hours` : ""].filter(Boolean);
            return (
              <li key={p.owner} className={`nx-card nx-wl-card${f.kind === "over" ? " nx-wl-card-over" : ""}`}>
                <div className="nx-wl-card-top">
                  <span className="nx-avatar nx-avatar-sm" aria-hidden="true">{initials(p.owner)}</span>
                  <span className="nx-wl-card-name nx-ellipsis" title={p.owner}>{p.owner}</span>
                  <strong className="nx-wl-card-num">{f.label}</strong>
                </div>
                {p.capacity !== null && (
                  <span className="nx-wl-meter" aria-hidden="true"><span className={`nx-wl-meter-fill nx-wl-meter-${f.kind}`} style={{ width: `${width}%` }} /></span>
                )}
                <p className={`nx-wl-card-note${f.kind === "over" ? " nx-wl-card-note-over" : ""}`}>
                  {p.capacity === null ? "Hours a week not set" : f.note}
                  {off > 0 && <span className="nx-wl-off-inline">&nbsp;· {off === 1 ? "1 day off" : `${off} days off`}</span>}
                  {!readOnly && editing !== p.owner && (
                    <button type="button" className="nx-linkbtn" aria-label={`${p.capacity === null ? "Set" : "Change"} hours a week for ${p.owner}`} onClick={() => setEditing(p.owner)}>
                      {p.capacity === null ? "Set" : "Change"}
                    </button>
                  )}
                </p>
                {editing === p.owner && <CapacityForm person={p.owner} current={p.capacity} idSuffix="-phone" onDone={() => setEditing(null)} onSave={onSave} />}
                {extra.length > 0 && <p className="nx-row-sub">Also {extra.join(" · ")}</p>}
              </li>
            );
          })
          : counts.map((p) => {
            const n = p.weeks[i];
            return (
              <li key={p.owner} className="nx-card nx-wl-card">
                <div className="nx-wl-card-top">
                  <span className="nx-avatar nx-avatar-sm" aria-hidden="true">{initials(p.owner)}</span>
                  <span className="nx-wl-card-name nx-ellipsis" title={p.owner}>{p.owner}</span>
                  <strong className="nx-wl-card-num">{n} {n === 1 ? "task due" : "tasks due"}</strong>
                </div>
                <p className={`nx-wl-card-note${p.late ? " nx-wl-card-note-over" : ""}`}>
                  {p.late ? `${p.late} late` : "Nothing late"}{p.undated ? ` · ${p.undated} with no date` : ""}
                </p>
              </li>
            );
          })}
      </ul>
    </section>
  );
}

/** "Dec 9" or "Dec 9 to Dec 11". */
function offDates(t: { startDate: string; endDate: string }): string {
  const a = fmtDay(t.startDate, { year: false });
  return t.startDate === t.endDate ? a : `${a} to ${fmtDay(t.endDate, { year: false })}`;
}

const EVERYONE = "__everyone__";

/** Days off and holidays in these four weeks: list, remove, and add. */
function TimeOffCard({ entries, people, readOnly, onAdd, onRemove }: {
  entries: TimeOff[];
  people: string[];
  readOnly: boolean;
  onAdd: (person: string | null, start: string, end: string, note: string) => Promise<void>;
  onRemove: (t: TimeOff) => Promise<void>;
}) {
  const [who, setWho] = useState(people[0] ?? EVERYONE);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The project filter can change who is listed: never submit someone not shown.
  const chosen = who === EVERYONE || people.includes(who) ? who : (people[0] ?? EVERYONE);
  return (
    <section className="nx-card nx-timeoff" aria-labelledby="nx-off-title">
      <div className="nx-card-head">
        <h2 className="nx-card-head-title" id="nx-off-title">Time off and holidays</h2>
        <span className="nx-hint" style={{ margin: 0 }}>In these four weeks</span>
      </div>
      {entries.length === 0 ? (
        <div className="nx-empty nx-empty-flat"><p className="nx-empty-title">No time off in these weeks</p><p>Add days off and holidays, and each person's hours drop for those days.</p></div>
      ) : (
        <ul className="nx-list">
          {entries.map((t) => (
            <li key={t.id} className="nx-row">
              <div className="nx-row-main">
                <p className="nx-row-title">{t.person ?? "Everyone (holiday)"}</p>
                <p className="nx-row-sub">{offDates(t)}{t.note ? ` · ${t.note}` : ""}</p>
              </div>
              {!readOnly && (
                <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Remove time off: ${t.person ?? "Everyone"}, ${offDates(t)}`} onClick={() => onRemove(t)}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form className="nx-offform" noValidate aria-label="Add time off" onSubmit={async (e) => {
          e.preventDefault();
          const last = end || start;
          if (!start) { setError("Choose the first day off."); return; }
          if (last < start) { setError("The last day off cannot be before the first."); return; }
          setError(null); setBusy(true);
          try {
            await onAdd(chosen === EVERYONE ? null : chosen, start, last, note.trim());
            setStart(""); setEnd(""); setNote("");
          } catch {
            setError("We could not add that. Try again in a moment.");
          } finally { setBusy(false); }
        }}>
          <label className="nx-field"><span className="nx-field-label">Who</span>
            <select className="nx-input" value={chosen} onChange={(e) => setWho(e.target.value)}>
              {people.map((p) => <option key={p} value={p}>{p}</option>)}
              <option value={EVERYONE}>Everyone (holiday)</option>
            </select>
          </label>
          <label className="nx-field"><span className="nx-field-label">First day off</span><input className="nx-input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label className="nx-field"><span className="nx-field-label">Last day off</span><input className="nx-input" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} /></label>
          <label className="nx-field"><span className="nx-field-label">Note (optional)</span><input className="nx-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Holiday" maxLength={200} /></label>
          <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>Add time off</button>
          <p className="nx-hint nx-offform-hint">Leave the last day empty for a single day. Weekends are not counted.</p>
          {error && <p className="nx-error" role="alert">{error}</p>}
        </form>
      )}
    </section>
  );
}
