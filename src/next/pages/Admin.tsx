import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type AdminProjectSnapshot, type AdminUserProject, type FounderHubData } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtBytes, fmtDay, fmtMoment } from "../../lib/format";
import { PRO_ANNUAL_USD, PRO_MONTHLY_USD } from "../../lib/pricing";
import { HOME_PATH, NEXT_BASE } from "../nav";
import { LoadError, Loading } from "../states";

/**
 * Admin pages in the new look (v255): the Founder console and the
 * read-only support view. Same data and wording as the classic pages; only
 * the look moved. The server decides who is the admin (ADMIN_EMAIL, strict,
 * fails closed); the check below only keeps the page tidy for anyone else.
 */

export const ADMIN_BASE = `${NEXT_BASE}/admin`;

/** Shows the page only to the admin. Everyone else gets a calm note, and no
 *  admin data is ever requested for them. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (!user?.isAdmin) {
    return (
      <section className="nx-card nx-empty" role="status">
        <h1 className="nx-empty-title">This page is for the Tasketra admin</h1>
        <p>Your account doesn't have access to it. Everything else in Tasketra works as usual.</p>
        <Link className="nx-btn nx-btn-outline" to={HOME_PATH}>Back to Home</Link>
      </section>
    );
  }
  return <div className="nx-admin">{children}</div>;
}

function Head({ crumb, title, lede }: { crumb?: ReactNode; title: string; lede?: ReactNode }) {
  return (
    <div className="nx-page-head">
      <div>
        <p className="nx-crumb">{crumb ?? "Admin"}</p>
        <h1 className="nx-h1">{title}</h1>
        {lede && <p className="nx-lede">{lede}</p>}
      </div>
    </div>
  );
}

function Card({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <section className="nx-card nx-card-pad nx-admin-card" aria-labelledby={id}>
      <h2 className="nx-settings-title" id={id}>{title}</h2>
      {children}
    </section>
  );
}

function money(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="nx-stat">
      <span className="nx-stat-value">{value}</span>
      <span className="nx-stat-label">{label}</span>
    </div>
  );
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function label(s: string | null | undefined): string {
  return s ? s.replace(/_/g, " ") : "—";
}

const day = (d: string) => fmtMoment(d, null, { dayOnly: true });

/* ---------------- Founder console ---------------- */

export function FounderHub() {
  useDocumentTitle("Founder console");
  const [data, setData] = useState<FounderHubData | null>(null);
  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    setData(null);
    api.adminGetFounderHub().then(setData).catch(() => setFailed(true));
  }
  useEffect(load, []);

  return (
    <>
      <Head title="Founder console" lede="Milestones, money, activation, usage, and friction, from the app's own data." />
      {failed ? <LoadError what="the founder console" onRetry={load} />
        : !data ? <Loading label="Loading the founder console" />
        : <FounderHubBody data={data} />}
    </>
  );
}

