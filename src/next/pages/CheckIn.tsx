import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { kindMessage } from "../people";
import { useToast } from "../Toast";

export type CheckInHealth = "on_track" | "at_risk" | "off_track";

export const CHECK_IN_CHOICES: { value: CheckInHealth; label: string }[] = [
  { value: "on_track", label: "On track" },
  { value: "at_risk", label: "At risk" },
  { value: "off_track", label: "Off track" },
];

/**
 * v250: the quick check-in, right on the project Home. A status, a line or
 * two, Post. The same /api/status-updates call the classic composer used,
 * so the stated health on Home and Reports follows at once.
 * Either a status or a line is enough, as on the server.
 */
export function CheckInForm({ projectId, onPosted, onCancel }: { projectId: string; onPosted: () => void | Promise<void>; onCancel: () => void }) {
  const toast = useToast();
  const [health, setHealth] = useState<CheckInHealth | null>(null);
  const [note, setNote] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  async function post(e: React.FormEvent) {
    e.preventDefault();
    const text = note.trim();
    if (!text && !health) { setError("Choose how it is going, or write a line or two."); return; }
    setPosting(true);
    setError(null);
    try {
      await api.createStatusUpdate(projectId, text, health ?? undefined);
      toast.show({ title: "Check-in posted", detail: "Your team can see it in the project history." });
      await onPosted();
    } catch (err) {
      setError(kindMessage(err, "We could not post the check-in. Nothing was lost. Try again in a moment."));
      setPosting(false);
    }
  }

  return (
    <form className="nx-checkin" onSubmit={post} noValidate>
      <fieldset className="nx-checkin-choices">
        <legend className="nx-field-label">How is it going?</legend>
        {CHECK_IN_CHOICES.map((c, i) => (
          <label key={c.value} className="nx-check-row">
            <input ref={i === 0 ? first : undefined} type="radio" name="nx-checkin-health" value={c.value}
              checked={health === c.value} onChange={() => setHealth(c.value)} />
            <span className={`nx-dot nx-dot-${c.value}`} aria-hidden="true" />
            {c.label}
          </label>
        ))}
      </fieldset>
      <label className="nx-field-label" htmlFor="nx-checkin-note">A line or two</label>
      <textarea id="nx-checkin-note" className="nx-input" rows={3} value={note} placeholder="What moved, what is stuck, what comes next."
        aria-describedby="nx-checkin-hint" onChange={(e) => setNote(e.target.value)} />
      <p className="nx-hint" id="nx-checkin-hint">Optional if you chose a status.</p>
      {error && <p className="nx-error" role="alert">{error}</p>}
      <div className="nx-checkin-actions">
        <button type="submit" className="nx-btn nx-btn-primary" disabled={posting}>{posting ? "Posting..." : "Post check-in"}</button>
        <button type="button" className="nx-btn nx-btn-outline" disabled={posting} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
