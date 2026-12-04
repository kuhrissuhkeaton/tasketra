import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AppSidebar } from "../components/AppSidebar";
import { ContentSheet } from "../components/ContentSheet";
import { api, type ActivityItem } from "../lib/api";
import { useDocumentTitle } from "../lib/documentTitle";
import { PageHeader, AlignedList, ListRow } from "../components/ui";
import { LayerGroup } from "../components/Layered";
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

  // v202 (collapse pattern, Wren Dec 3): the feed groups by day and
  // each day is a collapsible section -- Today open, earlier days
  // folded, the choice remembered per day (LayerGroup's store).
  const todayKey = todayKeyInZone();
  // v202.1 (Kk's v202 gate): Yesterday stays open too -- it is the
  // other day you are usually still working from.
  const yesterdayKey = addDays(todayKey, -1);
  const dayGroups: { key: string; title: string; items: ActivityItem[] }[] = [];
  if (items) {
    for (const it of items) {
      const key = dayKeyInZone(it.createdAt);
      const last = dayGroups[dayGroups.length - 1];
      if (last && last.key === key) last.items.push(it);
      else dayGroups.push({ key, title: dayTitle(it.createdAt), items: [it] });
    }
  }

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
          <div className="ui-narrow">
            {dayGroups.map((g) => (
              <LayerGroup key={g.key} id={`activity-${g.key}`} title={g.title} count={g.items.length} defaultOpen={g.key === todayKey || g.key === yesterdayKey}>
                <AlignedList label="Your recent activity">
                  {g.items.map((it) => (
                    <ListRow
                      key={it.id}
                      title={<><strong>{VERB[it.action] ?? it.action}</strong> {label(it.entityType)}{it.entityTitle ? <> &ldquo;{it.entityTitle}&rdquo;</> : null}</>}
                      meta={<><Link to={`/app/projects/${it.projectId}`}>{it.projectName}</Link>{it.summary ? <> &middot; {it.summary}</> : null}</>}
                      date={timeOf(it.createdAt)}
                    />
                  ))}
                </AlignedList>
              </LayerGroup>
            ))}
          </div>
        )}
        </ContentSheet>
      </main>
    </div>
  );
}
