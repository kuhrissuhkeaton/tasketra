import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ContextHelp } from "../ContextHelp";
import { api, type ProjectPeoplePayload, type Project, type RoadmapItem, type Task, type TaskTaskLink } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { dueState } from "../today";
import { STATUS_LABEL, STATUS_ORDER, STATUS_PILL, groupByPhase, longDay, stepsOf, waitCandidates } from "../tasks";
import { kindMessage } from "../people";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { ProjectTabs } from "../ProjectTabs";

type Data = { project: Project; tasks: Task[]; items: RoadmapItem[]; links: TaskTaskLink[]; people: ProjectPeoplePayload["people"] };

/**
 * Tasks with the task detail beside them (mockup U4): one owner, one date,
 * what "done" means, the steps, and what it waits on.
 */
export default function Tasks() {
  const { id = "", taskId } = useParams();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [params, setParams] = useSearchParams();
  const board = params.get("view") === "board";
  const query = params.get("q") ?? "";
  const owner = params.get("owner") ?? "";
  const statusParam = params.get("status");
  const statuses = STATUS_ORDER.filter((status) => statusParam === null || statusParam.split(",").includes(status));

  function setOption(key: string, value: string, replace = false) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace, preventScrollReset: true });
  }

  function toggleColumn(status: Task["status"]) {
    const next = STATUS_ORDER.filter((item) => (item === status) !== statuses.includes(item));
    setOption("status", next.length === STATUS_ORDER.length ? "" : next.join(",") || "none");
  }

  function clearFilters() {
    const next = new URLSearchParams(params);
    for (const key of ["q", "owner", "status"]) next.delete(key);
    setParams(next, { preventScrollReset: true });
  }
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [removing, setRemoving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const readOnly = user?.plan === "paused";
  useDocumentTitle(data ? `Tasks · ${data.project.name}` : "Tasks");

  async function load() {
    setFailed(false);
    try {
      const [{ project }, { tasks }, { items }, { links }, people] = await Promise.all([
        api.getProject(id),
        api.listTasks(id),
        api.listRoadmapItems(id).catch(() => ({ items: [] as RoadmapItem[] })),
        api.listTaskDependencies(id).catch(() => ({ links: [] as TaskTaskLink[] })),
        api.getProjectPeople(id).catch(() => null),
      ]);
      setData({ project, tasks, items, links, people: people?.people ?? [] });
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setData(null); load(); }, [id]);

  const allGroups = useMemo(() => (data ? groupByPhase(data.tasks, data.items) : []), [data]);
  const selected = data?.tasks.find((t) => t.id === taskId) ?? null;

  /** Save a change, show it at once, and offer Undo. */
  async function change(task: Task, patch: Partial<Task>, words: { title: string; detail?: string }) {
    if (!data) return false;
    const before: Partial<Task> = {};
    for (const k of Object.keys(patch) as (keyof Task)[]) (before as any)[k] = task[k];
    const apply = (p: Partial<Task>) => setData((d) => d && { ...d, tasks: d.tasks.map((t) => (t.id === task.id ? { ...t, ...p } : t)) });
    apply(patch);
    try {
      await api.updateTask(task.id, patch as any);
      toast.show({
        ...words,
        undo: async () => {
          apply(before);
          try { await api.updateTask(task.id, before as any); } catch { await load(); }
        },
      });
      return true;
    } catch {
      apply(before);
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
      return false;
    }
  }

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) { setAddError("Name the task first."); return; }
    setAddError(null);
    try {
      const { task } = await api.createTask(id, newTitle.trim());
      setNewTitle("");
      setData((d) => d && { ...d, tasks: [...d.tasks, task] });
      navigate(`${NEXT_BASE}/projects/${id}/tasks/${task.id}${search}`);
      toast.show({ title: "Task added", detail: "Give it one owner and one date." });
    } catch {
      setAddError("We could not add the task. Try again in a moment.");
    }
  }

  async function removeTask(task: Task) {
    setRemoving(true);
    try {
      await api.deleteTask(task.id);
      setData((current) => current && { ...current, tasks: current.tasks.filter((item) => item.id !== task.id) });
      navigate(`${NEXT_BASE}/projects/${id}/tasks${search}`);
      toast.show({ title: "Task moved to Deleted items" });
    } catch {
      toast.show({ title: "The task could not be moved", detail: "Try again or refresh the task list." });
    } finally {
      setRemoving(false);
    }
  }

  if (failed) return <LoadError what="the tasks" onRetry={load} />;
  if (!data) return <Loading label="Loading the tasks" />;

  const canManageTasks = data.project.can_manage === true && !readOnly && !data.project.closed_at;
  const todayISO = todayKeyInZone();
  const base = `${NEXT_BASE}/projects/${id}`;
  const ownerKey = (task: Task) => task.owner_user_id
    ? `user:${task.owner_user_id}`
    : task.owner_name?.trim() ? `name:${task.owner_name.trim()}` : "unassigned";
  const owners = new Map<string, string>();
  for (const group of allGroups) {
    for (const task of group.tasks) {
      if (ownerKey(task) !== "unassigned") owners.set(ownerKey(task), task.owner_name?.trim() || "Project member");
    }
  }
  const term = query.trim().toLowerCase();
  const groups = allGroups.map((group) => ({
    ...group,
    tasks: group.tasks.filter((task) => statuses.includes(task.status) &&
      (!owner || owner === ownerKey(task)) && task.title.toLowerCase().includes(term)),
  })).filter((group) => group.tasks.length > 0);
  const visibleTasks = groups.flatMap((group) => group.tasks);
  const hasFilters = Boolean(query || owner || statusParam !== null);

  function taskLink(task: Task) {
    return (
      <Link className="nx-row-title" to={`${base}/tasks/${task.id}${search}`}
        aria-current={task.id === taskId ? "true" : undefined} title={task.title}>{task.title}</Link>
    );
  }

  function taskSummary(task: Task) {
    const due = task.status === "done" ? null : dueState(task.due_date, todayISO);
    return <div className="nx-row-sub">{task.owner_name || "No owner yet"}{due && due.kind !== "soon" ? ` · ${due.label}` : ""}</div>;
  }

  return (
    <>
      <div className="nx-page-head">
        <div style={{ minWidth: 0 }}>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects`}>Projects</Link> / <Link to={base}>{data.project.name}</Link> / Tasks</p>
          <h1 className="nx-h1">Tasks</h1>
        </div>
        <div className="nx-help-actions">
          <ContextHelp key={selected?.id ?? "tasks"} questionId="missing-task" context={selected && !selected.owner_user_id && !selected.owner_name?.trim() ? "This task has no owner yet." : undefined} />
          <Link to={`${base}/timeline`} className="nx-btn nx-btn-outline">See the timeline</Link>
        </div>
      </div>
      <ProjectTabs projectId={id} />

      <div className="nx-toolbar nx-task-toolbar">
        <div className="nx-seg" role="group" aria-label="Task view">
          <button type="button" className="nx-seg-btn" aria-pressed={!board} onClick={() => setOption("view", "")}>List</button>
          <button type="button" className="nx-seg-btn" aria-pressed={board} onClick={() => setOption("view", "board")}>Board</button>
        </div>
        <label className="nx-task-filter">
          <span className="nx-sr-only">Search tasks</span>
          <input type="search" className="nx-input" placeholder="Search tasks" value={query}
            onChange={(e) => setOption("q", e.target.value, true)} />
        </label>
        <label className="nx-task-filter">
          <span className="nx-sr-only">Filter by owner</span>
          <select className="nx-input" value={owner} onChange={(e) => setOption("owner", e.target.value)}>
            <option value="">All owners</option>
            <option value="unassigned">Unassigned</option>
            {owner && owner !== "unassigned" && !owners.has(owner) && <option value={owner}>Previous owner</option>}
            {[...owners].sort((a, b) => a[1].localeCompare(b[1])).map(([key, name]) =>
              <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <details className="nx-task-columns">
          <summary className="nx-btn nx-btn-outline">{board ? "Columns" : "Status"}</summary>
          <div className="nx-card nx-task-column-options" role="group" aria-label="Task statuses">
            {STATUS_ORDER.map((status) => (
              <label key={status} className="nx-check-row">
                <input type="checkbox" checked={statuses.includes(status)} onChange={() => toggleColumn(status)} />
                {STATUS_LABEL[status]}
              </label>
            ))}
          </div>
        </details>
        {hasFilters && <button className="nx-btn nx-btn-outline" type="button" onClick={clearFilters}>Clear filters</button>}
      </div>

      <div className={`nx-master${selected ? " nx-master-open" : ""}`}>
        <div className="nx-master-list">
          {!readOnly && (
            <form className="nx-card nx-quickadd" onSubmit={addTask} noValidate>
              <label className="nx-sr-only" htmlFor="nx-new-task">New task</label>
              <input id="nx-new-task" className="nx-input" placeholder="Add a task" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} maxLength={300} />
              <button type="submit" className="nx-btn nx-btn-primary">Add</button>
              {addError && <p className="nx-error" role="alert" style={{ flexBasis: "100%", margin: 0 }}>{addError}</p>}
            </form>
          )}
          {allGroups.length === 0 ? (
            <section className="nx-card nx-empty">
              <p className="nx-empty-title">No tasks yet</p>
              {!readOnly && <p>A rough list is enough to start. Add the first one above.</p>}
            </section>
          ) : visibleTasks.length === 0 && (
            <p className="nx-card nx-empty" role="status">
              {statuses.length === 0 ? "Select a status to show tasks." : "No tasks match these filters."}
            </p>
          )}
          {board && allGroups.length > 0 && statuses.length > 0 && (
            <div className="nx-task-board" aria-label="Task board" role="region">
              {statuses.map((status) => {
                const tasks = visibleTasks.filter((task) => task.status === status);
                return (
                  <section key={status} className="nx-task-lane" aria-labelledby={`nx-lane-${status}`}>
                    <h2 className="nx-card-title" id={`nx-lane-${status}`}>
                      <span className={`nx-pill nx-pill-${STATUS_PILL[status]}`}>{STATUS_LABEL[status]}</span>
                      <span className="nx-hint">{tasks.length}</span>
                    </h2>
                    {tasks.length === 0 ? <p className="nx-hint">No tasks</p> : (
                      <ul className="nx-task-cards">
                        {tasks.map((task) => (
                          <li key={task.id} className={`nx-task-card${task.id === taskId ? " nx-row-on" : ""}`}>
                            {taskLink(task)}
                            {taskSummary(task)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}
          {!board && groups.map((group) => (
            <section key={group.id} className="nx-card" style={{ overflow: "hidden" }} aria-labelledby={`nx-g-${group.id}`}>
              <h2 className="nx-card-title" id={`nx-g-${group.id}`}>{group.title}</h2>
              <ul className="nx-list">
                {group.tasks.map((task) => (
                  <li key={task.id} className={`nx-row${task.id === taskId ? " nx-row-on" : ""}`}>
                    <div className="nx-row-main">
                      {taskLink(task)}
                      {taskSummary(task)}
                    </div>
                    <span className={`nx-pill nx-pill-${STATUS_PILL[task.status]}`}>{STATUS_LABEL[task.status]}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {selected && (
          <TaskDetail
            key={selected.id}
            task={selected}
            data={data}
            readOnly={readOnly || Boolean(data.project.closed_at)}
            base={base}
            onChange={change}
            onRemove={canManageTasks ? () => removeTask(selected) : undefined}
            removing={removing}
            onAddStep={canManageTasks && !selected.parent_task_id ? async (title) => {
              const { task } = await api.createTask(id, title, undefined, undefined, selected.id);
              setData((current) => current && { ...current, tasks: [...current.tasks, task] });
            } : undefined}
            canRename={canManageTasks}
            canPlan={canManageTasks}
            onLinks={(fn) => setData((d) => d && { ...d, links: fn(d.links) })}
          />
        )}
      </div>
    </>
  );
}

function TaskDetail({ task, data, readOnly, base, onChange, canPlan, onLinks, onRemove, removing, onAddStep, canRename }: {
  task: Task;
  data: Data;
  readOnly: boolean;
  base: string;
  onChange: (task: Task, patch: Partial<Task>, words: { title: string; detail?: string }) => Promise<boolean>;
  canPlan: boolean;
  onRemove?: () => Promise<void>;
  onAddStep?: (title: string) => Promise<void>;
  removing: boolean;
  canRename: boolean;
  onLinks: (fn: (links: TaskTaskLink[]) => TaskTaskLink[]) => void;
}) {
  const { search } = useLocation();
  const [doneMeans, setDoneMeans] = useState(task.description ?? "");
  // A typed-in owner who is not a member ("Someone else").
  const [otherMode, setOtherMode] = useState(!task.owner_user_id && !!task.owner_name);
  const [otherName, setOtherName] = useState(!task.owner_user_id ? task.owner_name ?? "" : "");
  const [showMore, setShowMore] = useState(false);
  const [stepTitle, setStepTitle] = useState("");
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [addingStep, setAddingStep] = useState(false);
  const [stepError, setStepError] = useState(false);
  const [movingPhase, setMovingPhase] = useState(false);
  const phases = data.items.filter((i) => i.type === "phase");
  const phase = phases.find((i) => i.id === task.roadmap_item_id);
  const steps = stepsOf(data.tasks, task.id);
  const people = data.people.filter((p) => p.userId);
  const ownerValue = otherMode ? "other" : task.owner_user_id ? `u:${task.owner_user_id}` : "";

  function pickOwner(value: string) {
    if (value === "other") { setOtherMode(true); return; }
    setOtherMode(false);
    if (value === "") return onChange(task, { owner_user_id: null, owner_name: null }, { title: "Owner removed" });
    const person = people.find((p) => `u:${p.userId}` === value);
    if (person) return onChange(task, { owner_user_id: person.userId, owner_name: person.name }, { title: `Task moved to ${person.name}` });
  }

  return (
    <article className="nx-card nx-card-pad nx-detail" aria-labelledby="nx-task-title">
      <div className="nx-detail-top">
        <p className="nx-crumb">{phase ? `${phase.title} / ` : ""}Task</p>
        <Link to={`${base}/tasks${search}`} className="nx-link-muted">Close</Link>
      </div>
      <div>
        <h2 className="nx-detail-title" id="nx-task-title">{task.title}</h2>
        {canRename && titleDraft === null && (
          <button type="button" className="nx-btn nx-btn-outline" style={{ marginTop: 10 }} onClick={() => setTitleDraft(task.title)}>
            Rename task
          </button>
        )}
        {canRename && titleDraft !== null && (
          <form className="nx-inline" onSubmit={async (e) => {
            e.preventDefault();
            const title = titleDraft.trim();
            if (!title || title === task.title || renaming) return;
            setRenaming(true);
            try {
              if (await onChange(task, { title }, { title: "Task renamed" })) setTitleDraft(null);
            } finally {
              setRenaming(false);
            }
          }}>
            <label className="nx-sr-only" htmlFor="nx-rename-task">Task name</label>
            <input id="nx-rename-task" className="nx-input" style={{ minWidth: 0 }} autoFocus maxLength={300}
              value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} disabled={renaming} />
            <button type="submit" className="nx-btn nx-btn-primary" disabled={renaming || !titleDraft.trim() || titleDraft.trim() === task.title}>
              {renaming ? "Saving..." : "Save name"}
            </button>
            <button type="button" className="nx-btn nx-btn-outline" disabled={renaming} onClick={() => setTitleDraft(null)}>Cancel</button>
          </form>
        )}
      </div>

      {!task.parent_task_id && (
        <div className="nx-field">
          <label className="nx-field-label" htmlFor="nx-task-phase">Phase</label>
          <select id="nx-task-phase" className="nx-input" value={phase?.id ?? ""} disabled={!canPlan || movingPhase || phases.length === 0}
            onChange={async (e) => {
              const phaseId = e.target.value || null;
              const name = phases.find((item) => item.id === phaseId)?.title;
              setMovingPhase(true);
              try {
                await onChange(task, { roadmap_item_id: phaseId }, { title: name ? `Task moved to ${name}` : "Task removed from its phase" });
              } finally {
                setMovingPhase(false);
              }
            }}>
            <option value="">No phase</option>
            {phases.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
          {canPlan && phases.length === 0 && (
            <p className="nx-hint">Add a phase under <Link to={`${base}/timeline`}>Timeline</Link> to group this task.</p>
          )}
        </div>
      )}

      <div className="nx-seg" role="radiogroup" aria-label="Status">
        {STATUS_ORDER.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={task.status === s}
            className="nx-seg-btn"
            disabled={readOnly}
            onClick={() => task.status !== s && onChange(task, { status: s }, { title: s === "done" ? "Marked done" : `Status set to ${STATUS_LABEL[s]}` })}
          >
            {STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      {(steps.length > 0 || onAddStep) && (
        <div className="nx-field">
          <p className="nx-field-label">Steps</p>
          {steps.length > 0 && onAddStep && <p className="nx-hint">{steps.filter((step) => step.status === "done").length} of {steps.length} done</p>}
          {steps.length > 0 && <ul className="nx-list nx-mini-list">
            {steps.map((s) => (
              <li key={s.id}>
                <label className="nx-check-row">
                  <input
                    type="checkbox"
                    checked={s.status === "done"}
                    disabled={readOnly}
                    onChange={() => onChange(s, { status: s.status === "done" ? "not_started" : "done" }, { title: s.status === "done" ? "Step reopened" : "Step done" })}
                  />
                  {s.title}
                </label>
              </li>
            ))}
          </ul>}
          {onAddStep && (
            <form className="nx-inline" onSubmit={async (e) => {
              e.preventDefault();
              if (!stepTitle.trim() || addingStep) return;
              setAddingStep(true);
              setStepError(false);
              try {
                await onAddStep(stepTitle.trim());
                setStepTitle("");
              } catch {
                setStepError(true);
              } finally {
                setAddingStep(false);
              }
            }}>
              <label className="nx-sr-only" htmlFor="nx-step-title">New step</label>
              <input id="nx-step-title" className="nx-input" style={{ minWidth: 0 }} placeholder="Add a step"
                value={stepTitle} onChange={(e) => setStepTitle(e.target.value)} maxLength={300} disabled={addingStep} />
              <button type="submit" className="nx-btn nx-btn-outline" disabled={addingStep || !stepTitle.trim()}>Add step</button>
            </form>
          )}
          {stepError && <p className="nx-error" role="alert">The step could not be added. Try again.</p>}
        </div>
      )}

      <div className="nx-field">
        <label className="nx-field-label" htmlFor="nx-owner">Who is doing it</label>
        <select id="nx-owner" className="nx-input" value={ownerValue} disabled={readOnly} onChange={(e) => pickOwner(e.target.value)}>
          <option value="">No one yet</option>
          {people.map((p) => <option key={p.key} value={`u:${p.userId}`}>{p.name}</option>)}
          <option value="other">Someone else...</option>
        </select>
        {otherMode && !readOnly && (
          <form
            className="nx-inline"
            onSubmit={(e) => {
              e.preventDefault();
              const name = otherName.trim();
              if (name && name !== task.owner_name) onChange(task, { owner_user_id: null, owner_name: name }, { title: `Task moved to ${name}` });
            }}
          >
            <label className="nx-sr-only" htmlFor="nx-owner-name">Owner's name</label>
            <input id="nx-owner-name" className="nx-input" placeholder="Their name" value={otherName} onChange={(e) => setOtherName(e.target.value)} maxLength={200} />
            <button type="submit" className="nx-btn nx-btn-outline">Save</button>
          </form>
        )}
        {!task.owner_name && <p className="nx-hint">Every task needs one owner.</p>}
      </div>

      <div className="nx-field">
        <label className="nx-field-label" htmlFor="nx-due">Due</label>
        <input
          id="nx-due"
          type="date"
          className="nx-input"
          value={task.due_date?.slice(0, 10) ?? ""}
          disabled={readOnly}
          onChange={(e) => onChange(task, { due_date: e.target.value || null }, { title: e.target.value ? `Due ${longDay(e.target.value)}` : "Due date removed" })}
        />
        {task.due_date ? <p className="nx-hint">{longDay(task.due_date)}</p> : <p className="nx-hint">Every task needs one date.</p>}
      </div>

      <EffortField task={task} readOnly={readOnly} onChange={onChange} />

      <WaitsOn task={task} data={data} base={base} canPlan={canPlan} onLinks={onLinks} />

      <div className="nx-field">
        <label className="nx-field-label" htmlFor="nx-done-means">Done means</label>
        <textarea
          id="nx-done-means"
          className="nx-input"
          rows={3}
          value={doneMeans}
          disabled={readOnly}
          placeholder="What will be true when this is finished?"
          onChange={(e) => setDoneMeans(e.target.value)}
          onBlur={() => { if ((doneMeans || null) !== (task.description || null)) onChange(task, { description: doneMeans || null }, { title: "Saved", detail: "Your changes are in." }); }}
        />
      </div>

      <button type="button" className="nx-more" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
        {showMore ? "Fewer fields" : "More fields: priority and start date"}
      </button>
      {showMore && (
        <div className="nx-more-body">
          <div className="nx-field">
            <label className="nx-field-label" htmlFor="nx-priority">Priority</label>
            <select id="nx-priority" className="nx-input" value={task.priority ?? ""} disabled={readOnly}
              onChange={(e) => onChange(task, { priority: (e.target.value || null) as Task["priority"] }, { title: "Priority saved" })}>
              <option value="">Not set</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
          <div className="nx-field">
            <label className="nx-field-label" htmlFor="nx-start">Start</label>
            <input id="nx-start" type="date" className="nx-input" value={task.start_date?.slice(0, 10) ?? ""} disabled={readOnly}
              onChange={(e) => onChange(task, { start_date: e.target.value || null }, { title: "Start date saved" })} />
          </div>
        </div>
      )}

      {!readOnly && task.status !== "done" && (
        <div className="nx-detail-actions">
          <button type="button" className="nx-btn nx-btn-primary" onClick={() => onChange(task, { status: "done" }, { title: "Marked done" })}>Mark done</button>
        </div>
      )}
      {onRemove && steps.length === 0 && (
        <button type="button" className="nx-more" disabled={removing} onClick={onRemove}>
          {removing ? "Moving..." : "Move to Deleted items"}
        </button>
      )}
      <p className="nx-older-link">
        <Link to={`${NEXT_BASE}/projects/${data.project.id}#nx-files`}>Project files</Link>
        <span className="nx-muted">Files belong to the whole project and live on its Home.</span>
      </p>
      {readOnly && <p className="nx-hint">Your account is paused, so this task is view only.</p>}
    </article>
  );
}

