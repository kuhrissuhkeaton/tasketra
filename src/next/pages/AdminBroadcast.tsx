import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type BroadcastProgress } from "../../lib/api";
import { Modal } from "../../components/Modal";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtMoment } from "../../lib/format";
import { ADMIN_BASE } from "./Admin";

/**
 * Email founding members, in the new look (v256). Same steps and the same
 * server calls as the classic page: write, send yourself a test, confirm,
 * then send in small batches with progress; a repeat of the same message
 * within a day asks again; failed sends can be retried.
 */

const DEFAULT_SUBJECT = "Thank you for being one of the first 100";
const DEFAULT_BODY = `Hi {first_name},

You're one of the first 100 people using Tasketra, and we want to say thank you. You picked up a brand-new tool from a small team and gave it a real try. That matters more than you probably know.

A heads-up on what to expect: Tasketra changes almost every day right now. We're building it alongside the people who use it, so your feedback goes straight into what ships. When something breaks, we fix it as fast as we can. When someone says "I wish it did this," we check what the app does today, and if it's a real gap, it gets built. Founding member feedback has already led to tasks linked to roadmap phases, richer stakeholder tracking, project templates, a RACI chart, printable risk matrices, and read-only share links.

So if something looks different next week, that's why. And if something breaks or bothers you, hit reply and tell us. One line is plenty. We read every one.

Your founding spot is free Pro, forever. That doesn't change. No card, no catch.

Thank you for building this with us.

-- The Tasketra team`;

type Ask = { kind: "send" } | { kind: "again"; message: string };

const msg = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

