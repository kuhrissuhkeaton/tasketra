import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type UserTemplate } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { APPROACH_LABEL, type ProjectApproach } from "../../lib/projectView";
import { useDocumentTitle } from "../../lib/documentTitle";
import { NEXT_BASE } from "../nav";
import { projectHref } from "../project";
import { startOptions, type StartOption } from "../templates";

type TemplateSource = "all" | "builtin" | "saved";

/**
 * Pick a starting point (mockups U2 and R16). Two required things: a name
 * and a starting point. Everything else is editable afterwards.
 */
export default function NewProject() {
  useDocumentTitle("New project");
  const { user } = useAuth();
  const navigate = useNavigate();
  const [saved, setSaved] = useState<UserTemplate[]>([]);
  const [savedStatus, setSavedStatus] = useState<"loading" | "ready" | "error">("loading");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<TemplateSource>("all");
  const [approach, setApproach] = useState<"all" | ProjectApproach>("all");
  const options = useMemo(() => startOptions(saved), [saved]);
  const [selectedId, setSelectedId] = useState(options[0].id);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Saved templates are a bonus: if they cannot load, the built-ins still work.
  useEffect(() => {
    let active = true;
    api.listUserTemplates().then(({ templates }) => {
      if (!active) return;
      setSaved(templates);
      setSavedStatus("ready");
    }).catch(() => { if (active) setSavedStatus("error"); });
    return () => { active = false; };
  }, []);

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = options.filter((option) => {
    if (option.kind === "blank") return true;
    if (source !== "all" && source !== option.kind) return false;
    if (approach !== "all" && approach !== option.approach) return false;
    const searchable = [option.name, option.blurb, option.includes, ...option.phases].join(" ").toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
  const selected = visible.find((option) => option.id === selectedId);
  const count = visible.length - 1;
  const filtering = Boolean(terms.length || source !== "all" || approach !== "all");
  const savedMessage = source === "builtin" || approach !== "all" || (count > 0 && source === "all") ? null
    : savedStatus === "loading" ? "Loading saved templates…"
    : savedStatus === "error" ? "Saved templates couldn’t load. You can still use a built-in template."
    : source === "saved" && saved.length === 0 ? "Templates you save from Project Settings will appear here."
    : null;

  function choose(option: StartOption) {
    setSelectedId(option.id);
    setError(null);
  }
  const paused = user?.plan === "paused";
  // No free tier (Dec 6-7 offer): an account with no trial or plan starts the
  // trial to create its own projects; invited projects keep working.
  const needsTrial = user?.plan === "free";

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || busy) return;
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
        <>
          <div className="nx-toolbar nx-template-filters">
            <label className="nx-field">
              <span className="nx-field-label">Search templates</span>
              <input type="search" className="nx-input" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or keyword" disabled={busy} />
            </label>
            <label className="nx-field">
              <span className="nx-field-label">Template source</span>
              <select className="nx-input" value={source} disabled={busy} onChange={(e) => setSource(e.target.value as TemplateSource)}>
                <option value="all">All templates</option>
                <option value="builtin">Built-in templates</option>
                <option value="saved">My templates</option>
              </select>
            </label>
            <label className="nx-field">
              <span className="nx-field-label">Approach</span>
              <select className="nx-input" value={approach} disabled={busy}
                onChange={(e) => setApproach(e.target.value as "all" | ProjectApproach)}>
                <option value="all">All approaches</option>
                {Object.entries(APPROACH_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            {filtering && <button type="button" className="nx-btn nx-btn-outline" disabled={busy}
              onClick={() => { setQuery(""); setSource("all"); setApproach("all"); }}>Clear filters</button>}
          </div>
          {(savedMessage || filtering) && <p className="nx-hint nx-template-results" role="status">
            {savedMessage ?? (count === 0 ? "No templates match your filters." : `${count} ${count === 1 ? "template" : "templates"} found`)}
          </p>}
          <div className="nx-split">
            <fieldset className="nx-choices">
              <legend className="nx-sr-only">Starting point</legend>
              {visible.map((o) => (
                <label key={o.id || "blank"} className={`nx-choice${o.id === selected?.id ? " nx-choice-on" : ""}`}>
                  <input type="radio" name="start" value={o.id} checked={o.id === selected?.id} disabled={busy} onChange={() => choose(o)} className="nx-sr-only" />
                  <span className="nx-choice-name">{o.name}</span>
                  <span className="nx-choice-meta">{o.kind === "saved" && "My template · "}{o.approach && `${APPROACH_LABEL[o.approach]} · `}{o.meta}</span>
                  <span className="nx-choice-blurb">{o.blurb}</span>
                  {o.id === selected?.id && <span className="nx-choice-tag">Selected</span>}
                </label>
              ))}
            </fieldset>

            {selected ? <form className="nx-card nx-card-pad nx-preview" onSubmit={create} aria-labelledby="nx-preview-title" noValidate>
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
            </form> : (
              <section className="nx-card nx-card-pad nx-preview" aria-labelledby="nx-preview-title">
                <p className="nx-eyebrow">Preview</p>
                <h2 className="nx-preview-title" id="nx-preview-title">Choose a starting point</h2>
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
}
