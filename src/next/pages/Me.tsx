import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type ActivityItem, type MyTodayData } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtTime, todayKeyInZone } from "../../lib/format";
import { Icon } from "../icons";
import { activityByDay, activityHref, activitySummary, activityVerb } from "../me";
import { myWork } from "../mywork";
import { MAIN_NAV, MORE_NAV, NEXT_BASE, navHref } from "../nav";
import { initialsOf } from "../people";
import { clearBillingCache } from "../useBilling";

/**
 * Me (the fourth phone tab in mockups U7, R9, R10): who you are, your week
 * at a glance, what you did lately, and every other place in the app.
 */
export default function Me() {
  useDocumentTitle("Me");
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [today, setToday] = useState<MyTodayData | null>(null);
  const [todayFailed, setTodayFailed] = useState(false);
  const [activity, setActivity] = useState<ActivityItem[] | null>(null);
  const [activityFailed, setActivityFailed] = useState(false);

  useEffect(() => {
    api.getMyToday().then(setToday).catch(() => setTodayFailed(true));
    api.getMyActivity().then((r) => setActivity(r.items)).catch(() => setActivityFailed(true));
  }, []);

  const todayKey = todayKeyInZone();
  const viewer = useMemo(
    () => ({ id: user?.id ?? null, email: user?.email ?? "", display_name: user?.display_name ?? null }),
    [user?.id, user?.email, user?.display_name],
  );
  const groups = useMemo(
    () => (today ? myWork(today.tasks, viewer, today.owner_resolution ?? "legacy", todayKey) : null),
    [today, viewer, todayKey],
  );
  const days = useMemo(() => (activity ? activityByDay(activity, todayKey) : []), [activity, todayKey]);

  if (!user) return null;
  const name = user.display_name || user.email;
  // The places not already in the phone's tab bar, so nothing is out of reach.
  const places = [...MAIN_NAV.filter((n) => n.path !== "my-work" && n.path !== "projects"), ...MORE_NAV.filter((n) => n.path !== "inbox")];

  async function signOut() {
    clearBillingCache();
    await logout();
    navigate(`${NEXT_BASE}/login`, { replace: true });
  }

  return (
    <>
      <div className="nx-page-head">
        <div className="nx-me-head">
          <span className="nx-me-avatar" aria-hidden="true">{initialsOf(name)}</span>
          <div>
            <p className="nx-crumb">Me</p>
            <h1 className="nx-h1">{name}</h1>
            <p className="nx-lede">{[user.job_title, user.email].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
        <Link to={`${NEXT_BASE}/settings`} className="nx-btn nx-btn-outline">Edit profile</Link>
      </div>

      <div className="nx-me">
        <section className="nx-card nx-card-pad" aria-labelledby="nx-me-week">
          <div className="nx-me-row-head">
            <h2 className="nx-settings-title" id="nx-me-week">Your work</h2>
            <Link to={`${NEXT_BASE}/my-work`} className="nx-link-muted">Open My work</Link>
          </div>
          {todayFailed ? (
            <p className="nx-muted">Your tasks did not load. Open My work to try again.</p>
          ) : !groups ? (
            <p className="nx-muted" role="status">Loading your tasks</p>
          ) : (
            <ul className="nx-me-stats">
              <Stat n={groups.late.length} label="late" tone={groups.late.length > 0 ? "late" : undefined} />
              <Stat n={groups.today.length} label="due today" />
              <Stat n={groups.week.length} label="in the next 7 days" />
              <Stat n={groups.waiting.length} label="blocked" />
            </ul>
          )}
        </section>

        <section className="nx-card nx-card-pad" aria-labelledby="nx-me-lately">
          <h2 className="nx-settings-title" id="nx-me-lately">What you did lately</h2>
          {activityFailed ? (
            <p className="nx-muted">Your recent changes did not load. Try again in a moment.</p>
          ) : !activity ? (
            <p className="nx-muted" role="status">Loading your recent changes</p>
          ) : (
            <>
              <p className="nx-muted">{activitySummary(days)}</p>
              {days.map((d) => (
                <div key={d.key} className="nx-me-day">
                  <h3 className="nx-eyebrow">{d.title}</h3>
                  <ul className="nx-me-acts">
                    {d.items.map((it) => (
                      <li key={it.id} className="nx-me-act">
                        <div className="nx-me-act-main">
                          <Link to={activityHref(it)} className="nx-row-title">{activityVerb(it)}{it.entityTitle ? `: ${it.entityTitle}` : ""}</Link>
                          <span className="nx-row-sub">{it.projectName}</span>
                        </div>
                        <span className="nx-me-time">{fmtTime(it.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}
        </section>

        <nav className="nx-card nx-card-pad" aria-labelledby="nx-me-places">
          <h2 className="nx-settings-title" id="nx-me-places">Everything else</h2>
          <ul className="nx-me-places">
            {places.map((n) => (
              <li key={n.path}>
                <Link to={navHref(n)} className="nx-me-place"><Icon name={n.icon} />{n.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <button type="button" className="nx-btn nx-btn-outline" onClick={signOut}>Sign out</button>
        </div>
      </div>
    </>
  );
}

function Stat({ n, label, tone }: { n: number; label: string; tone?: "late" }) {
  return (
    <li className={`nx-me-stat${tone ? ` nx-me-stat-${tone}` : ""}`}>
      <span className="nx-me-stat-n">{n}</span>
      <span className="nx-me-stat-label">{label}</span>
    </li>
  );
}