function FounderHubBody({ data }: { data: FounderHubData }) {
  return (
    <div className="nx-admin-stack">
      <Card title="Milestones" id="nx-admin-milestones">
        {data.milestones.nextMilestone ? (
          <p><strong>Next milestone:</strong> {data.milestones.nextMilestone.label} — {data.milestones.nextMilestone.current} of {data.milestones.nextMilestone.target}</p>
        ) : (
          <p><strong>Every measurable milestone is achieved.</strong></p>
        )}
        <ul className="nx-admin-list">
          {data.milestones.rungs.map((rung) => (
            <li key={rung.id}>
              <span>{rung.label}</span>
              {rung.state === "achieved" ? (
                <span className="nx-pill nx-pill-ok">Achieved</span>
              ) : rung.state === "not_measurable" ? (
                <span className="nx-muted">Not measurable yet</span>
              ) : (
                <span className="nx-muted">{rung.current} of {rung.target}</span>
              )}
            </li>
          ))}
        </ul>
        <p className="nx-fine">
          Monthly churn is not measurable yet: subscription records hold only the current state, with no
          history to divide by, so this rung shows no percentage rather than a made-up one. Cancellations
          in the last 30 days are counted under Friction below.
        </p>
      </Card>

      <Card title="Revenue" id="nx-admin-revenue">
        <div className="nx-admin-stats">
          <Stat label="MRR (from plan mix)" value={money(data.revenue.gaMrr)} />
          <Stat label="GA payers" value={data.revenue.gaPayers} />
          <Stat label="Paying monthly" value={data.revenue.payersByPlan.payingMonthly} />
          <Stat label="Paying yearly" value={data.revenue.payersByPlan.payingYearly} />
          <Stat label="In trial, monthly" value={data.revenue.payersByPlan.trialingMonthly} />
          <Stat label="In trial, yearly" value={data.revenue.payersByPlan.trialingYearly} />
        </div>
        <p>
          Trials running: {data.revenue.trials.count}
          {data.revenue.trials.trialEnds.length > 0 && <> · soonest ends {data.revenue.trials.trialEnds.map(day).join(", ")}</>}
        </p>
        <p>Past due: {data.revenue.pastDue.count} · {money(data.revenue.pastDue.mrrAtRisk)} of MRR at risk</p>
        <p className="nx-fine">
          Founding subscribers (kept separate from GA): {data.revenue.foundingSubscribers.active} active,{" "}
          {data.revenue.foundingSubscribers.trialing} in trial, {data.revenue.foundingSubscribers.pastDue} past due ·{" "}
          {money(data.revenue.foundingSubscribers.mrr)} MRR. MRR is derived from the plan mix (${PRO_MONTHLY_USD} monthly,
          ${PRO_ANNUAL_USD} yearly) in the app's own subscription records, not a live Stripe read.{" "}
          <a href="https://dashboard.stripe.com" target="_blank" rel="noreferrer">Reconcile in Stripe</a>
        </p>
      </Card>

      <Card title="Users and activation" id="nx-admin-users">
        <div className="nx-admin-stats">
          <Stat label="Total users" value={data.users.total} />
          <Stat label="Free forever (beta/founding)" value={data.users.cohorts.freeForever} />
          <Stat label="In trial" value={data.users.cohorts.inTrial} />
          <Stat label="Paying monthly" value={data.users.cohorts.payingMonthly} />
          <Stat label="Paying yearly" value={data.users.cohorts.payingYearly} />
          <Stat label="Free" value={data.users.cohorts.freeRegular} />
        </div>
        <p className="nx-fine">Every account is in exactly one group above, and the groups add up to the total.</p>

        <h3 className="nx-admin-sub">Activation (GA users)</h3>
        <ul className="nx-admin-list">
          {data.users.funnel.map((step) => (
            <li key={step.key}>
              <span>{step.label}</span>
              <span className="nx-muted">{step.count}{step.pctFromPrevious !== null ? ` · ${step.pctFromPrevious}% of the step before` : ""}</span>
            </li>
          ))}
        </ul>
        <p className="nx-fine">
          Verified email reads close to 100% for older accounts: when email verification was added, every
          existing account was marked verified at that moment, so this step is only meaningful for signups
          after that change. Check-ins and decision requests are counted through the projects a person
          owns, because those records do not name who posted them, so team activity counts toward the
          project owner.
        </p>

        <h3 className="nx-admin-sub">Signups per week</h3>
        <ul className="nx-admin-list">
          {data.users.signupsPerWeek.map((w) => (
            <li key={w.week}><span className="nx-muted">Week of {fmtDay(w.week)}</span><span>{w.count}</span></li>
          ))}
        </ul>
      </Card>

      <Card title="Feature usage (last 30 days)" id="nx-admin-usage">
        <ul className="nx-admin-list">
          {data.usage.sections.map((s) => (
            <li key={s.section}>
              <span>{s.section}</span>
              <span className="nx-muted">{s.actions30d} actions · {s.actionsAllTime} all time · {s.distinctProjects} projects · {s.distinctUsers} people</span>
            </li>
          ))}
        </ul>
        {data.usage.rarelyUsed.length > 0 && <p>No activity in 30 days: {data.usage.rarelyUsed.join(", ")}</p>}
        <p className="nx-fine">
          This measures doing, not reading: viewing a page or downloading a document leaves no record, so a
          section can be read daily and still show zero here. Sections marked * never write an activity
          record at all, so they will always read zero until they are instrumented. Project depth: a median
          of {data.usage.depth.medianActionsPerProject ?? 0} actions per active project, across a median of{" "}
          {data.usage.depth.medianSectionsPerProject ?? 0} kinds of activity ({data.usage.depth.activeProjects30d} active projects).
        </p>
      </Card>

      <Card title="Friction" id="nx-admin-friction">
        <div className="nx-admin-stats">
          <Stat label="Feedback: new" value={data.friction.feedback.byStatus.new} />
          <Stat label="Feedback: planned" value={data.friction.feedback.byStatus.planned} />
          <Stat label="Feedback: shipped" value={data.friction.feedback.byStatus.shipped} />
          <Stat label="Feedback: dismissed" value={data.friction.feedback.byStatus.dismissed} />
          <Stat label="New feedback (7 days)" value={data.friction.feedback.newLast7d} />
          <Stat label="New feedback (30 days)" value={data.friction.feedback.newLast30d} />
          <Stat label="Cancellations (30 days)" value={data.friction.cancellations30d} />
          <Stat label="Pulse emails sent (30 days)" value={data.friction.pulseSent30d} />
        </div>
        {data.friction.feedback.oldestNewAt && (
          <p className="nx-fine">
            Oldest new feedback has been waiting {data.friction.feedback.oldestNewAgeDays} days (since {day(data.friction.feedback.oldestNewAt)}).
          </p>
        )}
        <p><Link className="nx-btn nx-btn-outline" to={`${ADMIN_BASE}/feedback`}>Open the feedback inbox</Link></p>
        <p className="nx-fine">
          Pulse emails sent (30d): {data.friction.pulseSent30d} — replies go to your inbox and aren't tracked here.
          Cancellations are a count, not a churn rate (see Milestones). Errors and traffic live outside the
          app: <a href="https://sentry.io" target="_blank" rel="noreferrer">Sentry</a> ·{" "}
          <a href="https://plausible.io" target="_blank" rel="noreferrer">Traffic and pre-signup funnel in Plausible</a>
        </p>
      </Card>
    </div>
  );
}

