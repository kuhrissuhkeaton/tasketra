import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, type ExampleDataCounts, type Project } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { NEXT_BASE } from "../nav";
import { PROJECTS_CHANGED } from "../project";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { ProjectTemplatesCard } from "./ProjectTemplatesCard";
import { ProjectWebhookCard } from "./SettingsWebhook";

/** "12 example items", in words, from the counts the server reports. */
export function exampleSummary(c: ExampleDataCounts): string {
  return `${c.total} example ${c.total === 1 ? "item" : "items"}`;
}

/**
 * One project's settings: its name, templates, the example data we added to help
 * people start, and deleting the project (which can be undone from
 * Recently deleted on the Projects page).
 */
export default function ProjectSettings({ preview = false }: { preview?: boolean } = {}) {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [failed, setFailed] = useState(false);
  useDocumentTitle(project ? `Project settings · ${project.name}` : "Project settings");

  async function load() {
    setFailed(false);
    try {
      const { project: p } = await api.getProject(id);
      setProject(p);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setProject(null); load(); }, [id]);
  // An address like …/settings#nx-ps-webhook-card opens at that card once it's there.
  const { hash } = useLocation();
  const ready = project !== null;
  useEffect(() => {
    if (!hash || !ready) return;
    const t = window.setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }), 50);
    return () => window.clearTimeout(t);
  }, [hash, ready]);

  if (failed) return <LoadError what="this project's settings" onRetry={load} />;
  if (!project) return <Loading label="Loading project settings" />;

  const paused = user?.plan === "paused";
  const canRename = (preview ? !project.closed_at : project.can_manage === true) && !paused;
  const isOwner = project.is_owner === true && !paused;

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects/${id}`}>{project.name}</Link></p>
          <h1 className="nx-h1">Project settings</h1>
          <p className="nx-lede">{preview ? "Change the name shown throughout the workspace." : "The project's name, templates, its webhook, the example data, and deleting the project."}</p>
        </div>
      </div>
      <ProjectTabs projectId={id} />

      <div className="nx-stack nx-psettings">
        <NameCard project={project} canEdit={canRename} onSaved={(name) => setProject({ ...project, name })} />
        {!preview && <>
          {canRename && <ProjectTemplatesCard projectId={id} />}
          <ProjectWebhookCard project={project} canSwitch={isOwner} onChanged={(on) => setProject({ ...project, webhook_enabled: on })} />
          {isOwner && <ExampleDataCard projectId={id} />}
          {isOwner ? (
            <DeleteCard project={project} />
          ) : (
            <p className="nx-muted nx-psettings-note">Only the person who created this project can delete it.</p>
          )}
        </>}
        {preview && project.closed_at && <p className="nx-muted nx-psettings-note">Reopen the project to rename it.</p>}
        <p className="nx-muted nx-psettings-note">
          People and what they can do are on the <Link to={`${NEXT_BASE}/projects/${id}/team`}>Team</Link> tab.
        </p>
      </div>
    </>
  );
}

function NameCard({ project, canEdit, onSaved }: { project: Project; canEdit: boolean; onSaved: (name: string) => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState(project.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = draft.trim() !== project.name;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const name = draft.trim();
    if (!name) { setError("Give the project a name."); return; }
    if (!changed) return;
    setSaving(true);
    setError(null);
    try {
      await api.updateProject(project.id, { name });
      onSaved(name);
      setDraft(name);
      toast.show({ title: "Project renamed", detail: `It's now called ${name}.` });
    } catch (err) {
      setError(err instanceof Error && err.message ? `We couldn't rename it. ${err.message}` : "We couldn't rename it. Try again in a moment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-ps-name-title">
      <h2 className="nx-settings-title" id="nx-ps-name-title">Name</h2>
      {canEdit ? (
        <form onSubmit={save} noValidate>
          <label className="nx-field-label" htmlFor="nx-ps-name">Project name</label>
          <div className="nx-psettings-row">
            <input id="nx-ps-name" className="nx-input" value={draft} maxLength={200} onChange={(e) => setDraft(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? "nx-ps-name-error" : undefined} />
            <button type="submit" className="nx-btn nx-btn-primary" disabled={saving || !changed}>{saving ? "Saving..." : "Save name"}</button>
          </div>
          {error && <p className="nx-error" id="nx-ps-name-error" role="alert">{error}</p>}
        </form>
      ) : (
        <>
          <p>{project.name}</p>
          <p className="nx-muted">The project's managers can rename it.</p>
        </>
      )}
    </section>
  );
}

function ExampleDataCard({ projectId }: { projectId: string }) {
  const toast = useToast();
  const [counts, setCounts] = useState<ExampleDataCounts | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getExampleDataStatus(projectId)
      .then((r) => setCounts(r.hasExampleData && r.counts.total > 0 ? r.counts : null))
      .catch(() => setCounts(null));
  }, [projectId]);

  if (!counts) return null;

  async function clear() {
    setBusy(true);
    setError(null);
    try {
      const { cleared } = await api.clearExampleData(projectId);
      setCounts(null);
      toast.show({ title: "Example data removed", detail: `${exampleSummary(cleared)} moved to Deleted items.` });
    } catch {
      setError("We couldn't remove the example data. Nothing was changed. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-ps-example-title">
      <h2 className="nx-settings-title" id="nx-ps-example-title">Example data</h2>
      <p>This project still has {exampleSummary(counts)} we added to help you get started. Remove them when you're ready to work with your own.</p>
      <p className="nx-muted">Anything you renamed or changed counts as yours and stays.</p>
      {error && <p className="nx-error" role="alert">{error}</p>}
      {confirming ? (
        <div className="nx-confirm" role="group" aria-label="Remove the example data?">
          <p>Remove {exampleSummary(counts)}? They'll wait in Deleted items if you change your mind.</p>
          <div className="nx-confirm-actions">
            <button type="button" className="nx-btn nx-btn-primary" disabled={busy} onClick={clear}>{busy ? "Removing..." : "Remove example data"}</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(true)}>Remove example data</button>
      )}
    </section>
  );
}

function DeleteCard({ project }: { project: Project }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api.deleteProject(project.id);
      navigate(`${NEXT_BASE}/projects`);
      toast.show({
        title: "Project deleted",
        detail: `${project.name} is in Recently deleted on this page.`,
        undo: async () => {
          await api.restoreProject(project.id);
          window.dispatchEvent(new Event(PROJECTS_CHANGED));
        },
      });
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error && err.message ? `We couldn't delete it. ${err.message}` : "We couldn't delete it. Nothing was changed. Try again in a moment.");
    }
  }

  return (
    <section className="nx-card nx-card-pad nx-psettings-delete" aria-labelledby="nx-ps-delete-title">
      <h2 className="nx-settings-title" id="nx-ps-delete-title">Delete this project</h2>
      <p>Deleting removes the project for everyone on it, with its tasks, risks, decisions, meetings and files.</p>
      <p className="nx-muted">You can bring it back, with everything in it, from Recently deleted on the Projects page.</p>
      {error && <p className="nx-error" role="alert">{error}</p>}
      {confirming ? (
        <div className="nx-confirm" role="group" aria-label="Delete this project?">
          <p>Delete “{project.name}” for everyone?</p>
          <div className="nx-confirm-actions">
            <button type="button" className="nx-btn nx-btn-danger" disabled={busy} onClick={remove}>{busy ? "Deleting..." : "Delete project"}</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(true)}>Delete project</button>
      )}
    </section>
  );
}
