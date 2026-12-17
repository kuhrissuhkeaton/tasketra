import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type CommPlanItem, type Project, type SentCommunication } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay, todayKeyInZone } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { csvName, toCsv } from "../older";
import { kindMessage } from "../people";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";

const FREQUENCIES = {
  daily: "Daily", weekly: "Weekly", biweekly: "Every two weeks", monthly: "Monthly",
  milestone: "At milestones", as_needed: "As needed",
};
const CHANNELS = { email: "Email", meeting: "Meeting", chat: "Chat", report: "Report", other: "Other" };
const COLUMNS = [
  { label: "Audience", get: (row: CommPlanItem) => row.audience },
  { label: "Update", get: (row: CommPlanItem) => row.topic },
  { label: "Frequency", get: (row: CommPlanItem) => FREQUENCIES[row.frequency] ?? row.frequency },
  { label: "Channel", get: (row: CommPlanItem) => CHANNELS[row.channel] ?? row.channel },
  { label: "Owner", get: (row: CommPlanItem) => row.owner_name ?? "" },
  { label: "Next send", get: (row: CommPlanItem) => row.next_send_date ?? "" },
  { label: "Notes", get: (row: CommPlanItem) => row.notes ?? "" },
];

type Plan = { project: Project; items: CommPlanItem[]; canEdit: boolean };
type OpenForm = "new" | CommPlanItem;

export default function ProjectCommunications() {
  const { id = "" } = useParams();
  return <CommunicationPlan key={id} projectId={id} />;
}

