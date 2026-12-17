import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { HELP_QUESTIONS, HELP_STEPS, HELP_TOPICS, readHelpProgress, saveHelpProgress, searchHelp, type HelpTopic } from "../help";
import { GUIDES, RECENTLY_ADDED } from "../guides";
import { NEXT_BASE } from "../nav";
import { ShortcutList } from "../ShortcutsDialog";
import { useToast } from "../Toast";

/** Help (mockups R19, R27): a short path to follow, shortcuts, answers, and a way to ask us. */
export default function Help() {
  useDocumentTitle("Help");
  const { hash } = useLocation();
  const { user } = useAuth();
  useEffect(() => {
    if (hash) {
      const target = hash === "#nx-help-moved" ? "nx-help-path" : hash.slice(1);
      const section = document.getElementById(target);
      if (section instanceof HTMLDetailsElement) {
        section.open = true;
        section.querySelector("summary")?.focus({ preventScroll: true });
      }
      section?.scrollIntoView?.({ block: "start" });
    }
  }, [hash]);
  return (
    <>
      <div className="nx-page-head">
        <div>
          <h1 className="nx-h1">Help Center</h1>
        </div>
      </div>
      <HelpSearch />
      <nav className="nx-help-nav" aria-label="Help Center sections">
        <Link to="#nx-help-path">Setup</Link>
        <Link to="#nx-help-faq">Common questions</Link>
        <Link to="#nx-help-guides">Guides</Link>
        <Link to="#nx-help-new">What's new</Link>
        <Link to="#nx-help-keys">Keyboard shortcuts</Link>
      </nav>
      <div className="nx-help">
        <SetupChecklist key={user?.id ?? ""} userId={user?.id ?? ""} />

        <section className="nx-card nx-card-pad" aria-labelledby="nx-help-keys">
          <h2 className="nx-settings-title" id="nx-help-keys">Keyboard shortcuts</h2>
          <p className="nx-muted">Optional and fast. Press <kbd>?</kbd> anywhere to see this list.</p>
          <ShortcutList />
        </section>

        <section className="nx-card nx-card-pad" aria-labelledby="nx-help-faq">
          <h2 className="nx-settings-title" id="nx-help-faq">Common questions</h2>
          <div className="nx-faq">
            {HELP_QUESTIONS.map((x) => (
              <details key={x.id} id={`nx-help-question-${x.id}`} className="nx-faq-item">
                <summary>{x.q}</summary>
                <p>{x.a}</p>
                {"steps" in x && <ol>{x.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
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

function HelpSearch() {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<HelpTopic | "">("");
  const active = Boolean(query.trim() || topic);
  const results = active ? searchHelp(query, topic) : [];

  return (
    <section className="nx-card nx-card-pad nx-help-search" aria-label="Help search">
      <div className="nx-help-search-fields">
        <div className="nx-field">
          <label className="nx-field-label" htmlFor="nx-help-query">Search Help</label>
          <input type="search" id="nx-help-query" className="nx-input" value={query}
            onChange={(event) => setQuery(event.target.value)} placeholder="Try assigning tasks or inviting a teammate" />
        </div>
        <div className="nx-field">
          <label className="nx-field-label" htmlFor="nx-help-topic">Topic</label>
          <select id="nx-help-topic" className="nx-input" value={topic}
            onChange={(event) => setTopic(event.target.value as HelpTopic | "")}>
            <option value="">All topics</option>
            {HELP_TOPICS.map((name) => <option key={name}>{name}</option>)}
          </select>
        </div>
      </div>
      {active && (
        <>
          <p className="nx-muted" role="status">
            {results.length ? `${results.length} ${results.length === 1 ? "result" : "results"}` : "No matches. Try a shorter search or choose All topics."}
          </p>
          {results.length > 0 && (
            <ul className="nx-guide-cards" aria-label="Help search results">
              {results.map((result) => (
                <li key={result.href}>
                  <Link to={result.href}><b>{result.title}</b></Link>
                  <span className="nx-fine">{result.kind} · {result.topic}</span>
                  <span className="nx-muted">{result.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function SetupChecklist({ userId }: { userId: string }) {
  const [done, setDone] = useState(() => readHelpProgress(userId));
  const next = HELP_STEPS.find((step) => !done.includes(step.id));

  function update(id: string, checked: boolean) {
    const completed = checked ? [...done, id] : done.filter((step) => step !== id);
    setDone(completed);
    saveHelpProgress(userId, completed);
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-help-path">
      <h2 className="nx-settings-title" id="nx-help-path">Find your way around</h2>
      <div className="nx-help-progress">
        <p id="nx-help-progress-label">{done.length} of {HELP_STEPS.length} steps complete</p>
        <progress aria-labelledby="nx-help-progress-label" value={done.length} max={HELP_STEPS.length} />
        <p className="nx-muted" aria-live="polite">{next ? `Next up: ${next.title}` : "You finished the setup checklist."}</p>
      </div>
      <ol className="nx-help-steps">
        {HELP_STEPS.map((step, index) => (
          <li key={step.id} id={`nx-help-step-${step.id}`} className="nx-help-step">
            <span className="nx-help-num" aria-hidden="true">{index + 1}</span>
            <div className="nx-help-step-text">
              <label className="nx-help-check">
                <input type="checkbox" checked={done.includes(step.id)} onChange={(event) => update(step.id, event.target.checked)} />
                <b>{step.title}</b>
              </label>
              <span className="nx-muted">{step.blurb}</span>
            </div>
            <Link className="nx-btn nx-btn-outline nx-help-step-action" to={step.to} aria-label={`${step.action} (step ${index + 1})`}>{step.action}</Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

const MAX = 4000;

function AskCard() {
  const toast = useToast();
  const { pathname } = useLocation();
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
      toast.show({ title: "Thanks, we got it", detail: "We read every message." });
    } catch {
      setError("Your message did not send. It is still in the box, so try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="nx-card nx-card-pad" onSubmit={send} noValidate aria-labelledby="nx-help-ask">
      <h2 className="nx-settings-title" id="nx-help-ask">Ask us or tell us something</h2>
      <p className="nx-muted">A question, something that confused you, or an idea. A person reads every message.</p>
      <label className="nx-field">
        <span className="nx-field-label">Your message</span>
        <textarea
          className="nx-input nx-help-text"
          rows={5}
          value={message}
          onChange={(e) => { setMessage(e.target.value); setSent(false); }}
          aria-describedby="nx-help-ask-count"
        />
        <span className="nx-fine" id="nx-help-ask-count">{message.length > MAX - 400 ? `${MAX - message.length} characters left.` : "If you asked something, we reply by email."}</span>
      </label>
      {error && <p className="nx-error" role="alert">{error}</p>}
      {sent && <p className="nx-muted" role="status">Sent. Thank you.</p>}
      <div><button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>{busy ? "Sending…" : "Send"}</button></div>
    </form>
  );
}
