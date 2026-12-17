import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type InboxThread as Thread } from "../../lib/api";
import { dayKeyInZone, fmtDay, fmtTime } from "../../lib/format";
import { kindMessage } from "../people";

export function InboxThread({ activityId, readOnly }: { activityId: string; readOnly: boolean }) {
  const [thread, setThread] = useState<Thread>();
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string>();
  const replyId = useRef<string | undefined>(undefined);
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    api.getInboxThread(activityId).then((result) => { if (active) setThread(result); })
      .catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [activityId, attempt]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || pending.current) return;
    pending.current = true;
    setSending(true);
    setSendError(undefined);
    try {
      replyId.current ??= crypto.randomUUID();
      setThread(await api.replyToInboxThread(activityId, replyId.current, text));
      replyId.current = undefined;
      setDraft("");
    } catch (err) {
      setSendError(kindMessage(err, "Your reply was kept here. Try sending again."));
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  return (
    <section className="nx-inbox-thread" aria-label="Project conversation">
      <h3>Conversation</h3>
      {loadError ? (
        <div role="alert">The conversation could not load.{" "}
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => { setLoadError(false); setAttempt((n) => n + 1); }}>Retry conversation</button>
        </div>
      ) : !thread ? <p role="status">Loading conversation…</p> : (
        <>
          {thread.replies.length ? (
            <ol className="nx-thread-replies" aria-live="polite">
              {thread.replies.map((reply) => (
                <li key={reply.id}>
                  <b>{reply.author}</b>{" "}<time dateTime={reply.at}>{fmtDay(dayKeyInZone(reply.at), { year: false })} · {fmtTime(reply.at)}</time>
                  <p>{reply.text}</p>
                </li>
              ))}
            </ol>
          ) : <p className="nx-muted">No replies yet.</p>}
          {!readOnly && thread.canReply && (
            <form onSubmit={send}>
              <label className="nx-field">
                <span className="nx-field-label">Reply to this update</span>
                <textarea className="nx-input" rows={3} maxLength={2000} value={draft} readOnly={sending}
                  onChange={(event) => { replyId.current = undefined; setDraft(event.target.value); }} />
              </label>
              {sendError && <p className="nx-error" role="alert">{sendError}</p>}
              <button type="submit" className="nx-btn nx-btn-primary" disabled={sending || !draft.trim()}>{sending ? "Sending…" : "Send reply"}</button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