function CommunicationPlan({ projectId }: { projectId: string }) {
  const [data, setData] = useState<Plan | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [form, setForm] = useState<OpenForm | null>(null);
  const [view, setView] = useState<"plan" | "history">("plan");
  const [logging, setLogging] = useState<{ item: CommPlanItem; requestId: string } | null>(null);
  const [removing, setRemoving] = useState<CommPlanItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const toast = useToast();
  const base = `${NEXT_BASE}/projects/${projectId}`;
  useDocumentTitle(data ? `Communication plan · ${data.project.name}` : "Communication plan");

  useEffect(() => {
    let active = true;
    setFailed(false);
    Promise.all([api.getProject(projectId), api.listCommPlan(projectId)])
      .then(([{ project }, plan]) => {
        if (active) setData({ project, items: plan.commPlanItems, canEdit: plan.canEdit === true && !project.closed_at });
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [projectId, retry]);

  if (failed) return <LoadError what="the communication plan" onRetry={() => setRetry((value) => value + 1)} />;
  if (!data) return <Loading label="Loading the communication plan" />;

  const { project, canEdit } = data;
  const rows = [...data.items].sort((a, b) => (a.next_send_date ?? "9999-99-99").localeCompare(b.next_send_date ?? "9999-99-99")
    || a.audience.localeCompare(b.audience) || a.topic.localeCompare(b.topic));

  function exportPlan() {
    const csv = toCsv({ columns: COLUMNS, rows });
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = csvName(project.name, "communication-plan");
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openForm(next: OpenForm) {
    setError("");
    setRemoving(null);
    setLogging(null);
    setForm(next);
  }

  function closeForm() {
    setForm(null);
    setError("");
    addButton.current?.focus();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !form) return;
    const values = new FormData(event.currentTarget);
    const field = (name: string) => String(values.get(name) ?? "").trim();
    const audience = field("audience");
    const topic = field("topic");
    if (!audience || !topic) {
      setError("Enter an audience and an update.");
      return;
    }

    const frequency = field("frequency") as CommPlanItem["frequency"];
    const channel = field("channel") as CommPlanItem["channel"];
    const owner = field("owner");
    const notes = field("notes");
    const next = field("next");
    setBusy(true);
    setError("");
    try {
      const { commPlanItem } = form === "new"
        ? await api.createCommPlanItem(projectId, audience, topic, frequency, channel, owner, notes, next || undefined)
        : await api.updateCommPlanItem(form.id, {
          audience, topic, frequency, channel, owner_name: owner || null, notes: notes || null, next_send_date: next || null,
        });
      setData((current) => current && {
        ...current, items: [...current.items.filter((item) => item.id !== commPlanItem.id), commPlanItem],
      });
      closeForm();
      toast.show({ title: "Communication saved" });
    } catch (e) {
      setError(kindMessage(e, "The communication could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function logSent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !logging) return;
    const values = new FormData(event.currentTarget);
    const sentOn = String(values.get("sentOn") ?? "");
    const notes = String(values.get("notes") ?? "").trim();
    setBusy(true);
    setError("");
    try {
      await api.recordSentCommunication(projectId, logging.item.id, logging.requestId, sentOn, notes);
      setLogging(null);
      setView("history");
      toast.show({ title: "Sent update recorded" });
    } catch (e) {
      setError(kindMessage(e, "The sent update could not be recorded. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: CommPlanItem) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteCommPlanItem(item.id);
      setData((current) => current && { ...current, items: current.items.filter(({ id }) => id !== item.id) });
      setRemoving(null);
      addButton.current?.focus();
      toast.show({
        title: "Communication moved to Trash",
        undo: async () => {
          try {
            await api.restoreCommPlanItem(item.id);
            const plan = await api.listCommPlan(projectId);
            setData((current) => current && { ...current, items: plan.commPlanItems });
          } catch (e) {
            setError(kindMessage(e, "The plan could not be refreshed. Check the project Trash."));
          }
        },
      });
    } catch (e) {
      setError(kindMessage(e, "The communication could not be removed. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const draft = form === "new" ? null : form;

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={base}>{project.name}</Link> / <Link to={`${base}/team`}>Team</Link></p>
          <h1 className="nx-h1">Communication plan</h1>
          <p className="nx-lede">Plan who gets each project update, when it goes out, and who owns it.</p>
        </div>
        {view === "plan" && <div className="nx-comms-actions">
          <button type="button" className="nx-btn nx-btn-outline" disabled={!rows.length} onClick={exportPlan}>Export CSV</button>
          {canEdit && <button className="nx-btn nx-btn-lime" ref={addButton} type="button" disabled={busy} onClick={() => openForm("new")}>Add communication</button>}
        </div>}
      </div>
      <ProjectTabs projectId={projectId} />
      <div className="nx-tabs nx-comms-tabs" role="group" aria-label="Communication plan view">
        <button className="nx-tab" type="button" aria-pressed={view === "plan"} disabled={busy} onClick={() => setView("plan")}>Plan</button>
        <button className="nx-tab" type="button" aria-pressed={view === "history"} disabled={busy} onClick={() => setView("history")}>History</button>
      </div>
      {view === "history" && <SentHistory projectId={projectId} />}
      <div hidden={view === "history"}>
        {logging && (
          <form className="nx-card nx-card-pad nx-comms-form" aria-labelledby="nx-sent-form" onSubmit={logSent}>
            <h2 className="nx-card-head-title" id="nx-sent-form">Log a sent update</h2>
            <p><strong>{logging.item.topic}</strong> · {logging.item.audience}</p>
            <fieldset className="nx-edit-grid" disabled={busy}>
              <label className="nx-field">
                <span className="nx-field-label">Date sent</span>
                <input className="nx-input" type="date" name="sentOn" required autoFocus defaultValue={todayKeyInZone()} max={todayKeyInZone()} />
              </label>
              <label className="nx-field nx-comms-notes">
                <span className="nx-field-label">Delivery notes (optional)</span>
                <textarea className="nx-input" name="notes" rows={2} maxLength={2000} />
              </label>
            </fieldset>
            {error && <p className="nx-warn" role="alert">{error}</p>}
            <div className="nx-comms-actions">
              <button type="submit" className="nx-btn nx-btn-lime" disabled={busy}>{busy ? "Recording…" : "Record sent update"}</button>
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => {
                setError("");
                setLogging(null);
              }}>Cancel</button>
            </div>
          </form>
        )}
        {form && (
          <form className="nx-card nx-card-pad nx-comms-form" aria-labelledby="nx-comms-form" key={draft?.id ?? "new"} onSubmit={save}>
            <h2 className="nx-card-head-title" id="nx-comms-form">{draft ? "Edit communication" : "Add communication"}</h2>
            <fieldset className="nx-edit-grid" disabled={busy}>
              <label className="nx-field"><span className="nx-field-label">Audience</span><input className="nx-input" name="audience" required autoFocus defaultValue={draft?.audience} /></label>
              <label className="nx-field"><span className="nx-field-label">Update</span><input className="nx-input" name="topic" required defaultValue={draft?.topic} /></label>
              <label className="nx-field"><span className="nx-field-label">Frequency</span><select className="nx-input" name="frequency" defaultValue={draft?.frequency ?? "weekly"}>
                {Object.entries(FREQUENCIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label className="nx-field"><span className="nx-field-label">Channel</span><select className="nx-input" name="channel" defaultValue={draft?.channel ?? "email"}>
                {Object.entries(CHANNELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label className="nx-field"><span className="nx-field-label">Owner</span><input className="nx-input" name="owner" defaultValue={draft?.owner_name ?? ""} /></label>
              <label className="nx-field"><span className="nx-field-label">Next send date</span><input className="nx-input" type="date" name="next" defaultValue={draft?.next_send_date ?? ""} /></label>
              <label className="nx-field nx-comms-notes"><span className="nx-field-label">Notes</span><textarea className="nx-input" name="notes" rows={2} defaultValue={draft?.notes ?? ""} /></label>
            </fieldset>
            {error && <p className="nx-warn" role="alert">{error}</p>}
            <div className="nx-comms-actions">
              <button type="submit" className="nx-btn nx-btn-lime" disabled={busy}>{busy ? "Saving…" : "Save communication"}</button>
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={closeForm}>Cancel</button>
            </div>
          </form>
        )}
        {removing && (
          <section className="nx-card nx-card-pad nx-comms-form" aria-label="Remove communication">
            <p>Move <strong>{removing.topic}</strong> to project Trash?</p>
            <div className="nx-comms-actions">
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy} autoFocus onClick={() => setRemoving(null)}>Keep communication</button>
              <button type="button" className="nx-btn nx-btn-danger" disabled={busy} onClick={() => remove(removing)}>Move to Trash</button>
            </div>
          </section>
        )}
        {error && !form && !logging && <p className="nx-warn" role="alert">{error}</p>}
        {rows.length === 0 ? (
          <div className="nx-card nx-empty"><p className="nx-empty-title">No communications planned yet</p></div>
        ) : (
          <div className="nx-card nx-comms-records" role="region" aria-label="Planned communications">
            <table className="nx-comms-table" role="table">
              <caption className="nx-sr-only">Planned project communications in next-send order</caption>
              <thead role="rowgroup"><tr role="row">
                {COLUMNS.map(({ label }) => <th key={label} scope="col" role="columnheader" data-field={label}>{label}</th>)}
                {canEdit && <th scope="col" role="columnheader" data-field="Actions">Actions</th>}
              </tr></thead>
              <tbody role="rowgroup">{rows.map((row) => (
                <tr key={row.id} role="row">
                  <th scope="row" role="rowheader" data-field="Audience">
                    <RecordLabel>Audience</RecordLabel>{row.audience}
                  </th>
                  {COLUMNS.slice(1).map(({ label, get }) => (
                    <td key={label} role="cell" data-field={label}>
                      <RecordLabel>{label}</RecordLabel>
                      {(label === "Next send" && row.next_send_date ? fmtDay(row.next_send_date) : get(row)) || "—"}
                    </td>
                  ))}
                  {canEdit && <td role="cell" data-field="Actions"><div className="nx-comms-actions">
                    <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Log sent: ${row.topic} for ${row.audience}`} disabled={busy} onClick={() => {
                      setError("");
                      setForm(null);
                      setRemoving(null);
                      setLogging({ item: row, requestId: crypto.randomUUID() });
                    }}>Log sent</button>
                    <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Edit ${row.topic} for ${row.audience}`} disabled={busy} onClick={() => openForm(row)}>Edit</button>
                    <button type="button" className="nx-btn nx-btn-sm" aria-label={`Remove ${row.topic} for ${row.audience}`} disabled={busy} onClick={() => {
                      setForm(null);
                      setLogging(null);
                      setError("");
                      setRemoving(row);
                    }}>Remove</button>
                  </div></td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function SentHistory({ projectId }: { projectId: string }) {
  const [entries, setEntries] = useState<SentCommunication[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setFailed(false);
    api.listSentCommunications(projectId)
      .then(({ sentUpdates }) => { if (active) setEntries(sentUpdates); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [projectId, retry]);

  if (failed) return <LoadError what="the sent-update history" onRetry={() => setRetry((value) => value + 1)} />;
  if (!entries) return <Loading label="Loading sent updates" />;
  if (!entries.length) return <div className="nx-card nx-empty">
    <h2 className="nx-empty-title">No sent updates recorded yet</h2>
    <p>Use Log sent on an update in the Plan view to record it here.</p>
  </div>;

  return (
    <div className="nx-card nx-comms-records" role="region" aria-label="Sent updates">
      <table className="nx-comms-table" role="table">
        <caption className="nx-sr-only">Sent communication history, most recent first</caption>
        <thead role="rowgroup"><tr role="row">
          {["Date sent", "Audience", "Update", "Channel", "Owner", "Delivery notes"].map((label) => (
            <th key={label} scope="col" role="columnheader" data-field={label}>{label}</th>
          ))}
        </tr></thead>
        <tbody role="rowgroup">{entries.map((entry) => (
          <tr key={entry.id} role="row">
            <td role="cell" data-field="Date sent"><RecordLabel>Date sent</RecordLabel>{fmtDay(entry.sent_on)}</td>
            <td role="cell" data-field="Audience"><RecordLabel>Audience</RecordLabel>{entry.audience}</td>
            <th scope="row" role="rowheader" data-field="Update"><RecordLabel>Update</RecordLabel>{entry.topic}</th>
            <td role="cell" data-field="Channel"><RecordLabel>Channel</RecordLabel>{CHANNELS[entry.channel] ?? entry.channel}</td>
            <td role="cell" data-field="Owner"><RecordLabel>Owner</RecordLabel>{entry.owner_name || "—"}</td>
            <td role="cell" data-field="Delivery notes"><RecordLabel>Delivery notes</RecordLabel>{entry.notes || "—"}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function RecordLabel({ children }: { children: string }) {
  return <span className="nx-comms-record-label" aria-hidden="true">{children}</span>;
}
