import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Decision, type Stakeholder } from "../../lib/api";
import { fmtDay } from "../../lib/format";
import { NEXT_BASE } from "../nav";
import { kindMessage } from "../people";
import { waitingOn } from "../risks";
import { useToast } from "../Toast";

// Retire classic (v249): asking for a decision and confirming its answer,
// which until now only the current app could do. Same server calls as the
// classic Decisions tab; nothing new on the server.

/** "Approve, Reject" -> ["Approve", "Reject"]: trimmed, no blanks, no repeats. */
export function splitChoices(text: string): string[] {
  return [...new Set(text.split(",").map((o) => o.trim()).filter(Boolean))];
}

/** The public page where the people deciding answer, no account needed. */
export function decisionLink(token: string): string {
  return `${window.location.origin}/d/${token}`;
}

/** A read-only link with a Copy button; says plainly when copying is not possible. */
function CopyLink({ url, id }: { url: string; id: string }) {
  const [said, setSaid] = useState<string | null>(null);
  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(url);
      setSaid("Link copied.");
    } catch {
      (document.getElementById(id) as HTMLInputElement | null)?.select();
      setSaid("Select the link and copy it.");
    }
  }
  return (
    <div className="nx-dec-link">
      <label className="nx-field">
        <span className="nx-field-label">Link for the people deciding</span>
        <input id={id} className="nx-input" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => void copy()}>Copy link</button>
      <p className="nx-hint" role="status">{said ?? "They can answer without an account."}</p>
    </div>
  );
}