/** Hours of work: a best guess, saved when you leave the field. Empty means not estimated (never zero). */
function EffortField({ task, readOnly, onChange }: {
  task: Task;
  readOnly: boolean;
  onChange: (task: Task, patch: Partial<Task>, words: { title: string; detail?: string }) => Promise<unknown>;
}) {
  const stored = task.effort_hours ?? null;
  const [value, setValue] = useState(stored === null ? "" : String(stored));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setValue(stored === null ? "" : String(stored)); setError(null); }, [task.id, stored]);

  function commit() {
    const text = value.trim();
    const next = text === "" ? null : Number(text);
    if (next !== null && (!Number.isFinite(next) || next < 0 || next > 1000)) {
      setError("Enter hours as a number from 0 to 1000, or leave it empty.");
      return;
    }
    setError(null);
    if (next === stored) return;
    onChange(task, { effort_hours: next }, { title: next === null ? "Hours removed" : `${next} ${next === 1 ? "hour" : "hours"} of work saved` });
  }

  return (
    <div className="nx-field">
      <label className="nx-field-label" htmlFor="nx-effort">Hours of work</label>
      <input
        id="nx-effort"
        className="nx-input nx-input-hours"
        inputMode="decimal"
        value={value}
        disabled={readOnly}
        placeholder="Not estimated"
        aria-invalid={!!error}
        aria-describedby="nx-effort-hint"
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
      />
      {error ? <p className="nx-error" role="alert" id="nx-effort-hint">{error}</p> : <p className="nx-hint" id="nx-effort-hint">Your best guess. Workload adds these up for each person, week by week.</p>}
    </div>
  );
}

