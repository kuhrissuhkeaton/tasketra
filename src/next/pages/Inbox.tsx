import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type MyTodayData, type NotificationItem } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { todayKeyInZone } from "../../lib/format";
import { LoadError, Loading } from "../states";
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
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const readOnly = user?.plan === "paused";
  useDocumentTitle("Inbox");

  async function load() {
    setFailed(false);
    try {
      const [n, t] = await Promise.all([api.getNotifications(), api.getMyToday()]);
      setNotifs(n.items);
      setTasks(t.tasks);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { load(); }, []);

  const todayKey = todayKeyInZone();
  const all = useMemo(() => (notifs && tasks ? buildInbox(notifs, tasks, todayKey) : []), [notifs, tasks, todayKey]);

  if (failed) return <LoadError what="your inbox" onRetry={load} />;
  if (!notifs || !tasks) return <Loading label="Loading your inbox" />;

  const shown = applyFilter(all, filter);
  const groups = groupInbox(shown, todayKey);
  const selected = all.find((i) => i.id === selectedId) ?? null;
  const unread = all.filter((i) => i.unread).length;
  const count = (f: Filter) => applyFilter(all, f).length;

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
        {unread > 0 && <button type="button" className="nx-btn nx-btn-outline" onClick={markAllRead}>Mark all as read</button>}
      </div>

      <div className="nx-seg nx-inbox-filter" role="radiogroup" aria-label="Show">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" role="radio" aria-checked={filter === f.key} className="nx-seg-btn" onClick={() => { setFilter(f.key); setSelectedId(null); }}>
            {f.label} ({count(f.key)})
          </button>
        ))}
      </div>

      <div className={`nx-master${selected ? " nx-master-open" : ""}`}>
        <div className="nx-master-list">
          {groups.length === 0 ? (
            <section className="nx-card nx-empty">
              <p className="nx-empty-title">{filter === "needs" ? "Nothing needs you right now" : "You are all caught up"}</p>
              <p>Late work, tasks due soon and answers to your questions show up here. So do changes your team makes to your projects.</p>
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
        {selected && <Detail item={selected} readOnly={readOnly} onClose={() => setSelectedId(null)} onDone={markDone} />}
      </div>
    </>
  );
}

function Detail({ item, readOnly, onClose, onDone }: { item: InboxItem; readOnly: boolean; onClose: () => void; onDone: (i: InboxItem) => void }) {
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
      <h2 className="nx-detail-title" id="nx-ib-title">{item.title}</h2>
      {item.project && <p className="nx-muted">{item.project}</p>}
      <p>{explain[item.kind]}</p>
      <div className="nx-detail-actions">
        {item.task && !readOnly && <button type="button" className="nx-btn nx-btn-primary" onClick={() => onDone(item)}>Mark done</button>}
        <Link to={item.to} className={`nx-btn ${item.task && !readOnly ? "nx-btn-outline" : "nx-btn-primary"}`}>
          {item.task ? "Open the task" : item.kind === "answer" ? "Review the answer" : "Open"}
        </Link>
      </div>
    </article>
  );
}
