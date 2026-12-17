import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ContextHelp } from "../ContextHelp";
import { api, type MyTodayData, type NotificationItem } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { dayKeyInZone, fmtDay, fmtTime, todayKeyInZone } from "../../lib/format";
import { LoadError, Loading } from "../states";
import { isMyTask } from "../mywork";
import { useInboxSnooze } from "../useInboxSnooze";
import { InboxThread } from "./InboxThread";
import { useToast } from "../Toast";
import { applyFilter, buildInbox, groupInbox, type Filter, type InboxItem } from "../inbox";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "needs", label: "Needs me" },
  { key: "updates", label: "Updates" },
];

/** Inbox (mockups R4, R9): only things that need you or tell you what changed. */
export default function Inbox() {
  const { user } = useAuth();
  const toast = useToast();
  const [notifs, setNotifs] = useState<NotificationItem[] | null>(null);
  const [tasks, setTasks] = useState<MyTodayData["tasks"] | null>(null);
  const [resolution, setResolution] = useState<MyTodayData["owner_resolution"]>("legacy");
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const readOnly = user?.plan === "paused";
  const snooze = useInboxSnooze(user?.id ?? "");
  const [project, setProject] = useState("");
  const [showSnoozed, setShowSnoozed] = useState(false);
  useDocumentTitle("Inbox");

  async function load() {
    setFailed(false);
    try {
      const [n, t] = await Promise.all([api.getNotifications(), api.getMyToday()]);
      setNotifs(n.items);
      setTasks(t.tasks);
      setResolution(t.owner_resolution ?? "legacy");
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { load(); }, []);

  const todayKey = todayKeyInZone();
  const all = useMemo(() => {
    if (!notifs || !tasks || !user) return [];
    const owned = tasks.filter((task) => isMyTask(task, user, resolution ?? "legacy"));
    return buildInbox(notifs, owned, todayKey, user.timezone);
  }, [notifs, tasks, todayKey, user, resolution]);

  if (failed) return <LoadError what="your inbox" onRetry={load} />;
  if (!notifs || !tasks) return <Loading label="Loading your inbox" />;

  const projects = [...new Map(all.flatMap((item) => item.projectId && item.project ? [[item.projectId, item.project] as const] : []))]
    .sort((a, b) => a[1].localeCompare(b[1]));
  const activeProject = projects.some(([id]) => id === project) ? project : "";
  const projectItems = all.filter((item) => !activeProject || item.projectId === activeProject);
  const snoozed = projectItems.filter((item) => snooze.until(item.id) !== null);
  const available = projectItems.filter((item) => snooze.until(item.id) === null);
  const shown = showSnoozed ? snoozed : applyFilter(available, filter);
  const groups = groupInbox(shown, todayKey);
  const selected = shown.find((i) => i.id === selectedId) ?? null;
  const unread = all.filter((i) => i.unread).length;
  const count = (f: Filter) => applyFilter(available, f).length;

  async function markAllRead() {
    const before = notifs;
    setNotifs((n) => n && n.map((x) => ({ ...x, unread: false })));
    try {
      await api.markNotificationsRead();
      toast.show({ title: "All marked as read" });
    } catch {
      setNotifs(before);
      toast.show({ title: "That did not save", detail: "Try again in a moment." });
    }
  }

  async function markDone(item: InboxItem) {
    const t = item.task!;
    const put = (status: MyTodayData["tasks"][number]["status"]) => setTasks((ts) => ts && ts.map((x) => (x.id === t.id ? { ...x, status } : x)));
    put("done");
    setSelectedId(null);
    try {
      await api.updateTask(t.id, { status: "done" });
      toast.show({
        title: "Marked done",
        detail: t.title,
        undo: async () => { put(t.status); try { await api.updateTask(t.id, { status: t.status }); } catch { await load(); } },
      });
    } catch {
      put(t.status);
      toast.show({ title: "That change did not save", detail: "Nothing was lost. Try again in a moment." });
    }
  }

  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">Inbox</p>
          <h1 className="nx-h1">Inbox</h1>
          <p className="nx-lede">Only things that need you or tell you what changed. Everything else lives in the project.</p>
        </div>
        <div className="nx-help-actions">
          <ContextHelp questionId="inbox" />
          {unread > 0 && <button type="button" className="nx-btn nx-btn-outline" onClick={markAllRead}>Mark all as read</button>}
        </div>
      </div>

      <div className="nx-inbox-controls">
      <div className="nx-seg nx-daily-views" role="group" aria-label="Inbox view">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" aria-pressed={!showSnoozed && filter === f.key} className="nx-seg-btn" onClick={() => { setFilter(f.key); setShowSnoozed(false); setSelectedId(null); }}>
            {f.label} ({count(f.key)})
          </button>
        ))}
        <button type="button" className="nx-seg-btn" aria-pressed={showSnoozed} onClick={() => { setShowSnoozed(true); setSelectedId(null); }}>Snoozed ({snoozed.length})</button>
      </div>
      <div className="nx-daily-project">
        <label htmlFor="nx-inbox-project">Project</label>
        <select id="nx-inbox-project" className="nx-input" value={activeProject} onChange={(event) => { setProject(event.target.value); setSelectedId(null); }}>
          <option value="">All projects</option>
          {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      </div>

      <div className={`nx-master${selected ? " nx-master-open" : ""}`}>
        <div className="nx-master-list">
          {groups.length === 0 ? (
            <section className="nx-card nx-empty">
              <p className="nx-empty-title">{showSnoozed ? "No snoozed items" : activeProject ? "No items for this project" : filter === "needs" ? "Nothing needs you right now" : "You are all caught up"}</p>
              {!showSnoozed && !activeProject && <p>Late work, tasks due soon and answers to your questions show up here. So do changes your team makes to your projects.</p>}
            </section>
          ) : (
            groups.map((g) => (
              <section key={g.title} className="nx-card" style={{ overflow: "hidden" }} aria-labelledby={`nx-ib-${g.title}`}>
                <h2 className="nx-card-title" id={`nx-ib-${g.title}`}>{g.title}</h2>
                <ul className="nx-list">
                  {g.items.map((i) => (
                    <li key={i.id} className={`nx-row nx-inbox-row${i.id === selectedId ? " nx-row-on" : ""}${i.unread ? " nx-unread" : ""}`}>
                      <button type="button" className="nx-inbox-btn" aria-expanded={i.id === selectedId} onClick={() => setSelectedId(i.id === selectedId ? null : i.id)}>
                        <span className={`nx-inbox-label nx-inbox-${i.kind}`}>{i.label}{i.unread && <span className="nx-new">New</span>}</span>
                        <span className="nx-inbox-title">{i.title}</span>
                        {i.project && <span className="nx-row-sub">{i.project}</span>}
                      </button>
                      <span className="nx-inbox-when">{i.when}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
        {selected && (
          <Detail key={selected.id} item={selected} readOnly={readOnly} onClose={() => setSelectedId(null)} onDone={markDone}
            until={snooze.until(selected.id)} onSnooze={(until) => {
              snooze.change(selected.id, until);
              setSelectedId(null);
              toast.show({ title: until ? "Snoozed in this browser" : "Returned to Inbox" });
            }} />
        )}
      </div>
    </>
  );
}

function Detail({ item, readOnly, onClose, onDone, until, onSnooze }: {
  item: InboxItem; readOnly: boolean; onClose: () => void; onDone: (i: InboxItem) => void;
  until: number | null; onSnooze: (until: number | null) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const explain: Record<InboxItem["kind"], string> = {
    late: "This task is past its date. Finish it, or move the date so the plan stays honest.",
    due: "This task is yours and due soon.",
    answer: "Someone answered a decision you asked for. Confirm the answer so the decision is closed and everyone knows.",
    activity: "A teammate changed something in one of your projects.",
    feedback: "An update on feedback you sent us.",
  };
  return (
    <article className="nx-card nx-card-pad nx-detail" aria-labelledby="nx-ib-title">
      <div className="nx-detail-top">
        <p className="nx-crumb">{item.label}</p>
        <button type="button" className="nx-more" onClick={onClose}>Close</button>
      </div>
      <h2 ref={heading} tabIndex={-1} className="nx-detail-title" id="nx-ib-title">{item.title}</h2>
      {item.project && <p className="nx-muted">{item.project}</p>}
      <p>{explain[item.kind]}</p>
      {until && <p className="nx-muted">Snoozed until {fmtDay(dayKeyInZone(new Date(until).toISOString()), { year: false })} · {fmtTime(new Date(until).toISOString())}</p>}
      <div className="nx-detail-actions">
        {item.task && !readOnly && <button type="button" className="nx-btn nx-btn-primary" onClick={() => onDone(item)}>Mark done</button>}
        <Link to={item.to} className={`nx-btn ${item.task && !readOnly ? "nx-btn-outline" : "nx-btn-primary"}`}>
          {item.task ? "Open the task" : item.kind === "answer" ? "Review the answer" : "Open"}
        </Link>
        {until ? (
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => onSnooze(null)}>Unsnooze</button>
        ) : (
          <div className="nx-daily-project">
            <label htmlFor="nx-inbox-snooze">Snooze</label>
            <select id="nx-inbox-snooze" className="nx-input" value="" onChange={(event) => {
              const hours = Number(event.target.value);
              if (hours > 0) onSnooze(Date.now() + hours * 3_600_000);
            }}>
              <option value="" disabled>Choose a duration</option>
              <option value="1">1 hour</option><option value="24">1 day</option><option value="168">1 week</option>
            </select>
          </div>
        )}
      </div>
      {item.activityId && <InboxThread activityId={item.activityId} readOnly={readOnly} />}
    </article>
  );
}
