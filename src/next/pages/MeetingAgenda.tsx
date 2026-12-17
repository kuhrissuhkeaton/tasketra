import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type MeetingAgenda as AgendaData } from "../../lib/api";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtDay, todayKeyInZone } from "../../lib/format";
import { actionsOf, MEETING_TYPE_LABEL } from "../meetings";
import { NEXT_BASE } from "../nav";
import { addDays } from "../schedule";
import { LoadError, Loading } from "../states";

type DateRange = "week" | "month" | "all";

function pendingActions(meeting: AgendaData["meetings"][number]) {
  return actionsOf(meeting).filter((action) => typeof action?.id === "string" &&
    typeof action.text === "string" && Boolean(action.text.trim()) && !action.done);
}

export default function MeetingAgenda() {
  useDocumentTitle("Meetings");
  const today = todayKeyInZone();
  const [agenda, setAgenda] = useState<AgendaData | null>(null);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [project, setProject] = useState("");
  const [range, setRange] = useState<DateRange>("month");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;
    setFailed(false);
    api.listMeetingAgenda(today).then((result) => {
      if (active) setAgenda(result);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [today, retry]);

  const names = new Map(agenda?.projects.map(({ id, name }) => [id, name]));
  const query = search.trim().toLowerCase();
  const meetingMatches = (meeting: AgendaData["meetings"][number]) =>
    [meeting.title, names.get(meeting.project_id), MEETING_TYPE_LABEL[meeting.meeting_type]]
      .some((text) => text?.toLowerCase().includes(query));
  const meetings = agenda?.meetings.filter((meeting) => !project || project === meeting.project_id) ?? [];
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const through = range === "week" ? addDays(today, (7 - weekday) % 7) : addDays(today, 29);
  const upcoming = meetings.filter((meeting) => {
    const day = meeting.meeting_date?.slice(0, 10);
    return day && day >= today && (range === "all" || day <= through) && meetingMatches(meeting);
  }).sort((a, b) => a.meeting_date!.localeCompare(b.meeting_date!) || a.title.localeCompare(b.title));
  const openActions = meetings.flatMap((meeting) => pendingActions(meeting)
    .filter((action) => meetingMatches(meeting) || action.text.toLowerCase().includes(query))
    .map((action) => ({ meeting, action })));
  const meetingHref = (meeting: AgendaData["meetings"][number]) =>
    `${NEXT_BASE}/projects/${meeting.project_id}/meetings/${meeting.id}`;

  return (
    <>
      <div className="nx-page-head">
        <div>
          <h1 className="nx-h1">Meetings</h1>
          <p className="nx-lede">Upcoming meetings and open actions across your projects.</p>
        </div>
      </div>
      {failed ? <LoadError what="your meetings" onRetry={() => setRetry((n) => n + 1)} />
        : !agenda ? <Loading label="Loading your meetings" />
        : agenda.projects.length === 0 ? (
          <section className="nx-card nx-empty">
            <p className="nx-empty-title">No open projects yet</p>
            <Link to={`${NEXT_BASE}/projects`} className="nx-btn nx-btn-outline">View projects</Link>
          </section>
        ) : (
          <>
            <div className="nx-toolbar nx-agenda-filters">
              <label className="nx-field">
                <span className="nx-field-label">Project</span>
                <select className="nx-input" value={project} onChange={(e) => setProject(e.target.value)}>
                  <option value="">All projects</option>
                  {agenda.projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              <label className="nx-field">
                <span className="nx-field-label">Upcoming date range</span>
                <select className="nx-input" value={range} onChange={(e) => setRange(e.target.value as DateRange)}>
                  <option value="week">This week</option>
                  <option value="month">Next 30 days</option>
                  <option value="all">All upcoming</option>
                </select>
              </label>
              <label className="nx-field">
                <span className="nx-field-label">Search meetings and actions</span>
                <input type="search" className="nx-input" value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              {project && <Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/projects/${project}/meetings`}>Open project meetings</Link>}
            </div>

            <div className="nx-agenda-sections">
              <section className="nx-card" aria-labelledby="nx-upcoming-meetings">
                <h2 className="nx-card-title" id="nx-upcoming-meetings">Upcoming meetings <span className="nx-count">{upcoming.length}</span></h2>
                {upcoming.length === 0 ? <p className="nx-card-pad nx-muted">No upcoming meetings match these filters.</p> : (
                  <ul className="nx-list">
                    {upcoming.map((meeting) => {
                      const open = pendingActions(meeting).length;
                      return (
                        <li className="nx-row nx-agenda-row" key={meeting.id}>
                          <time dateTime={meeting.meeting_date!.slice(0, 10)}>{fmtDay(meeting.meeting_date!)}</time>
                          <div className="nx-row-main">
                            <Link className="nx-row-title" to={meetingHref(meeting)}>{meeting.title}</Link>
                            <div className="nx-row-sub">{names.get(meeting.project_id)} · {MEETING_TYPE_LABEL[meeting.meeting_type]}</div>
                          </div>
                          {open > 0 && <span className="nx-pill nx-pill-neutral">{open} open {open === 1 ? "action" : "actions"}</span>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="nx-card" aria-labelledby="nx-open-meeting-actions">
                <h2 className="nx-card-title" id="nx-open-meeting-actions">Open actions <span className="nx-count">{openActions.length}</span></h2>
                {openActions.length === 0 ? <p className="nx-card-pad nx-muted">No open meeting actions match these filters.</p> : (
                  <ul className="nx-list">
                    {openActions.map(({ meeting, action }) => (
                      <li key={`${meeting.id}:${action.id}`} className="nx-row nx-agenda-row">
                        <div className="nx-row-main">
                          <Link className="nx-row-title" to={meetingHref(meeting)}>{action.text}</Link>
                          <div className="nx-row-sub">{meeting.title} · {names.get(meeting.project_id)}</div>
                        </div>
                        {action.taskId && <Link className="nx-link-muted"
                          to={`${NEXT_BASE}/projects/${meeting.project_id}/tasks/${action.taskId}`}>Open task</Link>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
    </>
  );
}