/** What this task waits on, and what waits on it. Managers add and remove links. */
function WaitsOn({ task, data, base, canPlan, onLinks }: {
  task: Task;
  data: Data;
  base: string;
  canPlan: boolean;
  onLinks: (fn: (links: TaskTaskLink[]) => TaskTaskLink[]) => void;
}) {
  const toast = useToast();
  const { search } = useLocation();
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const taskById = new Map(data.tasks.map((t) => [t.id, t]));
  const waitsOn = data.links.filter((l) => l.task_id === task.id);
  const neededBy = data.links.filter((l) => l.depends_on_task_id === task.id);
  const options = waitCandidates(data.tasks, data.links, task.id);
  if (!canPlan && waitsOn.length === 0 && neededBy.length === 0) return null;

  async function add(dependsOn: string, quiet = false) {
    setBusy(true);
    try {
      const { link } = await api.addTaskDependency(data.project.id, task.id, dependsOn);
      onLinks((ls) => (ls.some((l) => l.id === link.id) ? ls : [...ls, link]));
      setPick("");
      if (!quiet) {
        toast.show({
          title: `Now waits on "${link.depends_on_title}"`,
          detail: "The timeline and critical path use this.",
          undo: () => remove(link, true),
        });
      }
    } catch (e) {
      toast.show({ title: "That link did not save", detail: kindMessage(e, "Nothing changed. Try again in a moment.") });
    } finally {
      setBusy(false);
    }
  }

  async function remove(link: TaskTaskLink, quiet = false) {
    try {
      await api.removeTaskDependency(link.id);
      onLinks((ls) => ls.filter((l) => l.id !== link.id));
      if (!quiet) {
        toast.show({ title: `No longer waits on "${link.depends_on_title}"`, undo: () => add(link.depends_on_task_id, true) });
      }
    } catch (e) {
      toast.show({ title: "Nothing was changed", detail: kindMessage(e, "Try again in a moment.") });
    }
  }

  const pill = (id: string) => {
    const t = taskById.get(id);
    return t ? <span className={`nx-pill nx-pill-${STATUS_PILL[t.status]}`}>{STATUS_LABEL[t.status]}</span> : null;
  };

  return (
    <div className="nx-field nx-waits">
      <p className="nx-field-label" id="nx-waits-label">Waits on</p>
      {waitsOn.length > 0 ? (
        <ul className="nx-list nx-mini-list" aria-labelledby="nx-waits-label">
          {waitsOn.map((l) => (
            <li key={l.id}>
              <Link to={`${base}/tasks/${l.depends_on_task_id}${search}`}>{taskById.get(l.depends_on_task_id)?.title ?? l.depends_on_title}</Link>
              {pill(l.depends_on_task_id)}
              {canPlan && (
                <button type="button" className="nx-more" onClick={() => remove(l)} aria-label={`Stop waiting on ${taskById.get(l.depends_on_task_id)?.title ?? l.depends_on_title}`}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="nx-hint">Nothing. It can start any time.</p>
      )}
      {canPlan && options.length > 0 && (
        <form className="nx-inline" onSubmit={(e) => { e.preventDefault(); if (pick && !busy) add(pick); }}>
          <label className="nx-sr-only" htmlFor="nx-waits-pick">A task this waits on</label>
          <select id="nx-waits-pick" className="nx-input" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose a task it waits on</option>
            {options.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
          <button type="submit" className="nx-btn nx-btn-outline" disabled={!pick || busy}>Add</button>
        </form>
      )}
      {canPlan && <p className="nx-hint">It can't start until these are done. Tasks that would make a loop are left out.</p>}
      {neededBy.length > 0 && (
        <>
          <p className="nx-field-label nx-waits-sub" id="nx-needed-label">Waiting for this</p>
          <ul className="nx-list nx-mini-list" aria-labelledby="nx-needed-label">
            {neededBy.map((l) => (
              <li key={l.id}>
                <Link to={`${base}/tasks/${l.task_id}${search}`}>{taskById.get(l.task_id)?.title ?? l.task_title}</Link>
                {pill(l.task_id)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
