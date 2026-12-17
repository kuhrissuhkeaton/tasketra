import { useId, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { kindMessage } from "../people";
import { NEXT_BASE } from "../nav";
import { projectHref } from "../project";
import { startOptions } from "../templates";
import { useToast } from "../Toast";

const options = startOptions();
const blank = options.find((option) => option.kind === "blank")!;
const startingPoints = [blank, ...options.filter((option) => option.kind !== "blank")];

export function FirstProject() {
  const fieldId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const creating = useRef(false);
  const navigate = useNavigate();
  const toast = useToast();
  const [name, setName] = useState("");
  const [startingPoint, setStartingPoint] = useState(blank.id);
  const [purpose, setPurpose] = useState("");
  const [success, setSuccess] = useState("");
  const [missingName, setMissingName] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const selectedTemplate = options.find((option) => option.id === startingPoint && option.kind !== "blank");

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating.current) return;
    if (!name.trim()) {
      setMissingName(true);
      nameInput.current?.focus();
      return;
    }

    creating.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const { project, templateApplied } = await api.createProject(name.trim(), undefined, false, {
        template: startingPoint || undefined,
        charterDraft: purpose.trim() || success.trim() ? { purpose, success } : undefined,
      });
      if (templateApplied === false) {
        toast.show({ title: "Project created", detail: "Some template items may be missing. You can reapply the template in Project settings." });
      }
      navigate(projectHref(project.id), { replace: true });
    } catch (err) {
      setError(kindMessage(err, "We could not create the project. Try again in a moment."));
      creating.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad nx-first-project" aria-labelledby="nx-first-project-title">
      <h2 id="nx-first-project-title">Start your first project</h2>
      <form aria-labelledby="nx-first-project-title" onSubmit={create} noValidate>
        <fieldset className="nx-first-project-fields" disabled={busy}>
          <label className="nx-field">
            <span className="nx-field-label">Project name</span>
            <input ref={nameInput} className="nx-input" value={name} required maxLength={200}
              aria-invalid={missingName || undefined} aria-describedby={missingName ? fieldId : undefined}
              onChange={(event) => { setName(event.target.value); setMissingName(false); }} />
          </label>
          {missingName && <p className="nx-error" id={fieldId} role="alert">Give your project a name.</p>}

          <fieldset className="nx-first-project-options">
            <legend className="nx-field-label">Starting point</legend>
            {startingPoints.map((option) => (
              <label key={option.id} className={`nx-choice${option.id === startingPoint ? " nx-choice-on" : ""}`}>
                <input type="radio" name="first-project-start" value={option.id} checked={option.id === startingPoint}
                  onChange={() => setStartingPoint(option.id)} />
                <span><span className="nx-choice-name">{option.name}</span><span className="nx-choice-meta">{option.meta}</span></span>
              </label>
            ))}
          </fieldset>
          {selectedTemplate && (
            <section className="nx-first-project-preview" aria-labelledby={`${fieldId}-preview`} aria-live="polite">
              <h3 id={`${fieldId}-preview`}>{selectedTemplate.name} preview</h3>
              <p className="nx-row-sub">{selectedTemplate.includes}</p>
              <ol>
                {selectedTemplate.phases.map((phase) => <li key={phase}>{phase}</li>)}
              </ol>
            </section>
          )}

          <fieldset className="nx-first-project-details" aria-describedby={`${fieldId}-charter`}>
            <legend className="nx-field-label">Define your project (optional)</legend>
            <p className="nx-row-sub" id={`${fieldId}-charter`}>These answers become a draft in your project Charter.</p>
            <div className="nx-first-project-definition">
              <label className="nx-field">
                <span className="nx-field-label">Why are we doing this?</span>
                <textarea className="nx-input" rows={2} value={purpose} maxLength={5000} onChange={(event) => setPurpose(event.target.value)} />
              </label>
              <label className="nx-field">
                <span className="nx-field-label">What does success look like?</span>
                <textarea className="nx-input" rows={2} value={success} maxLength={5000} onChange={(event) => setSuccess(event.target.value)} />
              </label>
            </div>
          </fieldset>
          {error && <p className="nx-error" role="alert">{error}</p>}
          <div className="nx-first-project-actions">
            <button type="submit" className="nx-btn nx-btn-lime">{busy ? "Creating…" : "Create your first project"}</button>
            <Link to={`${NEXT_BASE}/projects/new`}>Browse templates</Link>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
