import { useState } from "react";
import { api, type MeetingAgendaItem } from "../../lib/api";

type DraftItem = { id: string; text: string; minutes: string };

export function MeetingTopics({ meetingId, items, readOnly, onSaved }: {
  meetingId: string;
  items: MeetingAgendaItem[];
  readOnly: boolean;
  onSaved: (next: MeetingAgendaItem[]) => void;
}) {
  const [draft, setDraft] = useState<DraftItem[] | null>(null);
  const [original, setOriginal] = useState<MeetingAgendaItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function begin() {
    setError("");
    setOriginal(items);
    setDraft(items.length ? items.map((item) => ({ ...item, minutes: item.minutes?.toString() ?? "" })) : [blankTopic()]);
  }

  function update(id: string, patch: Partial<Pick<DraftItem, "text" | "minutes">>) {
    setDraft((current) => current?.map((item) => item.id === id ? { ...item, ...patch } : item) ?? null);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    setError("");
    setSaving(true);
    try {
      const { meeting } = await api.updateMeeting(meetingId, {
        agenda_items: draft.map(({ id, text, minutes }) => ({ id, text: text.trim(), minutes: minutes ? Number(minutes) : null })),
        expectedAgendaItems: original,
      });
      onSaved(meeting.agenda_items ?? []);
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The agenda could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="nx-meet-section" aria-labelledby="nx-meet-topics">
      <div className="nx-detail-top">
        <h3 className="nx-eyebrow" id="nx-meet-topics">Agenda</h3>
        {!readOnly && !draft && (
          <button type="button" className="nx-link-btn" onClick={begin}>{items.length ? "Edit agenda" : "Add agenda"}</button>
        )}
      </div>
      {draft ? (
        <form onSubmit={save}>
          <div className="nx-meet-topic-list">
            {draft.map((item, index) => (
              <div className="nx-meet-topic" key={item.id}>
                <label className="nx-field">
                  <span className="nx-field-label">Topic {index + 1}</span>
                  <input className="nx-input" maxLength={250} required value={item.text} disabled={saving}
                    onChange={(event) => update(item.id, { text: event.target.value })} />
                </label>
                <label className="nx-field">
                  <span className="nx-field-label">Minutes</span>
                  <input className="nx-input" type="number" min={1} max={480} step={1} value={item.minutes} disabled={saving}
                    aria-label={`Minutes for topic ${index + 1}`} onChange={(event) => update(item.id, { minutes: event.target.value })} />
                </label>
                <button type="button" className="nx-link-btn" disabled={saving} aria-label={`Remove topic ${index + 1}`}
                  onClick={() => setDraft(draft.filter(({ id }) => id !== item.id))}>Remove</button>
              </div>
            ))}
          </div>
          {error && <p className="nx-error" role="alert">{error}</p>}
          <div className="nx-detail-actions">
            <button type="button" className="nx-link-btn" disabled={saving || draft.length >= 30}
              onClick={() => setDraft([...draft, blankTopic()])}>Add topic</button>
            <button type="submit" className="nx-btn nx-btn-primary" disabled={saving || draft.some((item) => !item.text.trim())}>
              {saving ? "Saving…" : "Save agenda"}
            </button>
            <button type="button" className="nx-btn nx-btn-outline" disabled={saving} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      ) : items.length ? (
        <ol className="nx-meet-topic-list nx-meet-topic-order">
          {items.map((item) => (
            <li key={item.id}>
              <span>{item.text}</span>
              {item.minutes !== null && <span className="nx-pill nx-pill-neutral">{item.minutes} min</span>}
            </li>
          ))}
        </ol>
      ) : <p className="nx-muted">No topics added yet.</p>}
    </section>
  );
}

function blankTopic(): DraftItem {
  return { id: crypto.randomUUID(), text: "", minutes: "" };
}
