import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AppSidebar } from "../components/AppSidebar";
import { ContentSheet } from "../components/ContentSheet";
import { api, type ActivityItem } from "../lib/api";
import { useDocumentTitle } from "../lib/documentTitle";
import { PageHeader, SoftCard, AlignedList, ListGroupHead, ListRow } from "../components/ui";
import { addDays } from "../lib/today";
import { dayKeyInZone, effectiveZone, fmtDay, fmtTime, todayKeyInZone, zoneAbbrev } from "../lib/format";
import { entityLabel } from "../lib/entityLabels";

const VERB: Record<string, string> = { created: "Created", updated: "Updated", deleted: "Deleted", restored: "Restored" };
const label = entityLabel;
// R4: the audit trail is grouped and timed in the viewer's STORED zone
// (the effective zone), never the browser's — travelling no longer
// re-dates history. The day heading names the zone once ("Oct 6, 2026 ·
// EST"); "Today"/"Yesterday" stay, as day-key labels in the same zone.
const dayTitle = (iso: string) => {
  const key = dayKeyInZone(iso);
  const today = todayKeyInZone();
  if (key === today) return "Today";
  if (key === addDays(today, -1)) return "Yesterday";
  return `${fmtDay(key)} · ${zoneAbbrev(effectiveZone(), new Date(iso))}`;
};
const timeOf = (iso: string) => fmtTime(iso);

export default function MyActivity() {
  useDocumentTitle("My activity");
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.getMyActivity().then((r) => setItems(r.items)).catch(() => setError("Couldn't load your activity."));
  }, []);

  return (
    <div className="project-shell">
      <AppSidebar />
      <main id="main-content" className="project-main">
        <ContentSheet>
        <PageHeader
          title="My activity"
          subtitle={items ? (items.length === 0 ? "Nothing yet" : `Your ${items.length} most recent actions across your projects`) : "Loading your activity..."}
        />
        {error && <p className="form-error" role="alert">{error}</p>}
        {items && items.length === 0 && (
          <p className="muted">
            Nothing here yet. What you create, change, delete or restore in your projects will show up here.
            Actions from before this page launched aren't included.
          </p>
        )}
        {items && items.length > 0 && (
          <SoftCard className="ui-narrow">
            <AlignedList label="Your recent activity">
              {items.map((it, i) => {
                const day = dayTitle(it.createdAt);
                const head = i === 0 || dayTitle(items[i - 1].createdAt) !== day;
                return (
                  <Fragment key={it.id}>
                    {head && <ListGroupHead title={day} />}
                    <ListRow
                      title={<><strong>{VERB[it.action] ?? it.action}</strong> {label(it.entityType)}{it.entityTitle ? <> &ldquo;{it.entityTitle}&rdquo;</> : null}</>}
                      meta={<><Link to={`/app/projects/${it.projectId}`}>{it.projectName}</Link>{it.summary ? <> &middot; {it.summary}</> : null}</>}
                      date={timeOf(it.createdAt)}
                    />
                  </Fragment>
                );
              })}
            </AlignedList>
          </SoftCard>
        )}
        </ContentSheet>
      </main>
    </div>
  );
}
