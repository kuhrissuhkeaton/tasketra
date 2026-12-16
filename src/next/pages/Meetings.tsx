import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type Decision, type Meeting, type MeetingActionItem, type Project, type ProjectPeoplePayload } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import {
  MEETING_TYPES, MEETING_TYPE_LABEL, actionsInNotes, actionsOf, actionsToSend, actionsWord, decisionWords, decisionsAt, decisionsInNotes,
  meetingAsText, meetingSub, meetingsHeadline,
} from "../meetings";
import { openDecisions } from "../risks";
import { kindMessage } from "../people";

type Person = ProjectPeoplePayload["people"][number];
const meetingTaskPreview = api as typeof api & {
  createMeetingTask?: (projectId: string, meetingId: string, actionId: string, ownerName: string | null, ownerId: string | null, dueDate: string | null) => Promise<{ task_id: string }>;
  undoMeetingTask?: (meetingId: string, actionId: string, taskId: string) => Promise<unknown>;
};
const isPreview = import.meta.env.VITE_HOME_PREVIEW === "1";
type Data = { project: Project; meetings: Meeting[]; people: Person[]; decisions: Decision[] };

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `a${Date.now()}${Math.random().toString(36).slice(2)}`);

/** Meetings (mockup R30): notes, decisions and actions, with actions turned into tasks. */
export default function Meetings() {
  const { id = "", meetingId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const readOnly = user?.plan === "paused";
  useDocumentTitle(data ? `Meetings · ${data.project.name}` : "Meetings");

  async function load() {
    setFailed(false);
    try {
      const [{ project }, { meetings }, people, decisions] = await Promise.all([
        api.getProject(id),
        api.listMeetings(id),
        api.getProjectPeople(id).catch(() => null),
        api.listDecisions(id).then((r) => r.decisions).catch(() => [] as Decision[]),
      ]);
      setData({ project, meetings, people: people?.people ?? [], decisions });
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setData(null); load(); }, [id]);

  if (failed) return <LoadError what="the meetings" onRetry={load} />;
  if (!data) return <Loading label="Loading the meetings" />;

  const base = `${NEXT_BASE}/projects/${id}`;
  const selected = data.meetings.find((m) => m.id === meetingId) ?? null;

  /** Decisions change on the server (recorded, settled, undone): fetch them again. */
  async function reloadDecisions() {
    try {
      const { decisions } = await api.listDecisions(id);
      setData((d) => d && { ...d, decisions });
    } catch {
      // The meeting still works; the list catches up on the next load.
    }
  }

  function putMeeting(m: Meeting) {
    setData((d) => d && { ...d, meetings: d.meetings.map((x) => (x.id === m.id ? m : x)) });
  }

  async function removeMeeting(m: Meeting) {
    setData((d) => d && { ...d, meetings: d.meetings.filter((x) => x.id !== m.id) });
    navigate(`${base}/meetings`);
    try {
      await api.deleteMeeting(m.id);
      toast.show({
        title: "Meeting deleted",
        detail: m.title,
        undo: async () => {
          try { await api.restoreMeeting(m.id); } finally { await load(); }
        },
      });
    } catch {
      await load();
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects`}>Projects</Link> / <Link to={base}>{data.project.name}</Link> / Meetings</p>
          <h1 className="nx-h1">Meetings</h1>
          <p className="nx-lede">{meetingsHeadline(data.meetings)}</p>
        </div>
      </div>
      <ProjectTabs projectId={id} />

      <div className={`nx-master${selected ? " nx-master-open" : ""}`}>
        <div className="nx-master-list">
          {!readOnly && (
            <LogMeeting
              projectId={id}
              onAdded={(m) => {
                setData((d) => d && { ...d, meetings: [m, ...d.meetings] });
                navigate(`${base}/meetings/${m.id}`);
                toast.show({ title: "Meeting added", detail: "Add the notes, then the actions that came out of it." });
              }}
            />
          )}
          {data.meetings.length === 0 ? (
            <section className="nx-card nx-empty">
              <p className="nx-empty-title">No meetings yet</p>
              <p>Log a meeting to keep its notes, decisions and actions in one place.</p>
            </section>
          ) : (
            <section className="nx-card" style={{ overflow: "hidden" }} aria-labelledby="nx-meet-list">
              <h2 className="nx-card-title" id="nx-meet-list">All meetings <span className="nx-count">{data.meetings.length}</span></h2>
              <ul className="nx-list">
                {data.meetings.map((m) => {
                  const word = actionsWord(m);
                  return (
                    <li key={m.id} className={`nx-row${m.id === meetingId ? " nx-row-on" : ""}`}>
                      <div className="nx-row-main">
                        <Link className="nx-row-title" to={`${base}/meetings/${m.id}`} aria-current={m.id === meetingId ? "true" : undefined} title={m.title}>{m.title}</Link>
                        <div className="nx-row-sub">{meetingSub(m)}</div>
                      </div>
                      {word && <span className={`nx-pill nx-pill-${word.kind}`}>{word.text}</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        {selected && (
          <MeetingDetail
            key={selected.id}
            meeting={selected}
            data={data}
            base={base}
            readOnly={readOnly}
            onSaved={putMeeting}
            onDelete={removeMeeting}
            onReload={load}
            onDecisionsChanged={reloadDecisions}
          />
        )}
      </div>
    </>
  );
}

function LogMeeting({ projectId, onAdded }: { projectId: string; onAdded: (m: Meeting) => void }) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<Meeting["meeting_type"]>("status");
  const [date, setDate] = useState(todayKeyInZone());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) { setError("Name the meeting first."); return; }
    setError(null);
    setBusy(true);
    try {
      const { meeting } = await api.createMeeting(projectId, title.trim(), type, date || undefined);
      setTitle("");
      onAdded({ ...meeting, action_items: actionsOf(meeting) });
    } catch {
      setError("We could not add the meeting. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="nx-card nx-card-pad nx-meet-log" onSubmit={submit} noValidate aria-labelledby="nx-meet-log-title">
      <h2 className="nx-eyebrow" id="nx-meet-log-title">Log a meeting</h2>
      <div className="nx-meet-log-grid">
        <label className="nx-field">
          <span className="nx-field-label">Name</span>
          <input className="nx-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Steering committee" maxLength={200} />
        </label>
        <label className="nx-field">
          <span className="nx-field-label">Kind</span>
          <select className="nx-input" value={type} onChange={(e) => setType(e.target.value as Meeting["meeting_type"])}>
            {MEETING_TYPES.map((t) => <option key={t} value={t}>{MEETING_TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label className="nx-field">
          <span className="nx-field-label">Date</span>
          <input className="nx-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>Add meeting</button>
      </div>
      {error && <p className="nx-error" role="alert">{error}</p>}
    </form>
  );
}

type ActionPick = { on: boolean; owner: string; due: string };

function MeetingDetail({ meeting, data, base, readOnly, onSaved, onDelete, onReload, onDecisionsChanged }: {
  meeting: Meeting;
  data: Data;
  base: string;
  readOnly: boolean;
  onSaved: (m: Meeting) => void;
  onDelete: (m: Meeting) => void;
  onReload: () => Promise<void>;
  onDecisionsChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [title, setTitle] = useState(meeting.title);
  const [type, setType] = useState(meeting.meeting_type);
  const [date, setDate] = useState(meeting.meeting_date?.slice(0, 10) ?? "");
  const [attendees, setAttendees] = useState(meeting.attendees ?? "");
  const [notes, setNotes] = useState(meeting.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [newAction, setNewAction] = useState("");
  const [picks, setPicks] = useState<Record<string, ActionPick>>({});
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const actions = actionsOf(meeting);
  const found = actionsInNotes(meeting.notes, actions);
  const sendable = actionsToSend(meeting);
  const people = data.people.filter((p) => p.userId);
  const pickOf = (a: MeetingActionItem): ActionPick => picks[a.id] ?? { on: true, owner: "", due: "" };
  const chosen = sendable.filter((a) => pickOf(a).on);
  const dirty =
    title.trim() !== meeting.title ||
    type !== meeting.meeting_type ||
    date !== (meeting.meeting_date?.slice(0, 10) ?? "") ||
    attendees !== (meeting.attendees ?? "") ||
    notes !== (meeting.notes ?? "");

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) { toast.show({ title: "The meeting needs a name" }); return; }
    setSaving(true);
    try {
      const { meeting: m } = await api.updateMeeting(meeting.id, {
        title: title.trim(), meeting_type: type, meeting_date: date || null, attendees: attendees.trim() || null, notes: notes.trim() ? notes : null,
      });
      onSaved({ ...m, action_items: actionsOf(m) });
      toast.show({ title: "Meeting saved" });
    } catch {
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
    } finally {
      setSaving(false);
    }
  }

  /** Save a new action list, show it at once, and put it back if it fails. */
  async function saveActions(next: MeetingActionItem[], words?: { title: string; detail?: string; undo?: boolean }) {
    const before = actions;
    onSaved({ ...meeting, action_items: next });
    try {
      await api.updateMeeting(meeting.id, { action_items: next });
      if (words) {
        toast.show({
          title: words.title,
          detail: words.detail,
          undo: words.undo
            ? async () => {
                onSaved({ ...meeting, action_items: before });
                try { await api.updateMeeting(meeting.id, { action_items: before }); } catch { await onReload(); }
              }
            : undefined,
        });
      }
    } catch {
      onSaved({ ...meeting, action_items: before });
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  function addAction(e: React.FormEvent) {
    e.preventDefault();
    const text = newAction.trim();
    if (!text) return;
    setNewAction("");
    saveActions([...actions, { id: newId(), text: text.slice(0, 300), done: false }]);
  }

  function addFound() {
    const added = found.map((text) => ({ id: newId(), text, done: false }));
    saveActions([...actions, ...added], { title: `${added.length} ${added.length === 1 ? "action" : "actions"} added from your notes`, undo: true });
  }

  function toggle(a: MeetingActionItem) {
    saveActions(actions.map((x) => (x.id === a.id ? { ...x, done: !x.done } : x)), { title: a.done ? "Marked not done" : "Marked done", detail: a.text, undo: true });
  }

  function removeAction(a: MeetingActionItem) {
    saveActions(actions.filter((x) => x.id !== a.id), { title: "Action removed", detail: a.text, undo: true });
  }

  function setPick(a: MeetingActionItem, patch: Partial<ActionPick>) {
    setPicks((p) => ({ ...p, [a.id]: { ...pickOf(a), ...patch } }));
  }

  async function createTasks() {
    if (chosen.length === 0) return;
    setCreating(true);
    const made = new Map<string, string>(); // action id -> task id
    for (const a of chosen) {
      const pick = pickOf(a);
      const person = people.find((p) => `u:${p.userId}` === pick.owner);
      try {
        if (isPreview && meetingTaskPreview.createMeetingTask) {
          const { task_id } = await meetingTaskPreview.createMeetingTask(data.project.id, meeting.id, a.id, person?.name ?? null, person?.userId ?? null, pick.due || null);
          made.set(a.id, task_id);
          continue;
        }
        const { task } = await api.createTask(
          data.project.id, a.text, person?.name, pick.due || undefined,
          undefined, undefined, undefined, undefined, undefined, undefined,
          person ? person.userId : undefined,
        );
        made.set(a.id, task.id);
      } catch {
        // Keep going: the rest can still be created.
      }
    }
    setCreating(false);
    if (made.size === 0) {
      toast.show({ title: "The tasks were not created", detail: "Nothing was lost. Try again in a moment." });
      return;
    }
    const before = actions;
    const next = actions.map((a) => (made.has(a.id) ? { ...a, taskId: made.get(a.id) } : a));
    onSaved({ ...meeting, action_items: next });
    try {
      if (isPreview) await onReload();
      else await api.updateMeeting(meeting.id, { action_items: next });
    } catch {
      await onReload();
    }
    const missed = chosen.length - made.size;
    toast.show({
      title: missed === 0 ? `${made.size} ${made.size === 1 ? "task" : "tasks"} created` : `${made.size} of ${chosen.length} tasks created`,
      detail: missed === 0 ? "They are on the Tasks list with their owners and dates." : "The rest did not save. Try those again in a moment.",
      undo: async () => {
        onSaved({ ...meeting, action_items: before });
        try {
          const undoPreviewTask = meetingTaskPreview.undoMeetingTask;
          if (isPreview && undoPreviewTask) {
            await Promise.all([...made].map(([actionId, taskId]) => undoPreviewTask(meeting.id, actionId, taskId)));
            await onReload();
          } else {
            await Promise.all([...made.values()].map((t) => api.deleteTask(t)));
            await api.updateMeeting(meeting.id, { action_items: before });
          }
        } catch {
          await onReload();
        }
      },
    });
  }

  async function copyNotes() {
    try {
      await navigator.clipboard.writeText(meetingAsText(meeting, data.project.name, data.decisions));
      toast.show({ title: "Notes copied", detail: "Paste them into an email to the people who came." });
    } catch {
      toast.show({ title: "We could not copy the notes", detail: "Select the notes and copy them yourself." });
    }
  }

  return (
    <article className="nx-card nx-card-pad nx-detail" aria-labelledby="nx-meet-title">
      <div className="nx-detail-top">
        <p className="nx-crumb">{meetingSub(meeting)}</p>
        <Link to={`${base}/meetings`} className="nx-link-muted">Close</Link>
      </div>
      <h2 className="nx-detail-title" id="nx-meet-title">{meeting.title}</h2>

      <MeetingDecisions meeting={meeting} data={data} base={base} readOnly={readOnly} onChanged={onDecisionsChanged} />

      {/* Actions: what the meeting leaves behind (mockup R30). */}
      <section aria-labelledby="nx-meet-actions" className="nx-meet-section">
        <h3 className="nx-eyebrow" id="nx-meet-actions">Actions</h3>
        {found.length > 0 && !readOnly && (
          <div className="nx-meet-found" role="status">
            <p><b>{found.length} {found.length === 1 ? "action" : "actions"} found in your notes.</b> {found.slice(0, 3).join("; ")}{found.length > 3 ? "; …" : ""}</p>
            <button type="button" className="nx-btn nx-btn-outline" onClick={addFound}>Add {found.length === 1 ? "it" : "them"}</button>
          </div>
        )}
        {actions.length === 0 ? (
          <p className="nx-muted">No actions yet. Add each thing someone agreed to do.</p>
        ) : (
          <ul className="nx-meet-actions">
            {actions.map((a) => (
              <li key={a.id} className={`nx-meet-action${a.done ? " nx-meet-action-done" : ""}`}>
                <label className="nx-meet-check">
                  <input type="checkbox" checked={a.done} disabled={readOnly} onChange={() => toggle(a)} />
                  <span>{a.text}</span>
                </label>
                {a.taskId ? (
                  <Link className="nx-pill nx-pill-ok" to={`${base}/tasks/${a.taskId}`} aria-label={`Open the task: ${a.text}`}>Task</Link>
                ) : a.done ? (
                  <span className="nx-pill nx-pill-neutral">Done</span>
                ) : null}
                {!readOnly && !a.taskId && (
                  <button type="button" className="nx-link-btn" onClick={() => removeAction(a)} aria-label={`Remove action: ${a.text}`}>Remove</button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!readOnly && (
          <form className="nx-quickadd nx-meet-add" onSubmit={addAction} noValidate>
            <label className="nx-sr-only" htmlFor="nx-meet-new-action">New action</label>
            <input id="nx-meet-new-action" className="nx-input" placeholder="Add an action" value={newAction} onChange={(e) => setNewAction(e.target.value)} maxLength={300} />
            <button type="submit" className="nx-btn nx-btn-outline">Add</button>
          </form>
        )}
      </section>

      {sendable.length > 0 && !readOnly && (
        <section aria-labelledby="nx-meet-send" className="nx-meet-send">
          <h3 className="nx-meet-send-title" id="nx-meet-send">Turn actions into tasks</h3>
          <p className="nx-muted">Check the ones to add. Each gets one owner and one date.</p>
          <ul className="nx-meet-send-list">
            {sendable.map((a) => {
              const pick = pickOf(a);
              return (
                <li key={a.id} className="nx-meet-send-row">
                  <label className="nx-meet-check">
                    <input type="checkbox" checked={pick.on} onChange={(e) => setPick(a, { on: e.target.checked })} />
                    <span>{a.text}</span>
                  </label>
                  <div className="nx-meet-send-fields">
                    <label className="nx-field">
                      <span className="nx-field-label">Owner</span>
                      <select className="nx-input" value={pick.owner} disabled={!pick.on} onChange={(e) => setPick(a, { owner: e.target.value })} aria-label={`Owner for: ${a.text}`}>
                        <option value="">No owner yet</option>
                        {people.map((p) => <option key={p.key} value={`u:${p.userId}`}>{p.name}</option>)}
                      </select>
                    </label>
                    <label className="nx-field">
                      <span className="nx-field-label">Due</span>
                      <input className="nx-input" type="date" value={pick.due} disabled={!pick.on} onChange={(e) => setPick(a, { due: e.target.value })} aria-label={`Due date for: ${a.text}`} />
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
          <button type="button" className="nx-btn nx-btn-primary" disabled={creating || chosen.length === 0} onClick={createTasks}>
            {creating ? "Creating…" : chosen.length === 0 ? "Check an action first" : `Create ${chosen.length} ${chosen.length === 1 ? "task" : "tasks"}`}
          </button>
        </section>
      )}

      <form onSubmit={saveDetails} className="nx-meet-section" aria-labelledby="nx-meet-details">
        <h3 className="nx-eyebrow" id="nx-meet-details">Details and notes</h3>
        {readOnly ? (
          <>
            {meeting.attendees && <p><b>Attendees:</b> {meeting.attendees}</p>}
            <p className="nx-meet-notes">{meeting.notes || "No notes yet."}</p>
          </>
        ) : (
          <>
            <label className="nx-field">
              <span className="nx-field-label">Name</span>
              <input className="nx-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </label>
            <div className="nx-edit-grid">
              <label className="nx-field">
                <span className="nx-field-label">Kind</span>
                <select className="nx-input" value={type} onChange={(e) => setType(e.target.value as Meeting["meeting_type"])}>
                  {MEETING_TYPES.map((t) => <option key={t} value={t}>{MEETING_TYPE_LABEL[t]}</option>)}
                </select>
              </label>
              <label className="nx-field">
                <span className="nx-field-label">Date</span>
                <input className="nx-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
            </div>
            <label className="nx-field">
              <span className="nx-field-label">Who came</span>
              <input className="nx-input" value={attendees} onChange={(e) => setAttendees(e.target.value)} placeholder="Jordan Lee, Dana Reyes" maxLength={1000} />
            </label>
            <label className="nx-field">
              <span className="nx-field-label">Notes</span>
              <textarea className="nx-input" value={notes} onChange={(e) => setNotes(e.target.value)} rows={7} aria-describedby="nx-meet-notes-hint" />
              <span className="nx-fine" id="nx-meet-notes-hint">Start a line with "Action:" and we will offer to add it to the actions.</span>
            </label>
            <div className="nx-detail-actions" style={{ borderTop: 0, paddingTop: 0 }}>
              <button type="submit" className="nx-btn nx-btn-primary" disabled={!dirty || saving}>{saving ? "Saving…" : dirty ? "Save changes" : "Saved"}</button>
            </div>
          </>
        )}
      </form>

      <div className="nx-detail-actions">
        <button type="button" className="nx-btn nx-btn-outline" onClick={copyNotes}>Copy notes to send</button>
        {!readOnly && !confirmDelete && (
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirmDelete(true)}>Delete meeting</button>
        )}
        {!readOnly && confirmDelete && (
          <div className="nx-confirm" role="group" aria-label="Delete this meeting?">
            <span>Delete this meeting? Its tasks stay.</span>
            <button type="button" className="nx-btn nx-btn-danger" onClick={() => onDelete(meeting)}>Delete</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirmDelete(false)}>Keep it</button>
          </div>
        )}
      </div>
    </article>
  );
}

/**
 * Decisions made at this meeting (mockup R30: "Decision recorded ... It is
 * added to Decisions and linked to this meeting."). Record one in a sentence,
 * record the ones written as "Decision:" in the notes, or settle a decision
 * that was waiting. Each can be undone.
 */
function MeetingDecisions({ meeting, data, base, readOnly, onChanged }: {
  meeting: Meeting; data: Data; base: string; readOnly: boolean; onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitingId, setWaitingId] = useState("");
  const [outcome, setOutcome] = useState("");

  const made = decisionsAt(data.decisions, meeting.id);
  const found = decisionsInNotes(meeting.notes, data.decisions);
  const waiting = openDecisions(data.decisions);
  const picked = waiting.find((d) => d.id === waitingId) ?? null;
  const decisionsLink = `${base}/risks?show=decisions`;

  const failed = (err: unknown) => setError(kindMessage(err, "That did not save. Nothing was lost. Try again in a moment."));

  /** Record each sentence; Undo deletes exactly the ones made here. True when all were saved. */
  async function record(sentences: string[]): Promise<boolean> {
    setBusy(true);
    setError(null);
    const ids: string[] = [];
    try {
      for (const s of sentences) {
        const { decision } = await api.recordMeetingDecision(data.project.id, meeting.id, s);
        ids.push(decision.id);
      }
    } catch (err) {
      failed(err);
    }
    setBusy(false);
    if (ids.length === 0) return false;
    await onChanged();
    toast.show({
      title: ids.length === 1 ? "Decision recorded" : `${ids.length} decisions recorded`,
      detail: ids.length === 1 ? `${sentences[0]} It is added to Decisions and linked to this meeting.` : "They are added to Decisions and linked to this meeting.",
      undo: async () => {
        try { await Promise.all(ids.map((d) => api.deleteDecision(d))); } finally { await onChanged(); }
      },
    });
    return ids.length === sentences.length;
  }

  async function addOne(e: React.FormEvent) {
    e.preventDefault();
    const sentence = text.trim();
    if (!sentence) { setError("Write what was decided, in one sentence."); return; }
    if (await record([sentence])) setText("");
  }

  async function settle(e: React.FormEvent) {
    e.preventDefault();
    if (!picked) { setError("Choose the decision that was waiting."); return; }
    if (!outcome) { setError("Choose what was decided."); return; }
    setBusy(true);
    setError(null);
    try {
      await api.confirmDecision(picked.id, { chosenOption: outcome, meetingId: meeting.id });
      await onChanged();
      toast.show({
        title: "Decision settled",
        detail: `${picked.title}: ${outcome}. It is linked to this meeting.`,
        undo: async () => {
          try { await api.reopenDecision(picked.id); } finally { await onChanged(); }
        },
      });
      setWaitingId("");
      setOutcome("");
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="nx-meet-decisions" className="nx-meet-section">
      <h3 className="nx-eyebrow" id="nx-meet-decisions">Decisions</h3>
      {found.length > 0 && !readOnly && (
        <div className="nx-meet-found" role="status">
          <p><b>{found.length} {found.length === 1 ? "decision" : "decisions"} found in your notes.</b> {found.slice(0, 3).join("; ")}{found.length > 3 ? "; …" : ""}</p>
          <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => void record(found)}>Record {found.length === 1 ? "it" : "them"}</button>
        </div>
      )}
      {made.length === 0 ? (
        <p className="nx-muted">No decisions recorded yet. Write down each thing that was agreed, so it is not decided twice.</p>
      ) : (
        <ul className="nx-meet-decisions">
          {made.map((d) => (
            <li key={d.id} className="nx-meet-decision">
              <span className="nx-pill nx-pill-ok">Decided</span>
              <span>{decisionWords(d)}</span>
            </li>
          ))}
        </ul>
      )}
      {made.length > 0 && <p className="nx-hint"><Link to={decisionsLink}>See all decisions for this project</Link></p>}

      {!readOnly && (
        <>
          <form className="nx-quickadd nx-meet-add" onSubmit={addOne} noValidate>
            <label className="nx-sr-only" htmlFor="nx-meet-new-decision">What was decided?</label>
            <input
              id="nx-meet-new-decision" className="nx-input" maxLength={300} value={text}
              placeholder="What was decided, in one sentence"
              onChange={(e) => { setText(e.target.value); setError(null); }}
            />
            <button type="submit" className="nx-btn nx-btn-outline" disabled={busy}>Record</button>
          </form>

          {waiting.length > 0 && (
            <form className="nx-meet-settle" onSubmit={settle} noValidate aria-labelledby="nx-meet-settle-title">
              <p className="nx-field-label" id="nx-meet-settle-title">Or settle a decision that was waiting</p>
              <div className="nx-meet-settle-fields">
                <label className="nx-field">
                  <span className="nx-field-label">Decision</span>
                  <select className="nx-input" value={waitingId} onChange={(e) => { setWaitingId(e.target.value); setOutcome(""); setError(null); }}>
                    <option value="">Choose a decision</option>
                    {waiting.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                  </select>
                </label>
                <label className="nx-field">
                  <span className="nx-field-label">What was decided</span>
                  <select className="nx-input" value={outcome} disabled={!picked} onChange={(e) => { setOutcome(e.target.value); setError(null); }}>
                    <option value="">{picked ? "Choose an answer" : "Choose a decision first"}</option>
                    {(picked?.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </label>
              </div>
              <button type="submit" className="nx-btn nx-btn-outline" disabled={busy}>Mark as decided here</button>
            </form>
          )}
        </>
      )}
      {error && <p className="nx-error" role="alert">{error}</p>}
    </section>
  );
}
