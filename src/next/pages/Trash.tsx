import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Project, type TrashItem } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay } from "../../lib/format";
import { entityLabel } from "../../lib/entityLabels";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";

/** What a deleted item is, in words ("Status check-in", "Task", "Risk"). */
export function trashKind(t: Pick<TrashItem, "entity_type">): string {
  if (t.entity_type === "status_update") return "Status check-in";
  if (t.entity_type === "cost_entry") return "Spending entry";
  if (t.entity_type === "document") return "File";
  if (t.entity_type === "roadmap_item") return "Timeline item";
  return entityLabel(t.entity_type);
}

/** Newest deletions first, so the thing you just removed is at the top. */
export function sortTrash(items: TrashItem[]): TrashItem[] {
  return [...items].sort((a, b) => (a.deleted_at < b.deleted_at ? 1 : a.deleted_at > b.deleted_at ? -1 : 0));
}

/**
 * Deleted items for one project: bring any of them back, or empty the
 * trash to remove them for good (asked once, in plain words).
 */
export default function Trash({ preview = false }: { preview?: boolean } = {}) {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [project, setProject] = useState<Project | null>(null);
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [emptying, setEmptying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useDocumentTitle(project ? `Deleted items · ${project.name}` : "Deleted items");

  async function load() {
    setFailed(false);
    try {
      const [{ project: p }, { items: t }] = await Promise.all([api.getProject(id), api.getTrash(id)]);
      setProject(p);
      setItems(sortTrash(t));
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { setProject(null); setItems(null); load(); }, [id]);

  if (failed) return <LoadError what="this project's deleted items" onRetry={load} />;
  if (!project || !items) return <Loading label="Loading deleted items" />;

  const paused = user?.plan === "paused";
  const canEmpty = !preview && project.can_manage === true && !paused;
  const canRestore = !paused && (!preview || !project.closed_at);

  async function restore(item: TrashItem) {
    setBusyId(item.id);
    setError(null);
    try {
      await api.restoreItem(item.entity_type, item.id);
      setItems((list) => (list ?? []).filter((x) => !(x.id === item.id && x.entity_type === item.entity_type)));
      toast.show({ title: `${trashKind(item)} restored`, detail: item.title || undefined });
    } catch (e) {
      setError(e instanceof Error && e.message ? `We couldn't restore that. ${e.message}` : "We couldn't restore that. Try again in a moment.");
    } finally {
      setBusyId(null);
    }
  }

  async function emptyTrash() {
    setEmptying(true);
    setError(null);
    try {
      const { deleted } = await api.emptyTrash(id);
      setConfirming(false);
      setItems([]);
      toast.show({ title: "Trash emptied", detail: `${deleted} ${deleted === 1 ? "item was" : "items were"} removed for good.` });
    } catch {
      setError("We couldn't empty the trash. Nothing was removed. Try again in a moment.");
    } finally {
      setEmptying(false);
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/projects/${id}`}>{project.name}</Link></p>
          <h1 className="nx-h1">Deleted items</h1>
          <p className="nx-lede">{preview ? "Restore a deleted task to this project." : "Anything deleted from this project waits here until the trash is emptied. Bring back what you need."}</p>
        </div>
      </div>
      <ProjectTabs projectId={id} />

      {error && <p className="nx-error" role="alert">{error}</p>}

      {items.length === 0 ? (
        <div className="nx-card nx-empty">
          <p className="nx-empty-title">Nothing here</p>
          <p>{preview ? "Deleted tasks will show up here." : "Nothing has been deleted from this project, or the trash was emptied."}</p>
        </div>
      ) : (
        <>
          <ul className="nx-card nx-list" aria-label="Deleted items">
            {items.map((item) => (
              <li key={`${item.entity_type}-${item.id}`} className="nx-row nx-trash-row">
                <div className="nx-row-main">
                  <span className="nx-row-title nx-trash-title">{item.title || "Untitled"}</span>
                  <div className="nx-row-sub">{trashKind(item)} · Deleted {fmtDay(item.deleted_at.slice(0, 10))}</div>
                </div>
                {canRestore && (
                  <button type="button" className="nx-btn nx-btn-outline" disabled={busyId === item.id} onClick={() => restore(item)} aria-label={`Restore ${trashKind(item).toLowerCase()} ${item.title || "Untitled"}`}>
                    {busyId === item.id ? "Restoring..." : "Restore"}
                  </button>
                )}
              </li>
            ))}
          </ul>

          {canEmpty && (
            <section className="nx-card nx-card-pad nx-trash-empty" aria-labelledby="nx-trash-empty-title">
              <h2 className="nx-settings-title" id="nx-trash-empty-title">Empty the trash</h2>
              {confirming ? (
                <div className="nx-confirm" role="group" aria-label="Empty the trash?">
                  <p>Remove all {items.length} {items.length === 1 ? "item" : "items"} for good? This can't be undone.</p>
                  <div className="nx-confirm-actions">
                    <button type="button" className="nx-btn nx-btn-danger" disabled={emptying} onClick={emptyTrash}>{emptying ? "Emptying..." : `Remove ${items.length} for good`}</button>
                    <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(false)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="nx-muted">Removes everything above for good. Only do this when you're sure.</p>
                  <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirming(true)}>Empty trash</button>
                </>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}