export default function Broadcast() {
  useDocumentTitle("Email founding members");
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [body, setBody] = useState(DEFAULT_BODY);
  const [holdCheckin, setHoldCheckin] = useState(true);
  const [audience, setAudience] = useState<number | null>(null);
  const [recent, setRecent] = useState<BroadcastProgress[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<BroadcastProgress | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const stop = useRef(false);

  const load = useCallback(async () => {
    try {
      const o = await api.adminBroadcastOverview();
      setAudience(o.audience);
      setRecent(o.recent);
    } catch {
      setError("We could not load the founding member count. Check your connection and reload the page.");
    }
  }, []);
  useEffect(() => { stop.current = false; load(); return () => { stop.current = true; }; }, [load]);

  async function sendTest() {
    setError(null); setNotice(null); setBusy(true);
    try {
      const r = await api.adminBroadcastTest(subject, body);
      setNotice(`Test sent to ${r.sentTo}. Check your inbox before sending to everyone.`);
    } catch (err) {
      setError(msg(err, "We could not send the test. Try again in a moment."));
    } finally { setBusy(false); }
  }

  // Sends run in small batches; keep asking for the next one until none are left.
  async function drive(first: { progress: BroadcastProgress; rateLimited: boolean }) {
    let current = first;
    setProgress(current.progress);
    while (!stop.current && current.progress.pending > 0) {
      await new Promise((r) => setTimeout(r, current.rateLimited ? 4000 : 300));
      current = await api.adminBroadcastContinue(current.progress.id);
      setProgress(current.progress);
    }
    return current.progress;
  }

  async function send(force: boolean) {
    setAsk(null);
    setError(null); setNotice(null); setBusy(true);
    try {
      const done = await drive(await api.adminBroadcastSend(subject, body, holdCheckin, force));
      setNotice(done.failed > 0 ? `Sent to ${done.sent}. ${done.failed} could not be sent.` : `Sent to ${done.sent} founding members.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setAsk({ kind: "again", message: err.message });
      else setError(msg(err, "Sending stopped. Reload to see how far it got."));
    } finally { setBusy(false); load(); }
  }

  async function retry(id: string) {
    setError(null); setNotice(null); setBusy(true);
    try {
      const done = await drive(await api.adminBroadcastContinue(id, true));
      setNotice(done.failed > 0 ? `${done.failed} still could not be sent.` : "Everyone has it now.");
    } catch (err) {
      setError(msg(err, "We could not retry. Try again in a moment."));
    } finally { setBusy(false); load(); }
  }

  const people = `${audience ?? "all"} founding member${audience === 1 ? "" : "s"}`;
  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${ADMIN_BASE}/founding-members`}>Founding members</Link></p>
          <h1 className="nx-h1">Email founding members</h1>
          {audience !== null && <p className="nx-lede">{audience} will receive it.</p>}
        </div>
      </div>

      <p className="nx-muted nx-admin-intro">
        Goes to founding members with a confirmed email who haven't unsubscribed, from Tasketra, with replies coming to you.
        Use {"{first_name}"} for their first name ("there" if we don't have one). A short line with an Unsubscribe link is
        added at the bottom automatically.
      </p>

      {error && <p className="nx-error nx-admin-notice" role="alert">{error}</p>}
      {notice && <p className="nx-ok nx-admin-notice" role="status">{notice}</p>}

      <section className="nx-card nx-card-pad nx-admin-compose" aria-labelledby="nx-bc-title">
        <h2 className="nx-settings-title" id="nx-bc-title">Write the email</h2>
        <label className="nx-field">
          <span className="nx-field-label">Subject</span>
          <input id="broadcast-subject" className="nx-input" type="text" maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} disabled={busy} />
        </label>
        <label className="nx-field">
          <span className="nx-field-label">Message</span>
          <textarea id="broadcast-body" className="nx-input nx-admin-body" rows={18} value={body} onChange={(e) => setBody(e.target.value)} disabled={busy} />
        </label>
        <label className="nx-check-row nx-admin-hold">
          <input type="checkbox" checked={holdCheckin} onChange={(e) => setHoldCheckin(e.target.checked)} disabled={busy} />
          Hold the automatic "How's Tasketra working for you?" check-in for about a week for everyone who gets this
        </label>
        <div className="nx-admin-tool-btns">
          <button type="button" className="nx-btn nx-btn-outline" onClick={sendTest} disabled={busy}>Send a test to me</button>
          <button type="button" className="nx-btn nx-btn-primary" onClick={() => { setNotice(null); setAsk({ kind: "send" }); }} disabled={busy || !audience}>
            {busy ? "Sending…" : `Send to ${audience ?? "…"} founding members`}
          </button>
        </div>
        {progress && (
          <p role="status" className="nx-admin-progress">
            Sent {progress.sent} of {progress.total}{progress.failed > 0 ? `, ${progress.failed} failed` : ""}{progress.pending > 0 ? `, ${progress.pending} to go…` : ""}
          </p>
        )}
      </section>

      {recent.length > 0 && (
        <section className="nx-card nx-card-pad nx-admin-compose" aria-labelledby="nx-bc-past">
          <h2 className="nx-settings-title" id="nx-bc-past">Past sends</h2>
          <ul className="nx-admin-list">
            {recent.map((b) => (
              <li key={b.id}>
                <span><strong>{b.subject}</strong> <span className="nx-muted">· {fmtMoment(b.created_at, null, { dayOnly: true })}</span></span>
                <span className="nx-admin-past">
                  <span>{b.sent} of {b.total} sent{b.failed > 0 ? `, ${b.failed} failed` : ""}{b.pending > 0 ? `, ${b.pending} not sent yet` : ""}</span>
                  {b.failed > 0 && <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => retry(b.id)} disabled={busy}>Retry failed</button>}
                  {b.pending > 0 && <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => retry(b.id)} disabled={busy}>Finish sending</button>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ask && (
        <Modal look="next" title={ask.kind === "send" ? "Send this email now?" : "Send it again?"} onClose={() => setAsk(null)}>
          {ask.kind === "send" ? (
            <p>Send "{subject}" to {people} now? This can't be undone. Send yourself a test first if you haven't.</p>
          ) : (
            <p>{ask.message} Send it again anyway?</p>
          )}
          <div className="nx-confirm-actions">
            <button type="button" className="nx-btn nx-btn-primary" onClick={() => send(ask.kind === "again")}>
              {ask.kind === "send" ? "Send" : "Send again"}
            </button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => setAsk(null)} data-autofocus>Not yet</button>
          </div>
        </Modal>
      )}
    </>
  );
}
