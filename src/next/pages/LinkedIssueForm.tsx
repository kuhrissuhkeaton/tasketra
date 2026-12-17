import { useState } from "react";
import { api, type Issue, type Risk } from "../../lib/api";
import { LEVEL_LABEL, SEVERITY_LABEL } from "../risks";

export function LinkedIssueForm({ projectId, risk, onCreated }: {
  projectId: string;
  risk: Risk;
  onCreated: (issue: Issue) => void;
}) {
  const [title, setTitle] = useState(risk.title.slice(0, 250));
  const [description, setDescription] = useState("");
  const [owner, setOwner] = useState(risk.owner_name?.slice(0, 200) ?? "");
  const [severity, setSeverity] = useState<Issue["severity"]>(risk.impact);
  const [requestId] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const { issue } = await api.createLinkedIssue(projectId, risk.id, requestId, title.trim(), description.trim(), severity, owner.trim());
      onCreated(issue);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The linked issue could not be created. Try again.");
      setSaving(false);
    }
  }

  return (
    <details className="nx-linked-issue">
      <summary>Create linked issue</summary>
      <form aria-label="Create linked issue" onSubmit={submit}>
        <p className="nx-hint">Original risk assessment · {LEVEL_LABEL[risk.probability]} likelihood · {LEVEL_LABEL[risk.impact]} impact</p>
        <div className="nx-edit-grid">
          <label className="nx-field">
            <span className="nx-field-label">Issue title</span>
            <input className="nx-input" required maxLength={250} value={title} disabled={saving} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Issue owner</span>
            <input className="nx-input" maxLength={200} value={owner} disabled={saving} onChange={(e) => setOwner(e.target.value)} />
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Issue severity</span>
            <select className="nx-input" value={severity} disabled={saving} onChange={(e) => setSeverity(e.target.value as Issue["severity"])}>
              {Object.entries(SEVERITY_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
        <label className="nx-field">
          <span className="nx-field-label">What happened?</span>
          <textarea className="nx-input" rows={3} maxLength={5000} value={description} disabled={saving}
            onChange={(e) => setDescription(e.target.value)} />
        </label>
        {error && <p className="nx-error" role="alert">{error}</p>}
        <button type="submit" className="nx-btn nx-btn-primary" disabled={saving || !title.trim()}>{saving ? "Creating…" : "Create issue"}</button>
      </form>
    </details>
  );
}
