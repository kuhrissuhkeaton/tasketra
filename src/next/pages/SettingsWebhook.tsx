import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Project } from "../../lib/api";
import { NEXT_BASE } from "../nav";
import { useToast } from "../Toast";

/**
 * Settings: one webhook address for the account. Projects you created can
 * send what happens in them to it; each project switches that on in its
 * own Project settings. Replaces the classic Connections tab.
 */
export function WebhookCard() {
  const toast = useToast();
  const [saved, setSaved] = useState<string | null | undefined>(undefined);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<"save" | "remove" | "test" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    api.getWebhookSettings()
      .then((r) => { setSaved(r.webhook_url); setDraft(r.webhook_url ?? ""); })
      .catch(() => setFailed(true));
  }
  useEffect(load, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const url = draft.trim();
    if (!url) { setError("Paste the address your other tool gave you."); return; }
    setBusy("save");
    setError(null);
    setResult(null);
    try {
      const r = await api.setWebhookSettings(url);
      setSaved(r.webhook_url);
      setDraft(r.webhook_url ?? "");
      toast.show({ title: "Webhook saved", detail: "Send a test to check it, then switch it on for a project in its Project settings." });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "We couldn't save that address. Try again in a moment.");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("remove");
    setError(null);
    setResult(null);
    try {
      await api.setWebhookSettings("");
      setSaved(null);
      setDraft("");
      toast.show({ title: "Webhook removed", detail: "Nothing will be sent until you add an address again." });
    } catch {
      setError("We couldn't remove it. Try again in a moment.");
    } finally {
      setBusy(null);
    }
  }

  async function sendTest() {
    setBusy("test");
    setError(null);
    setResult(null);
    try {
      const r = await api.testWebhook();
      setResult(r.delivered
        ? { ok: true, text: "Test sent. Your other tool accepted it, so look there for a message that says “Tasketra test: your webhook is working.”" }
        : { ok: false, text: r.error ?? "The test didn't arrive. Check the address and try again." });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error && err.message ? err.message : "We couldn't send the test just now. Try again in a moment." });
    } finally {
      setBusy(null);
    }
  }

  const changed = draft.trim() !== (saved ?? "");

  return (
    <section className="nx-card nx-card-pad nx-webhook" aria-labelledby="nx-set-webhook" id="nx-set-webhook-card">
      <h2 className="nx-settings-title" id="nx-set-webhook">Webhook</h2>
      <p>Send what happens in your projects to another tool, such as Zapier, Make or a Slack channel. Each change, like a new task or a decision made, arrives as a short message with one readable line.</p>
      <p className="nx-muted">For Slack, create an Incoming Webhook in Slack and paste its address here. This one address is used by every project you created; switch it on for each project in its Project settings.</p>
      {failed ? (
        <p className="nx-error" role="alert">We couldn't load your webhook just now. <button type="button" className="nx-linkbtn" onClick={load}>Try again</button></p>
      ) : saved === undefined ? (
        <p className="nx-muted" role="status">Loading...</p>
      ) : (
        <form onSubmit={save} noValidate>
          <label className="nx-field-label" htmlFor="nx-webhook-url">Webhook address</label>
          <div className="nx-psettings-row">
            <input id="nx-webhook-url" className="nx-input" type="url" inputMode="url" autoComplete="off" spellCheck={false}
              placeholder="https://hooks.zapier.com/..." value={draft} onChange={(e) => setDraft(e.target.value)}
              aria-invalid={error ? true : undefined} aria-describedby={error ? "nx-webhook-error" : undefined} />
            <button type="submit" className="nx-btn nx-btn-primary" disabled={busy !== null || !changed}>{busy === "save" ? "Saving..." : "Save address"}</button>
          </div>
          {error && <p className="nx-error" id="nx-webhook-error" role="alert">{error}</p>}
          {saved && (
            <div className="nx-confirm-actions nx-webhook-actions">
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy !== null || changed} onClick={sendTest}>{busy === "test" ? "Sending..." : "Send a test"}</button>
              <button type="button" className="nx-btn nx-btn-outline" disabled={busy !== null} onClick={remove}>{busy === "remove" ? "Removing..." : "Remove address"}</button>
            </div>
          )}
          {saved && changed && <p className="nx-muted">Save the new address before sending a test.</p>}
          <div role="status" aria-live="polite">
            {result && <p className={result.ok ? "nx-webhook-ok" : "nx-error"}>{result.ok ? "✓ " : ""}{result.text}</p>}
          </div>
        </form>
      )}
    </section>
  );
}

/**
 * Project settings: whether this project sends its changes to its creator's
 * webhook. Only the person who created the project can switch it.
 */
export function ProjectWebhookCard({ project, canSwitch, onChanged }: { project: Project; canSwitch: boolean; onChanged: (on: boolean) => void }) {
  const toast = useToast();
  const on = project.webhook_enabled === true;
  const [address, setAddress] = useState<string | null | undefined>(canSwitch ? undefined : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!canSwitch) return;
    api.getWebhookSettings().then((r) => setAddress(r.webhook_url)).catch(() => setAddress(null));
  }, [canSwitch]);

  async function flip() {
    const next = !on;
    setBusy(true);
    setError(null);
    try {
      await api.setProjectWebhookEnabled(project.id, next);
      onChanged(next);
      toast.show({ title: next ? "Webhook on" : "Webhook off", detail: next ? "Changes in this project are now sent to your webhook." : "This project no longer sends changes to your webhook." });
    } catch {
      setError("We couldn't change that. Nothing was changed. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-ps-webhook" id="nx-ps-webhook-card">
      <h2 className="nx-settings-title" id="nx-ps-webhook">Webhook</h2>
      <p>Sends each change in this project, like a new task or a decision made, to another tool such as Zapier, Make or Slack.</p>
      <p className="nx-webhook-state"><strong>{on ? "On" : "Off"}</strong>{on ? ": changes are being sent." : ": nothing is being sent."}</p>
      {!canSwitch ? (
        <p className="nx-muted">Only the person who created this project can change this.</p>
      ) : address === undefined ? (
        <p className="nx-muted" role="status">Loading...</p>
      ) : !address && !on ? (
        <p className="nx-muted">First add a webhook address in <Link to={`${NEXT_BASE}/settings#nx-set-webhook-card`}>Settings</Link>.</p>
      ) : (
        <>
          {error && <p className="nx-error" role="alert">{error}</p>}
          <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={flip}>
            {busy ? "Saving..." : on ? "Stop sending" : "Start sending"}
          </button>
          {address && <p className="nx-muted nx-webhook-to">Sends to the address in your <Link to={`${NEXT_BASE}/settings#nx-set-webhook-card`}>Settings</Link>.</p>}
        </>
      )}
    </section>
  );
}
