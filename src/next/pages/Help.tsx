import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { HELP_QUESTIONS, HELP_STEPS, WHERE_MOVED } from "../help";
import { GUIDES, RECENTLY_ADDED } from "../guides";
import { NEXT_BASE } from "../nav";
import { ShortcutList } from "../ShortcutsDialog";
import { useToast } from "../Toast";

/** Help (mockups R19, R27): a short path to follow, shortcuts, answers, and a way to ask us. */
export default function Help() {
  useDocumentTitle("Help");
  const { hash } = useLocation();
  const isPreview = import.meta.env.VITE_HOME_PREVIEW === "1";
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [hash]);
  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">Help</p>
          <h1 className="nx-h1">Help</h1>
          <p className="nx-lede">A short path to follow, quick answers, guides, what's new, and a way to reach us.</p>
        </div>
      </div>
      <div className="nx-help">
        <section className="nx-card nx-card-pad" id="nx-help-moved" aria-labelledby="nx-help-moved-title" tabIndex={-1}>
          <h2 className="nx-settings-title" id="nx-help-moved-title">Where things moved</h2>
          <p className="nx-muted">{isPreview ? "Find the current home for features from the earlier design." : "Tasketra has one design now. Everything you made is here."}</p>
          <ul className="nx-settings-links">
            {WHERE_MOVED.map((m) => (
              <li key={m.was}>
                <span>{m.was === m.now ? m.was : <>{m.was} {/ and /.test(m.was) ? "are" : "is"} now <b>{m.now}</b></>}</span>
                {isPreview && (m.to === "/billing" || m.to.endsWith("#nx-set-founding"))
                  ? <span className="nx-muted">Outside this preview</span>
                  : <Link className="nx-btn nx-btn-outline" to={m.to} aria-label={`Open ${m.now.replace(/^part of /, "")}`}>Open</Link>}
              </li>
            ))}
          </ul>
        </section>

        <section className="nx-card nx-card-pad" aria-labelledby="nx-help-path">
          <h2 className="nx-settings-title" id="nx-help-path">Find your way around</h2>
          <p className="nx-muted">Start at step 1 and follow the path, or jump to any step.</p>
          <ol className="nx-help-steps">
            {HELP_STEPS.map((s, i) => (
              <li key={s.title} className="nx-help-step">
                <span className="nx-help-num" aria-hidden="true">{i + 1}</span>
                <div className="nx-help-step-text">
                  <b>{s.title}</b>
                  <span className="nx-muted">{s.blurb}</span>
                </div>
                {isPreview && s.to === "/projects/new"
                  ? <span className="nx-muted">Outside this preview</span>
                  : <Link className="nx-btn nx-btn-outline" to={s.to} aria-label={`${s.action} (step ${i + 1})`}>{s.action}</Link>}
              </li>
            ))}
          </ol>
        </section>

        <section className="nx-card nx-card-pad" aria-labelledby="nx-help-keys">
          <h2 className="nx-settings-title" id="nx-help-keys">Keyboard shortcuts</h2>
          <p className="nx-muted">Optional and fast. Press <kbd>?</kbd> anywhere to see this list.</p>
          <ShortcutList />
        </section>

        <section className="nx-card nx-card-pad" aria-labelledby="nx-help-faq">
          <h2 className="nx-settings-title" id="nx-help-faq">Common questions</h2>
          <div className="nx-faq">
            {HELP_QUESTIONS.map((x) => (
              <details key={x.q} className="nx-faq-item">
                <summary>{x.q}</summary>
                <p>{x.a}</p>
              </details>
            ))}
          </div>
        </section>

        <AskCard />

        <section className="nx-card nx-card-pad" id="nx-help-guides" aria-labelledby="nx-help-guides-title" tabIndex={-1}>
          <h2 className="nx-settings-title" id="nx-help-guides-title">Guides</h2>
          <p className="nx-muted">Short reading on running a project well, a few minutes each.</p>
          <ul className="nx-guide-cards">
            {GUIDES.map((g) => (
              <li key={g.slug}>
                <Link to={`${NEXT_BASE}/help/guides/${g.slug}`}><b>{g.title}</b></Link>
                <span className="nx-muted">{g.blurb}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="nx-card nx-card-pad" id="nx-help-new" aria-labelledby="nx-help-new-title" tabIndex={-1}>
          <h2 className="nx-settings-title" id="nx-help-new-title">Recently added</h2>
          <ul className="nx-recent">
            {RECENTLY_ADDED.map((r) => (
              <li key={r.title}>
                <b>{r.title}</b>
                <span>{r.text}</span>
                <span className="nx-fine">{r.when}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

const MAX = 4000;

function AskCard() {
  const toast = useToast();
  const { pathname } = useLocation();
  const isPreview = import.meta.env.VITE_HOME_PREVIEW === "1";
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = message.trim();
    if (!text) { setError("Write a few words first."); return; }
    if (text.length > MAX) { setError(`Keep it under ${MAX} characters.`); return; }
    setError(null);
    setBusy(true);
    try {
      await api.submitFeedback(text, pathname);
      setMessage("");
      setSent(true);
      toast.show(isPreview ? { title: "Sample feedback saved" } : { title: "Thanks, we got it", detail: "We read every message." });
    } catch {
      setError(isPreview ? "Your sample message did not save. It is still in the box." : "Your message did not send. It is still in the box, so try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="nx-card nx-card-pad" onSubmit={send} noValidate aria-labelledby="nx-help-ask">
      <h2 className="nx-settings-title" id="nx-help-ask">Ask us or tell us something</h2>
      <p className="nx-muted">{isPreview ? "Try a sample question or suggestion. It will stay in the private preview." : "A question, something that confused you, or an idea. A person reads every message."}</p>
      <label className="nx-field">
        <span className="nx-field-label">Your message</span>
        <textarea
          className="nx-input nx-help-text"
          rows={5}
          value={message}
          onChange={(e) => { setMessage(e.target.value); setSent(false); }}
          aria-describedby="nx-help-ask-count"
        />
        <span className="nx-fine" id="nx-help-ask-count">{message.length > MAX - 400 ? `${MAX - message.length} characters left.` : isPreview ? "Use sample text here." : "If you asked something, we reply by email."}</span>
      </label>
      {error && <p className="nx-error" role="alert">{error}</p>}
      {sent && <p className="nx-muted" role="status">{isPreview ? "Saved in the preview." : "Sent. Thank you."}</p>}
      <div><button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>{isPreview ? (busy ? "Saving…" : "Save sample feedback") : busy ? "Sending…" : "Send"}</button></div>
    </form>
  );
}