/** Ask someone outside the team to decide something, with a date and a set of choices. */
export function AskDecision({ projectId, onAsked, preview = false }: { projectId: string; onAsked: () => Promise<void>; preview?: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<Stakeholder[] | null>(null);
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [choices, setChoices] = useState("Approve, Reject");
  const [deadline, setDeadline] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<{ title: string; url: string } | null>(null);

  // The people outside the team are only needed once the form is open.
  useEffect(() => {
    if (!open || people || preview) return;
    api.listStakeholders(projectId).then(({ stakeholders }) => setPeople(stakeholders)).catch(() => setPeople([]));
  }, [open, people, projectId, preview]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const opts = splitChoices(choices);
    if (!title.trim()) { setError("Write what needs deciding."); document.getElementById("nx-ask-title")?.focus(); return; }
    if (opts.length < 2) { setError("Add at least two choices, separated by commas."); document.getElementById("nx-ask-options")?.focus(); return; }
    setError(null);
    setBusy(true);
    try {
      const { decision } = await api.createDecision(projectId, title.trim(), context.trim(), opts, deadline || undefined, picked);
      if (!preview) setAsked({ title: decision.title, url: decisionLink(decision.public_token) });
      setTitle(""); setContext(""); setChoices("Approve, Reject"); setDeadline(""); setPicked([]);
      setOpen(false);
      toast.show(preview ? { title: "Decision added" } : { title: "Decision asked", detail: "Send the link to the people deciding." });
      await onAsked();
    } catch (err) {
      setError(kindMessage(err, "We could not ask for the decision. Nothing was lost. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="nx-dec-ask">
      {asked && (
        <div className="nx-dec-asked">
          <p><b>Asked: {asked.title}.</b> Send this link to the people deciding.</p>
          <CopyLink url={asked.url} id="nx-ask-link" />
        </div>
      )}
      <button type="button" className="nx-btn nx-btn-outline" aria-expanded={open} aria-controls="nx-ask-form" onClick={() => { setOpen(!open); setError(null); }}>
        {open ? "Cancel" : preview ? "Add a decision" : "Ask for a decision"}
      </button>
      {open && (
        <form id="nx-ask-form" className="nx-card nx-card-pad nx-dec-form" noValidate onSubmit={submit} aria-labelledby="nx-ask-head">
          <h3 className="nx-report-h" id="nx-ask-head">{preview ? "Add a decision" : "Ask for a decision"}</h3>
          <label className="nx-field">
            <span className="nx-field-label">What needs deciding?</span>
            <input id="nx-ask-title" className="nx-input" value={title} maxLength={200} placeholder="Approve the vendor shortlist" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Background (optional)</span>
            <textarea id="nx-ask-context" className="nx-input" rows={3} maxLength={2000} value={context} placeholder="What they need to know to decide" onChange={(e) => setContext(e.target.value)} />
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Choices</span>
            <input id="nx-ask-options" className="nx-input" value={choices} maxLength={500} aria-describedby="nx-ask-options-hint" onChange={(e) => setChoices(e.target.value)} />
            <span className="nx-hint" id="nx-ask-options-hint">Separate them with commas. At least two.</span>
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Needed by (optional)</span>
            <input id="nx-ask-deadline" className="nx-input" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </label>
          {!preview && <fieldset className="nx-dec-who">
            <legend className="nx-field-label">Who decides?</legend>
            {people === null ? (
              <p className="nx-hint">Loading the people outside your team…</p>
            ) : people.length === 0 ? (
              <p className="nx-hint">No one is listed yet. <Link to={`${NEXT_BASE}/projects/${projectId}/team`}>Add people outside your team</Link>, or just send the link yourself.</p>
            ) : (
              people.map((s) => (
                <label key={s.id} className="nx-check-row">
                  <input type="checkbox" checked={picked.includes(s.id)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, s.id] : picked.filter((x) => x !== s.id))} />
                  {s.name}{s.role ? `, ${s.role}` : ""}
                </label>
              ))
            )}
          </fieldset>}
          {error && <p className="nx-error" role="alert" style={{ margin: 0 }}>{error}</p>}
          <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>{preview ? "Save decision" : "Ask for the decision"}</button>
        </form>
      )}
    </div>
  );
}

/** A decision waiting on someone: its answers so far, confirming one, or recording it yourself. */
export function WaitingDecision({ d, tag, readOnly, open, onToggle, onChanged }: {
  d: Decision; tag: string; readOnly: boolean; open: boolean; onToggle: () => void; onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [choice, setChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const answers = d.records.filter((r) => !r.confirmed_at);

  async function settle(confirm: { recordId: string } | { chosenOption: string }, outcome: string) {
    setBusy(true);
    setError(null);
    try {
      await api.confirmDecision(d.id, confirm);
      toast.show({
        title: "Decision confirmed",
        detail: `${d.title}: ${outcome}.`,
        undo: async () => { try { await api.reopenDecision(d.id); } finally { await onChanged(); } },
      });
      await onChanged();
    } catch (err) {
      setError(kindMessage(err, "That did not save. Nothing was lost. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`nx-row nx-log-row${open ? " nx-row-on" : ""}`}>
      <div className="nx-row-main">
        <p className="nx-row-title"><span className="nx-tag nx-tag-soft">{tag}</span> {d.title}</p>
        <p className="nx-row-sub">Waiting on {waitingOn(d)}{d.deadline ? `, due ${fmtDay(d.deadline, { year: false })}` : ", no due date"}{d.records.length ? `. ${d.records.length} ${d.records.length === 1 ? "answer" : "answers"} so far` : ""}</p>
        {open && (
          <div className="nx-log-edit">
            {d.context && <p className="nx-dec-context">{d.context}</p>}
            <section aria-label="Answers so far">
              <p className="nx-field-label">Answers so far</p>
              {answers.length === 0 ? (
                <p className="nx-hint">No answers yet.</p>
              ) : (
                <ul className="nx-dec-answers">
                  {answers.map((r) => (
                    <li key={r.id}>
                      <span><b>{r.responder_name}</b> chose <b>{r.chosen_option}</b>, {fmtDay(r.responded_at, { year: false })}</span>
                      {!readOnly && (
                        <button type="button" className="nx-btn nx-btn-primary nx-btn-sm" disabled={busy}
                          aria-label={`Confirm ${r.responder_name}'s answer: ${r.chosen_option}`}
                          onClick={() => void settle({ recordId: r.id }, r.chosen_option)}>Confirm</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {!readOnly && d.options.length > 0 && (
              <form className="nx-dec-own" noValidate onSubmit={(e) => {
                e.preventDefault();
                if (!choice) { setError("Choose what was decided."); return; }
                void settle({ chosenOption: choice }, choice);
              }}>
                <label className="nx-field">
                  <span className="nx-field-label">Or record what was decided</span>
                  <select className="nx-input" value={choice} onChange={(e) => { setChoice(e.target.value); setError(null); }}>
                    <option value="">Choose an answer</option>
                    {d.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </label>
                <button type="submit" className="nx-btn nx-btn-outline nx-btn-sm" disabled={busy}>Record decision</button>
              </form>
            )}
            {error && <p className="nx-error" role="alert" style={{ margin: 0 }}>{error}</p>}
            {import.meta.env.VITE_HOME_PREVIEW !== "1" && <CopyLink url={decisionLink(d.public_token)} id={`nx-dec-link-${d.id}`} />}
            {!readOnly && import.meta.env.VITE_HOME_PREVIEW !== "1" && <DecisionManage d={d} canEdit onChanged={onChanged} />}
          </div>
        )}
      </div>
      <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-expanded={open} aria-label={`${open ? "Close" : "Open"}: ${d.title}`} onClick={onToggle}>
        {open ? "Close" : "Open"}
      </button>
    </li>
  );
}

/** Managing a decision once it is asked (v254): fix its wording, switch
 *  off its public link, or delete it. Same server calls as the classic
 *  Decisions tab. A settled decision can no longer be edited, but its
 *  link can still be switched off and the decision deleted. */
export function DecisionManage({ d, canEdit, onChanged }: { d: Decision; canEdit: boolean; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [mode, setMode] = useState<null | "edit" | "stop">(null);
  const [title, setTitle] = useState(d.title);
  const [context, setContext] = useState(d.context ?? "");
  const [choices, setChoices] = useState(d.options.join(", "));
  const [deadline, setDeadline] = useState(d.deadline ? d.deadline.slice(0, 10) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fid = (part: string) => `nx-dec-${part}-${d.id}`;

  function openEdit() {
    setTitle(d.title); setContext(d.context ?? ""); setChoices(d.options.join(", "));
    setDeadline(d.deadline ? d.deadline.slice(0, 10) : "");
    setError(null); setMode(mode === "edit" ? null : "edit");
  }

  async function run(work: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try { await work(); } catch (err) { setError(kindMessage(err, fallback)); } finally { setBusy(false); }
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const opts = splitChoices(choices);
    if (!title.trim()) { setError("Write what needs deciding."); document.getElementById(fid("title"))?.focus(); return; }
    if (opts.length < 2) { setError("Add at least two choices, separated by commas."); document.getElementById(fid("options"))?.focus(); return; }
    void run(async () => {
      await api.updateDecision(d.id, { title: title.trim(), context: context.trim() || null, options: opts, deadline: deadline || null });
      setMode(null);
      toast.show({ title: "Decision updated", detail: "The link stays the same." });
      await onChanged();
    }, "That did not save. Nothing was lost. Try again in a moment.");
  }

  const stopSharing = () => run(async () => {
    await api.rotateDecisionShareLink(d.id);
    setMode(null);
    toast.show({
      title: "Old link switched off",
      detail: canEdit ? "Anyone with it can no longer open it. Copy the new link below to share again." : "Anyone with it can no longer open it.",
    });
    await onChanged();
  }, "We could not switch the link off. It still works. Try again in a moment.");

  const remove = () => run(async () => {
    await api.deleteDecision(d.id);
    toast.show({
      title: "Decision deleted",
      detail: `${d.title}. Its link no longer works.`,
      undo: async () => { try { await api.restoreDecision(d.id); } finally { await onChanged(); } },
    });
    await onChanged();
  }, "We could not delete the decision. Nothing changed. Try again in a moment.");

  return (
    <div className="nx-dec-manage">
      <div className="nx-dec-manage-btns">
        {canEdit && (
          <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-expanded={mode === "edit"} aria-controls={fid("edit")} disabled={busy}
            aria-label={`Edit: ${d.title}`} onClick={openEdit}>Edit</button>
        )}
        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-expanded={mode === "stop"} disabled={busy}
          aria-label={`Stop sharing the link: ${d.title}`} onClick={() => { setError(null); setMode(mode === "stop" ? null : "stop"); }}>Stop sharing</button>
        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={busy}
          aria-label={`Delete: ${d.title}`} onClick={() => void remove()}>Delete</button>
      </div>
      {mode === "stop" && (
        <div className="nx-dec-stop" role="group" aria-label="Stop sharing the link">
          <p>The link stops working at once, for anyone who has it.{canEdit ? " You get a new link to send instead." : ""}</p>
          <div className="nx-dec-manage-btns">
            <button type="button" className="nx-btn nx-btn-danger nx-btn-sm" disabled={busy} onClick={() => void stopSharing()}>Switch the link off</button>
            <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => setMode(null)}>Keep sharing</button>
          </div>
        </div>
      )}
      {mode === "edit" && (
        <form id={fid("edit")} className="nx-dec-form" noValidate onSubmit={save} aria-label={`Edit: ${d.title}`}>
          <label className="nx-field">
            <span className="nx-field-label">What needs deciding?</span>
            <input id={fid("title")} className="nx-input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Background (optional)</span>
            <textarea className="nx-input" rows={3} maxLength={2000} value={context} onChange={(e) => setContext(e.target.value)} />
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Choices</span>
            <input id={fid("options")} className="nx-input" value={choices} maxLength={500} aria-describedby={fid("options-hint")} onChange={(e) => setChoices(e.target.value)} />
            <span className="nx-hint" id={fid("options-hint")}>Separate them with commas. At least two.</span>
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Needed by (optional)</span>
            <input className="nx-input" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </label>
          <div className="nx-dec-manage-btns">
            <button type="submit" className="nx-btn nx-btn-primary nx-btn-sm" disabled={busy}>Save changes</button>
            <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}
      {error && <p className="nx-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}