/* ---------------- Support view ---------------- */

const BACK_TO_ACCOUNTS = `${NEXT_BASE}/admin/founding-members`;

function ownerName(o: { display_name?: string | null; owner_display_name?: string | null; email?: string; owner_email?: string }) {
  const name = o.display_name ?? o.owner_display_name;
  const email = o.email ?? o.owner_email ?? "";
  return name ? `${name} (${email})` : email;
}

export function SupportUser() {
  const { userId = "" } = useParams();
  useDocumentTitle("Support view");
  const [owner, setOwner] = useState<{ id: string; email: string; display_name: string | null } | null>(null);
  const [projects, setProjects] = useState<AdminUserProject[] | null>(null);
  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    setProjects(null);
    api.adminListUserProjects(userId)
      .then((d) => { setOwner(d.owner); setProjects(d.projects); })
      .catch(() => setFailed(true));
  }
  useEffect(load, [userId]);

  return (
    <>
      <Head
        crumb={<Link to={BACK_TO_ACCOUNTS}>Accounts</Link>}
        title="Support view"
        lede={owner ? `Projects owned by ${ownerName(owner)} — read-only.` : undefined}
      />
      {failed ? <LoadError what="this account's projects" onRetry={load} />
        : !projects ? <Loading label="Loading projects" />
        : projects.length === 0 ? (
          <div className="nx-card nx-card-pad"><p>This account owns no projects.</p></div>
        ) : (
          <ul className="nx-card nx-admin-projects" aria-label="Projects">
            {projects.map((p) => (
              <li key={p.id} className="nx-row">
                <div className="nx-row-main">
                  <Link className="nx-row-title" to={`${ADMIN_BASE}/support/project/${p.id}`}>{p.name}</Link>
                  <p className="nx-row-sub">
                    {label(p.stage)}{p.archived ? " · archived" : ""}
                    {" · "}{plural(p.task_count, "task")}
                    {" · "}{plural(p.open_decisions, "open decision")}
                    {" · "}{plural(p.document_count, "document")}
                    {" · created "}{day(p.created_at)}
                    {p.last_activity_at ? ` · last activity ${day(p.last_activity_at)}` : " · no activity yet"}
                  </p>
                  {p.description && <p className="nx-row-sub">{p.description}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
    </>
  );
}

function Items<T>({ items, empty, render }: { items: T[]; empty: string; render: (t: T) => ReactNode }) {
  if (items.length === 0) return <p className="nx-muted">{empty}</p>;
  return <ul className="nx-admin-items">{items.map(render)}</ul>;
}

export function SupportProject() {
  const { projectId = "" } = useParams();
  useDocumentTitle("Support view — project");
  const [snap, setSnap] = useState<AdminProjectSnapshot | null>(null);
  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    setSnap(null);
    api.adminGetProjectSnapshot(projectId).then(setSnap).catch(() => setFailed(true));
  }
  useEffect(load, [projectId]);

  if (failed) return <><Head title="Support view" /><LoadError what="this project" onRetry={load} /></>;
  if (!snap) return <><Head title="Support view" /><Loading label="Loading project" /></>;

  const p = snap.project;
  return (
    <>
      <Head
        crumb={<Link to={`${ADMIN_BASE}/support/${p.owner_id}`}>Their projects</Link>}
        title={p.name}
        lede="Admin support view"
      />
      <p className="nx-admin-banner" role="status">
        Support view — you are looking at {ownerName(p)}&rsquo;s project, read-only. This view is logged.
      </p>

      <div className="nx-admin-stack">
        <Card title="At a glance" id="nx-admin-glance">
          <p>
            {plural(snap.tasks.length, "task")} · {plural(snap.decisions.filter((d) => d.status === "open").length, "open decision")} ·{" "}
            {plural(snap.risks.length, "risk")} · {plural(snap.issues.length, "issue")} · {plural(snap.documents.length, "document")} ·{" "}
            {plural(snap.stakeholders.length, "stakeholder")} · {plural(snap.members.length, "invited member")}
          </p>
          <p className="nx-muted">
            Stage: {label(p.stage)} · Created {day(p.created_at)} ·{" "}
            {p.last_activity_at ? `Last activity ${day(p.last_activity_at)}` : "No activity recorded"}
            {p.archived ? " · Archived" : ""}{p.closed_at ? ` · Closed ${day(p.closed_at)}` : ""}
          </p>
          {p.description && <p>{p.description}</p>}
          {snap.tasks.length === 0 && snap.documents.length === 0 && snap.decisions.length === 0 && (
            <p className="nx-muted">This project is empty: no tasks, decisions, or documents have been saved to it.</p>
          )}
        </Card>

        <Card title="Check-ins" id="nx-admin-checkins">
          <Items items={snap.statusUpdates} empty="No check-ins yet." render={(u) => (
            <li key={u.id}>
              <span className="nx-muted">{day(u.created_at)}</span>
              {u.health ? <> · <span className="nx-pill nx-pill-neutral">{label(u.health)}</span></> : null}
              {u.body ? <> — {u.body}</> : null}
            </li>
          )} />
        </Card>

        <Card title="Tasks" id="nx-admin-tasks">
          <Items items={snap.tasks} empty="No tasks yet." render={(t) => (
            <li key={t.id}>
              {t.title} <span className="nx-muted">· {label(t.status)}{t.owner_name ? ` · ${t.owner_name}` : ""}{t.due_date ? ` · due ${fmtDay(t.due_date)}` : ""}{t.priority ? ` · ${label(t.priority)}` : ""}</span>
            </li>
          )} />
          {snap.taskLinks.length > 0 && (
            <>
              <h3 className="nx-admin-sub">Dependencies</h3>
              <ul className="nx-admin-items">
                {snap.taskLinks.map((l) => (
                  <li key={`${l.task_id}-${l.depends_on_task_id}`}>{l.task_title} <span className="nx-muted">depends on</span> {l.depends_on_title}</li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card title="Roadmap" id="nx-admin-roadmap">
          <Items items={snap.roadmapItems} empty="No roadmap items yet." render={(r) => (
            <li key={r.id}>
              {r.title} <span className="nx-muted">· {label(r.type)} · {label(r.status)}{r.start_date ? ` · ${fmtDay(r.start_date)}` : ""}{r.end_date ? ` – ${fmtDay(r.end_date)}` : ""}{r.task_total ? ` · ${r.task_done}/${r.task_total} tasks done` : ""}</span>
            </li>
          )} />
        </Card>

        <Card title="Decisions" id="nx-admin-decisions">
          <Items items={snap.decisions} empty="No decisions yet." render={(d) => (
            <li key={d.id}>
              {d.title} <span className="nx-muted">· {label(d.status)}{d.deadline ? ` · deadline ${fmtDay(d.deadline)}` : ""}</span>
              {d.chosen_option && <div className="nx-muted">Decided: {d.chosen_option}{d.responder_name ? ` (${d.responder_name})` : ""}</div>}
              {d.recipients.length > 0 && <div className="nx-muted">Asked: {d.recipients.map((r) => r.name).join(", ")}</div>}
              {d.context && <div className="nx-muted">{d.context}</div>}
            </li>
          )} />
        </Card>

        <Card title="Risks" id="nx-admin-risks">
          <Items items={snap.risks} empty="No risks yet." render={(r) => (
            <li key={r.id}>{r.title} <span className="nx-muted">· {label(r.status)}{r.owner_name ? ` · ${r.owner_name}` : ""}{r.probability ? ` · probability ${label(r.probability)}` : ""}{r.impact ? ` · impact ${label(r.impact)}` : ""}</span></li>
          )} />
        </Card>

        <Card title="Issues" id="nx-admin-issues">
          <Items items={snap.issues} empty="No issues yet." render={(i) => (
            <li key={i.id}>{i.title} <span className="nx-muted">· {label(i.status)}{i.severity ? ` · ${label(i.severity)}` : ""}{i.owner_name ? ` · ${i.owner_name}` : ""}</span></li>
          )} />
        </Card>

        <Card title="Assumptions" id="nx-admin-assumptions">
          <Items items={snap.assumptions} empty="No assumptions yet." render={(a) => (
            <li key={a.id}>{a.statement} <span className="nx-muted">· {label(a.status)}{a.owner_name ? ` · ${a.owner_name}` : ""}</span></li>
          )} />
        </Card>

        <Card title="People" id="nx-admin-people">
          <p className="nx-muted">Owner: {ownerName(p)}</p>
          {snap.members.length > 0 && (
            <>
              <h3 className="nx-admin-sub">Members</h3>
              <ul className="nx-admin-items">
                {snap.members.map((m) => <li key={m.id}>{m.email} <span className="nx-muted">· {label(m.status)}</span></li>)}
              </ul>
            </>
          )}
          {snap.stakeholders.length > 0 && (
            <>
              <h3 className="nx-admin-sub">Stakeholders</h3>
              <ul className="nx-admin-items">
                {snap.stakeholders.map((s) => <li key={s.id}>{s.name} <span className="nx-muted">{s.role ? `· ${s.role}` : ""}{s.email ? ` · ${s.email}` : ""}</span></li>)}
              </ul>
            </>
          )}
        </Card>

        <Card title="Documents" id="nx-admin-documents">
          <Items items={snap.documents} empty="No documents yet." render={(d) => (
            <li key={d.id}>
              <a href={api.adminDocumentDownloadUrl(p.id, d.id)} target="_blank" rel="noreferrer">{d.filename}</a>
              <span className="nx-muted"> · {fmtBytes(d.size_bytes)} · uploaded {day(d.created_at)}{d.uploaded_by_email ? ` by ${d.uploaded_by_email}` : ""}</span>
            </li>
          )} />
        </Card>

        <Card title="Recent activity" id="nx-admin-activity">
          <Items items={snap.activity} empty="No activity recorded." render={(a) => (
            <li key={a.id}><span className="nx-muted">{day(a.created_at)}</span> — {a.summary || `${a.action} ${a.entity_title ?? a.entity_type}`}</li>
          )} />
        </Card>
      </div>
    </>
  );
}
