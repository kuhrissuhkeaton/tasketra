import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type UserTemplate } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { NEXT_BASE } from "../nav";
import { projectHref } from "../project";
import { startOptions } from "../templates";

/**
 * Pick a starting point (mockups U2 and R16). Two required things: a name
 * and a starting point. Everything else is editable afterwards.
 */
export default function NewProject() {
  useDocumentTitle("New project");
  const { user } = useAuth();
  const navigate = useNavigate();
  const [saved, setSaved] = useState<UserTemplate[]>([]);
  const options = useMemo(() => startOptions(saved), [saved]);
  const [selectedId, setSelectedId] = useState(options[0].id);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Saved templates are a bonus: if they cannot load, the built-ins still work.
  useEffect(() => { api.listUserTemplates().then((d) => setSaved(d.templates)).catch(() => {}); }, []);

  const selected = options.find((o) => o.id === selectedId) ?? options[0];
  const paused = user?.plan === "paused";
  // No free tier (Dec 6-7 offer): an account with no trial or plan starts the
  // trial to create its own projects; invited projects keep working.
  const needsTrial = user?.plan === "free" && import.meta.env.VITE_HOME_PREVIEW !== "1";

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Give your project a name."); document.getElementById("nx-project-name")?.focus(); return; }
    setBusy(true);
    setError(null);
    try {
      const { project } = await api.createProject(name.trim(), undefined, false, selected.id ? { template: selected.id } : undefined);
      navigate(projectHref(project.id), { replace: true });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "We could not create the project. Please try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects`}>Projects</Link> / New project</p>
          <h1 className="nx-h1">Pick a starting point</h1>
          <p className="nx-lede">Everything is editable. A template just saves you the blank page.</p>
        </div>
      </div>

      {paused && (
        <p className="nx-card nx-card-pad" role="status">Your account is paused, so new projects cannot be added until you subscribe.</p>
      )}

      {needsTrial && (
        <section className="nx-card nx-card-pad" role="status" aria-labelledby="nx-needs-trial">
          <h2 className="nx-card-head-title" id="nx-needs-trial">Start your free trial to create projects</h2>
          <p style={{ margin: "6px 0 16px" }}>14 days free, then $29 a month or $290 a year. You can keep working in the projects you were invited to.</p>
          <a className="nx-btn nx-btn-primary" href="/app/billing">Start your 14-day free trial</a>
        </section>
      )}

      {!paused && !needsTrial && (
        <div className="nx-split">
          <fieldset className="nx-choices">
            <legend className="nx-sr-only">Starting point</legend>
            {options.map((o) => (
              <label key={o.id || "blank"} className={`nx-choice${o.id === selected.id ? " nx-choice-on" : ""}`}>
                <input type="radio" name="start" value={o.id} checked={o.id === selected.id} onChange={() => setSelectedId(o.id)} className="nx-sr-only" />
                <span className="nx-choice-name">{o.name}</span>
                <span className="nx-choice-meta">{o.meta}</span>
                <span className="nx-choice-blurb">{o.blurb}</span>
                {o.id === selected.id && <span className="nx-choice-tag">Selected</span>}
              </label>
            ))}
          </fieldset>

          <form className="nx-card nx-card-pad nx-preview" onSubmit={create} aria-labelledby="nx-preview-title" noValidate>
            <p className="nx-eyebrow">Preview</p>
            <h2 className="nx-preview-title" id="nx-preview-title">{selected.name}</h2>
            <p className="nx-muted">{selected.includes}</p>
            {selected.phases.length > 0 && (
              <ol className="nx-steps">
                {selected.phases.map((p, i) => (
                  <li key={p} style={{ display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: "0.625rem", alignItems: "baseline" }}>
                    <span className="nx-step-num" aria-hidden="true">{i + 1}</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ol>
            )}
            {error && <p className="nx-error" role="alert">{error}</p>}
            <label className="nx-field">
              <span className="nx-field-label">Project name</span>
              <input id="nx-project-name" className="nx-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required aria-required="true" aria-invalid={error === "Give your project a name." || undefined} autoComplete="off" />
            </label>
            <button type="submit" className="nx-btn nx-btn-primary" style={{ width: "100%" }} disabled={busy}>
              {busy ? "Creating..." : selected.id ? "Use this template" : "Create blank project"}
            </button>
            <p className="nx-fine">About 1 minute</p>
          </form>
        </div>
      )}
    </>
  );
}
