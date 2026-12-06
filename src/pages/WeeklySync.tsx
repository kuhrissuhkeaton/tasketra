import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AppSidebar } from "../components/AppSidebar";
import { ContentSheet } from "../components/ContentSheet";
import { api, type SyncTemplate, type WeeklySyncAsk, type WeeklySyncData, type WeeklySyncProject } from "../lib/api";
import { useConfirm } from "../components/ConfirmDialog";
import { useDocumentTitle } from "../lib/documentTitle";
import { PageHeader } from "../components/ui";
import { StatusExplainer } from "../components/StatusExplainer";
import { SyncBulletEditor } from "../components/SyncBulletEditor";
import { localDateKey } from "../lib/today";
import { daysBetween } from "../lib/calendarItems";
import { HEALTH_LABEL, HEALTH_LABEL_LOWERCASE, type HealthValue } from "../lib/healthLabels";
import { buildExecutiveRecap, buildRecap, buildSponsorRecap, buildSyncSections, formatDateKey, projectStatusLine, statusHeadline } from "../lib/syncRecap";
import {
  defaultSectionPrefs,
  enabledSectionIds,
  sanitizeSectionPrefs,
  sectionLabel,
  useSectionPrefs,
  type SyncAudience,
} from "../lib/syncSections";
import { fmtMoney } from "../lib/format";
import { healthReasonsLine } from "../lib/healthLabels";
import { useDelight } from "../lib/delight";

// R3: this page's duplicate label maps folded into healthLabels.ts.

const CONTEXT_LIMIT = 140;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
// v215.1: an eight-figure money value overflows the 28px stat tile at
// four across (the Clinic budget at the v215 gate) — a value longer
// than ten characters steps down a size so it always fits its tile.
const statValueClass = (text: string) => (text.length > 10 ? "sync-stat-value long" : "sync-stat-value");

function truncate(text: string): string {
  return text.length > CONTEXT_LIMIT ? `${text.slice(0, CONTEXT_LIMIT).trimEnd()}…` : text;
}

/** "waiting 6 days" from the day the ask was raised; "raised today" on day zero. */
function waitingAge(createdAt: string, todayKey: string): string {
  const days = daysBetween(localDateKey(new Date(createdAt)), todayKey);
  if (days <= 0) return "raised today";
  return `waiting ${days} ${plural(days, "day", "days")}`;
}

/** Whole days an ask has been waiting, never negative. */
function waitingDays(createdAt: string, todayKey: string): number {
  return Math.max(0, daysBetween(localDateKey(new Date(createdAt)), todayKey));
}

/**
 * The project's last sign of life as a date key: the most recent of its
 * last recorded activity and its last stated status. The same rule
 * projectStatusLine and buildSyncSections use for "quiet", shared here
 * so the stat strip's "checked in" count cannot drift from them.
 */
function lastSignKey(p: WeeklySyncProject): string | null {
  return [p.lastActivityAt, p.statedAt]
    .filter((t): t is string => !!t)
    .map((t) => localDateKey(new Date(t)))
    .sort()
    .pop() ?? null;
}

/** The Monday and Friday date keys of the week containing todayKey. */
function weekKeys(todayKey: string): { mon: string; fri: string } {
  const [y, m, d] = todayKey.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const monday = new Date(y, m - 1, d - ((date.getDay() + 6) % 7));
  const friday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4);
  const keyOf = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  return { mon: keyOf(monday), fri: keyOf(friday) };
}

/**
 * The recap card's "Checked in" prose: the projects grouped by ENGINE
 * VERDICT, one sentence per group ("Website Relaunch is on track. Office
 * Move is off track."). The same grouping the copied recap counts by,
 * so the card and the clipboard can never disagree. (R3: the grouping
 * counted the stated headline before; verdicts only now.)
 */
function checkedInProse(projects: WeeklySyncProject[]): string {
  const sentences: string[] = [];
  for (const h of ["on_track", "at_risk", "off_track"] as HealthValue[]) {
    const names = projects.filter((p) => p.health === h).map((p) => p.name);
    if (names.length === 0) continue;
    sentences.push(`${names.join(", ")} ${names.length === 1 ? "is" : "are"} ${HEALTH_LABEL_LOWERCASE[h]}.`);
  }
  return sentences.join(" ");
}

/** One ask as a formatted recap line's tail: who, how long, by when. */
function askRecapTail(a: WeeklySyncAsk, todayKey: string): string {
  const parts: string[] = [];
  if (a.recipients.length > 0) parts.push(a.recipients.join(", "));
  parts.push(waitingAge(a.createdAt, todayKey));
  parts.push(a.deadline ? `needed by ${formatDateKey(a.deadline)}` : "no date set");
  return parts.join(", ");
}

/** v215: what each audience's report is for — the one line that teaches
 *  a new PM why the three cuts differ. Shown under the audience switcher. */
const AUDIENCE_NOTES = {
  team: "For the team doing the work: wins, blockers, and next week's commitments in full.",
  executive: "For executive leadership: one screen — decisions first, exceptions only.",
  sponsor: "For sponsors: one block per project — what's waiting on them, status, and the forecast.",
} as const;

type SectionLines = { wins: string[]; blockers: string[]; nextWeek: string[] };

const splitLines = (text: string): string[] =>
  text.split("\n").map((l) => l.trim()).filter(Boolean);

export default function WeeklySync() {
  useDocumentTitle("Weekly sync");
  const [data, setData] = useState<WeeklySyncData | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  // v160 (F-23) drafts, v167: the same pre-fill, held as bullet lines for
  // the click-to-edit editors. They exist only so the recap can carry
  // them; nothing is saved anywhere.
  const [sections, setSections] = useState<SectionLines | null>(null);
  // v215 (audience reports): the recap step renders one of three cuts of
  // the same payload. Team is the original recap; Executive and Sponsor
  // are the new audience reports. `detail` is the open drill-in under a
  // clicked number (a tile key), or null when every number is closed.
  const [audience, setAudience] = useState<SyncAudience>("team");
  const [detail, setDetail] = useState<string | null>(null);
  // v216 (#7 build 2): the section arrangement for the active report.
  const [prefs, setPrefs] = useSectionPrefs(audience);
  const [editing, setEditing] = useState(false);
  const confirmDialog = useConfirm();
  const [templates, setTemplates] = useState<SyncTemplate[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  useEffect(() => {
    if (!editing) return;
    let live = true;
    api
      .listSyncTemplates(audience)
      .then((r) => {
        if (live) setTemplates(r.templates);
      })
      .catch(() => {
        if (live) setTemplates([]);
      });
    return () => {
      live = false;
    };
  }, [editing, audience]);
  const saveTemplate = async () => {
    const name = templateName.trim();
    if (!name) {
      setTemplateError("Give the template a name first.");
      return;
    }
    try {
      const r = await api.createSyncTemplate(audience, name, prefs);
      setTemplates((prev) => [r.template, ...prev]);
      setTemplateName("");
      setTemplateError(null);
    } catch (e) {
      setTemplateError(e instanceof Error ? e.message : "Could not save the template.");
    }
  };
  const applyTemplate = (t: SyncTemplate) => {
    setPrefs(sanitizeSectionPrefs(t.sections, audience));
  };
  const updateTemplate = async (t: SyncTemplate) => {
    try {
      const r = await api.updateSyncTemplate(t.id, { sections: prefs });
      setTemplates((prev) => prev.map((x) => (x.id === t.id ? r.template : x)));
      setTemplateError(null);
    } catch (e) {
      setTemplateError(e instanceof Error ? e.message : "Could not update the template.");
    }
  };
  const renameTemplate = async (t: SyncTemplate) => {
    const name = renameText.trim();
    if (!name) return;
    try {
      const r = await api.updateSyncTemplate(t.id, { name });
      setTemplates((prev) => prev.map((x) => (x.id === t.id ? r.template : x)));
      setRenamingId(null);
      setTemplateError(null);
    } catch (e) {
      setTemplateError(e instanceof Error ? e.message : "Could not rename the template.");
    }
  };
  const deleteTemplate = async (t: SyncTemplate) => {
    if (!(await confirmDialog(`Delete the template “${t.name}”? This cannot be undone.`, "Delete"))) return;
    try {
      await api.deleteSyncTemplate(t.id);
      setTemplates((prev) => prev.filter((x) => x.id !== t.id));
    } catch (e) {
      setTemplateError(e instanceof Error ? e.message : "Could not delete the template.");
    }
  };
  const [dragId, setDragId] = useState<string | null>(null);
  const enabled = enabledSectionIds(prefs);

  useEffect(() => {
    api.getWeeklySync().then(setData).catch(() => setError("Couldn't load your weekly sync."));
  }, []);

  useEffect(() => {
    if (data && sections === null) {
      const filled = buildSyncSections(data, localDateKey(new Date()));
      setSections({
        wins: splitLines(filled.wins),
        blockers: splitLines(filled.blockers),
        nextWeek: splitLines(filled.nextWeek),
      });
    }
  }, [data, sections]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  // v163: Egg 2 (Clean sweep) rides the Delight toggle like every egg.
  const { enabled: delight } = useDelight();
  const todayKey = localDateKey(new Date());
  const recapSections = sections
    ? { wins: sections.wins.join("\n"), blockers: sections.blockers.join("\n"), nextWeek: sections.nextWeek.join("\n") }
    : undefined;
  const recap = data
    ? audience === "executive"
      ? buildExecutiveRecap(data, todayKey, enabled)
      : audience === "sponsor"
        ? buildSponsorRecap(data, todayKey, enabled)
        : buildRecap(data, todayKey, recapSections, { delight, order: enabled })
    : "";
  // The header states the counts the way the recap counts them -- by
  // the engine verdict (R3; v159's rule was the stated headline) -- so
  // the two never disagree. The variable and the header label both say
  // what is counted now: the verdicts ("by the numbers"), not what was
  // stated.
  const verdictCounts = data
    ? (["on_track", "at_risk", "off_track"] as HealthValue[])
        .map((h) => ({ h, n: data.projects.filter((p) => p.health === h).length }))
        .filter(({ n }) => n > 0)
        .map(({ h, n }) => `${n} ${HEALTH_LABEL_LOWERCASE[h]}`)
    : [];
  const anyChallenged = data?.projects.some((p) => p.statedHealth && p.statedHealth !== p.health) ?? false;

  // v167 stat strip: every number is counted from the same payload (and
  // the same editable drafts) the rest of the page shows.
  const checkedIn = data
    ? data.projects.filter((p) => {
        const sign = lastSignKey(p);
        return sign !== null && daysBetween(sign, todayKey) < 7;
      }).length
    : 0;
  const oldestAsk = data && data.asks.length > 0
    ? Math.max(...data.asks.map((a) => waitingDays(a.createdAt, todayKey)))
    : null;
  const { mon, fri } = weekKeys(todayKey);
  const weekLabel = `${formatDateKey(mon)} – ${formatDateKey(fri)}`;

  const recapBlocks: { label: string; lines: string[] }[] = sections
    ? [
        { label: "Wins", lines: sections.wins },
        { label: "Blockers", lines: sections.blockers },
        { label: "Next week", lines: sections.nextWeek },
      ].filter((b) => b.lines.length > 0)
    : [];

  // v215: the Executive report's exceptions (every project the engine
  // does not call on track) and the drill-in list under a clicked tile.
  const exceptions = data ? data.projects.filter((p) => p.health !== "on_track") : [];
  const execDetailProjects = data && detail?.startsWith("exec:")
    ? detail === "exec:projects"
      ? data.projects
      : data.projects.filter((p) => p.health === detail.slice(5))
    : [];

  async function copyRecap() {
    try {
      await navigator.clipboard.writeText(recap);
      setCopied(true);
    } catch {
      // Clipboard unavailable (permissions, insecure context): the recap
      // stays on screen in full; saying "Copied" would be a lie.
    }
  }

  return (
    <div className="project-shell r3-sync">
      <AppSidebar />
      <main id="main-content" className="project-main">
        <ContentSheet>
        <PageHeader
          title="Weekly sync"
          subtitle={data
            ? `${data.projects.length} ${plural(data.projects.length, "project", "projects")} · ${data.asks.length} ${plural(data.asks.length, "ask", "asks")} waiting${verdictCounts.length > 0 ? ` · by the numbers: ${verdictCounts.join(", ")}` : ""}`
            : "Loading your sync..."}
        />
        {error && <p className="form-error" role="alert">{error}</p>}
        {data && (
          <>
            <p className="sync-week">
              <span className="sync-week-chip">Week of {weekLabel}</span>
            </p>

            <section className="sync-stats" aria-label="This week at a glance">
              <div className="sync-stat">
                <span className="sync-stat-value">
                  {checkedIn}
                  <span className="sync-stat-of"> / {data.projects.length}</span>
                </span>
                <span className="sync-stat-label">Projects checked in</span>
              </div>
              <div className="sync-stat">
                <span className="sync-stat-value">{data.asks.length}</span>
                <span className="sync-stat-label">Asks waiting</span>
              </div>
              <div className="sync-stat">
                <span className="sync-stat-value">{oldestAsk === null ? "—" : oldestAsk}</span>
                <span className="sync-stat-label">Oldest ask, in days</span>
              </div>
              <div className="sync-stat">
                <span className="sync-stat-value">{sections?.wins.length ?? 0}</span>
                <span className="sync-stat-label">Wins logged</span>
              </div>
              <div className="sync-stat">
                <span className="sync-stat-value">{sections?.blockers.length ?? 0}</span>
                <span className="sync-stat-label">Blockers open</span>
              </div>
            </section>

            <section className="sync-step">
              <div className="sync-step-head">
                <span className="sync-step-num" aria-hidden="true">1</span>
                <div>
                  <h2 className="sync-step-title">Check-ins</h2>
                  <p className="sync-step-sub">Every active project and where it stands.</p>
                </div>
              </div>
              <div className="sync-card">
                {anyChallenged && <StatusExplainer />}
                {data.projects.length === 0 ? (
                  <p className="muted">No active projects.</p>
                ) : (
                  <ul className="sync-checkins">
                    {data.projects.map((p) => {
                      return (
                        <li className="sync-checkin" key={p.id}>
                          <Link className="sync-checkin-link" to={`/app/projects/${p.id}`}>
                            <span className="sync-checkin-main">
                              <span className="sync-name">{p.name}</span>
                              <span className="sync-line">
                                {projectStatusLine(p, todayKey)}
                              </span>
                            </span>
                            <span className={`sync-health-chip tone-${p.health}`}>
                              <span className="sync-health-dot" aria-hidden="true" />
                              {HEALTH_LABEL[p.health]}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>

            <section className="sync-step">
              <div className="sync-step-head">
                <span className="sync-step-num" aria-hidden="true">2</span>
                <div>
                  <h2 className="sync-step-title">Asks waiting</h2>
                  <p className="sync-step-sub">Decisions you are chasing, soonest needed first.</p>
                </div>
              </div>
              {data.asks.length === 0 ? (
                <div className="sync-card">
                  <p className="muted">No asks waiting.</p>
                </div>
              ) : (
                <div className="sync-ask-grid">
                  {data.asks.map((a) => {
                    const hot =
                      (a.deadline !== null && daysBetween(todayKey, a.deadline) < 0) ||
                      waitingDays(a.createdAt, todayKey) >= 7;
                    return (
                      <Link
                        className={`sync-ask-card${hot ? " hot" : ""}`}
                        key={a.id}
                        to={`/app/projects/${a.projectId}?tab=decisions`}
                      >
                        <span className="sync-ask-title">{a.title}</span>
                        <span className="sync-meta">
                          {a.projectName} · {a.deadline ? `Needed by ${formatDateKey(a.deadline)}` : "No date set"} · {waitingAge(a.createdAt, todayKey)}
                        </span>
                        {a.recipients.length > 0 && (
                          <span className="sync-meta">Waiting on: {a.recipients.join(", ")}</span>
                        )}
                        {a.context && <span className="sync-context">{truncate(a.context)}</span>}
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {/* v160 (F-23): the narrative the auto recap cannot write --
                pre-filled from the week's facts, edited here, and copied
                as part of the recap below. Deliberately not saved: next
                week's page pre-fills afresh. v167: the textareas become
                click-to-edit bullet lists, per the kit layout. */}
            <section className="sync-step">
              <div className="sync-step-head">
                <span className="sync-step-num" aria-hidden="true">3</span>
                <div>
                  <h2 className="sync-step-title">Wins, blockers, next week</h2>
                  <p className="sync-step-sub">
                    Pre-filled from this week's activity. Edit the words before you copy the recap. Nothing here is saved.
                  </p>
                </div>
              </div>
              <div className="sync-card">
                {sections && (
                  <div className="sync-editors">
                    <SyncBulletEditor
                      title="Wins"
                      lines={sections.wins}
                      onChange={(wins) => setSections({ ...sections, wins })}
                    />
                    <SyncBulletEditor
                      title="Blockers"
                      lines={sections.blockers}
                      onChange={(blockers) => setSections({ ...sections, blockers })}
                    />
                    <SyncBulletEditor
                      title="Next week"
                      lines={sections.nextWeek}
                      onChange={(nextWeek) => setSections({ ...sections, nextWeek })}
                    />
                  </div>
                )}
              </div>
            </section>

            <section className="sync-step">
              <div className="sync-step-head">
                <span className="sync-step-num" aria-hidden="true">4</span>
                <div>
                  <h2 className="sync-step-title">Recap</h2>
                  <p className="sync-step-sub">
                    Three reports from the same numbers — pick the audience. The Copy button puts the plain-text version on your clipboard.
                  </p>
                </div>
              </div>
              <div className="sync-aud" role="tablist" aria-label="Report audience">
                {(["team", "executive", "sponsor"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={audience === key}
                    className={`sync-aud-btn${audience === key ? " on" : ""}`}
                    onClick={() => { setAudience(key); setDetail(null); setEditing(false); }}
                  >
                    {key === "team" ? "Team" : key === "executive" ? "Executive" : "Sponsor"}
                  </button>
                ))}
              </div>
              <p className="sync-aud-note">{AUDIENCE_NOTES[audience]}</p>
              <div className="sync-card sync-recap-card">
                <div className="sync-recap-head">
                  <div className="sync-recap-heading">
                    <span className="sync-recap-name">{audience === "team" ? "Weekly sync recap" : audience === "executive" ? "Executive report" : "Sponsor report"}</span>
                    <span className="sync-recap-meta">
                      {weekLabel} · {data.projects.length} {plural(data.projects.length, "project", "projects")}
                    </span>
                  </div>
                  <div className="sync-recap-actions">
                    <button type="button" className="sync-edit-btn" onClick={() => setEditing(!editing)}>
                      {editing ? "Close editor" : "Edit sections"}
                    </button>
                    <button type="button" className="btn btn-primary" onClick={copyRecap}>
                      {copied ? "Copied" : "Copy recap"}
                    </button>
                  </div>
                </div>
                {editing ? (
                  <div className="sync-edit">
                    <p className="sync-aud-note">
                      Sections for the {audience === "team" ? "Team" : audience === "executive" ? "Executive" : "Sponsor"} report.
                      Drag a section to reorder it, or use the arrows. Switch off what doesn't matter this week;
                      switch a library section on to add it. Your arrangement is saved on this device;
                      save it as a template below to keep it with your account.
                    </p>
                    <div className="sync-tpl">
                      <div className="sync-tpl-head">Templates for this report</div>
                      {templates.length > 0 ? (
                        <ul className="sync-tpl-list">
                          {templates.map((t) => (
                            <li key={t.id} className="sync-tpl-row">
                              {renamingId === t.id ? (
                                <>
                                  <input
                                    className="sync-tpl-input"
                                    value={renameText}
                                    onChange={(e) => setRenameText(e.target.value)}
                                    aria-label="Template name"
                                  />
                                  <button type="button" className="sync-edit-btn" onClick={() => renameTemplate(t)}>Save name</button>
                                  <button type="button" className="sync-edit-btn" onClick={() => setRenamingId(null)}>Cancel</button>
                                </>
                              ) : (
                                <>
                                  <span className="sync-tpl-name">{t.name}</span>
                                  <button type="button" className="sync-edit-btn" onClick={() => applyTemplate(t)}>Apply</button>
                                  <button type="button" className="sync-edit-btn" onClick={() => updateTemplate(t)}>Update</button>
                                  <button
                                    type="button"
                                    className="sync-edit-btn"
                                    onClick={() => {
                                      setRenamingId(t.id);
                                      setRenameText(t.name);
                                    }}
                                  >
                                    Rename
                                  </button>
                                  <button type="button" className="sync-edit-btn" onClick={() => deleteTemplate(t)}>Delete</button>
                                </>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="sync-aud-note">No templates yet. Arrange the sections below, then save the arrangement here to reuse it any week.</p>
                      )}
                      <div className="sync-tpl-save">
                        <input
                          className="sync-tpl-input"
                          value={templateName}
                          onChange={(e) => setTemplateName(e.target.value)}
                          placeholder="Name this arrangement"
                          aria-label="New template name"
                        />
                        <button type="button" className="sync-edit-btn" onClick={saveTemplate}>Save as template</button>
                      </div>
                      {templateError ? <p className="sync-tpl-error">{templateError}</p> : null}
                    </div>
                    <ul className="sync-edit-list">
                      {prefs.order.map((id, idx) => {
                        const on = !prefs.off.includes(id);
                        const label = sectionLabel(audience, id);
                        const move = (dir: -1 | 1) => {
                          const next = [...prefs.order];
                          const j = idx + dir;
                          if (j < 0 || j >= next.length) return;
                          [next[idx], next[j]] = [next[j], next[idx]];
                          setPrefs({ ...prefs, order: next });
                        };
                        return (
                          <li
                            key={id}
                            className={`sync-edit-row${on ? "" : " off"}`}
                            draggable
                            onDragStart={() => setDragId(id)}
                            onDragEnd={() => setDragId(null)}
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (!dragId || dragId === id) return;
                              const next = prefs.order.filter((x) => x !== dragId);
                              next.splice(next.indexOf(id), 0, dragId);
                              setPrefs({ ...prefs, order: next });
                            }}
                          >
                            <span className="sync-edit-handle" aria-hidden="true">⠿</span>
                            <span className="sync-edit-name">{label}</span>
                            <button type="button" className="sync-edit-move" aria-label={`Move ${label} up`} disabled={idx === 0} onClick={() => move(-1)}>↑</button>
                            <button type="button" className="sync-edit-move" aria-label={`Move ${label} down`} disabled={idx === prefs.order.length - 1} onClick={() => move(1)}>↓</button>
                            <button
                              type="button"
                              className={`sync-edit-toggle${on ? " on" : ""}`}
                              aria-pressed={on}
                              aria-label={`${label} ${on ? "on" : "off"}`}
                              onClick={() => setPrefs({ ...prefs, off: on ? [...prefs.off, id] : prefs.off.filter((x) => x !== id) })}
                            >
                              {on ? "On" : "Off"}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="sync-edit-foot">
                      <button type="button" className="sync-edit-btn" onClick={() => setPrefs(defaultSectionPrefs(audience))}>
                        Reset to default
                      </button>
                      <button type="button" className="btn btn-primary" onClick={() => setEditing(false)}>
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                <>
                {audience === "team" && (
                <>
                {enabled.map((id) => {
                  if (id === "checked_in") {
                    return (
                      <div className="sync-recap-block" key={id}>
                        <h3 className="sync-recap-h">Checked in</h3>
                        {data.projects.length === 0 ? (
                          <p className="sync-recap-p">No active projects.</p>
                        ) : (
                          <p className="sync-recap-p">{checkedInProse(data.projects)}</p>
                        )}
                      </div>
                    );
                  }
                  if (id === "waiting_on") {
                    if (data.asks.length === 0) return null;
                    return (
                      <div className="sync-recap-block" key={id}>
                        <h3 className="sync-recap-h">Waiting on</h3>
                        <ul className="sync-recap-list">
                          {data.asks.map((a) => (
                            <li key={a.id}>
                              <strong>{a.title}</strong> ({a.projectName}) — {askRecapTail(a, todayKey)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  }
                  if (id === "wins" || id === "blockers" || id === "next_week") {
                    const label = id === "wins" ? "Wins" : id === "blockers" ? "Blockers" : "Next week";
                    const block = recapBlocks.find((b) => b.label === label);
                    if (!block) return null;
                    return (
                      <div className="sync-recap-block" key={id}>
                        <h3 className="sync-recap-h">{block.label}</h3>
                        <ul className="sync-recap-list">
                          {block.lines.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    );
                  }
                  if (id === "milestones") {
                    const ms = data.milestones ?? [];
                    if (ms.length === 0) return null;
                    return (
                      <div className="sync-recap-block" key={id}>
                        <h3 className="sync-recap-h">Milestones ahead</h3>
                        <ul className="sync-recap-list">
                          {ms.map((mm, i) => (
                            <li key={i}>{formatDateKey(mm.date)}: {mm.title} ({mm.projectName})</li>
                          ))}
                        </ul>
                      </div>
                    );
                  }
                  if (id === "overdue") {
                    const od = data.overdueTasks ?? [];
                    if (od.length === 0) return null;
                    return (
                      <div className="sync-recap-block" key={id}>
                        <h3 className="sync-recap-h">Overdue tasks</h3>
                        <ul className="sync-recap-list">
                          {od.map((t, i) => (
                            <li key={i}><strong>{t.title}</strong> ({t.projectName}) — {t.owner}, due {formatDateKey(t.dueDate)}</li>
                          ))}
                        </ul>
                      </div>
                    );
                  }
                  return null;
                })}
                {enabled.includes("waiting_on") && data.asks.length === 0 && data.projects.length > 0 && delight && (
                  <p className="sync-recap-p sync-recap-clean">Clean sweep: nobody is waiting on anybody.</p>
                )}
                </>
                )}
                {audience === "executive" && (
                <>
                {enabled.map((id) => {
                  if (id === "counts") {
                    return (
                      <div key={id}>
                        <div className="sync-stats" aria-label="Portfolio status">
                          {([
                            ["exec:projects", data.projects.length, "Projects"],
                            ["exec:on_track", data.projects.filter((p) => p.health === "on_track").length, "On track"],
                            ["exec:at_risk", data.projects.filter((p) => p.health === "at_risk").length, "At risk"],
                            ["exec:off_track", data.projects.filter((p) => p.health === "off_track").length, "Off track"],
                          ] as [string, number, string][]).map(([key, n, label]) => (
                            <button
                              key={key}
                              type="button"
                              className="sync-stat sync-stat-btn"
                              aria-expanded={detail === key}
                              onClick={() => setDetail(detail === key ? null : key)}
                            >
                              <span className="sync-stat-value">{n}</span>
                              <span className="sync-stat-label">{label}</span>
                            </button>
                          ))}
                        </div>
                        {detail?.startsWith("exec:") && (
                          <div className="sync-detail">
                            {execDetailProjects.length === 0 ? (
                              <p className="sync-recap-p">None.</p>
                            ) : (
                              <ul className="sync-detail-list">
                                {execDetailProjects.map((p) => {
                                  const reasons = healthReasonsLine(p.healthReasons);
                                  return (
                                    <li key={p.id}>
                                      <strong>{p.name}</strong> — {statusHeadline(p)}{reasons ? ` ${reasons}.` : ""}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  }
                  if (id === "decisions") {
                    return (
                      <div className="sync-recap-block" key={id}>
                        <h3 className="sync-recap-h">Decisions needed</h3>
                        {data.asks.length === 0 ? (
                          <p className="sync-recap-p">None waiting.</p>
                        ) : (
                          <ol className="sync-recap-list sync-decisions">
                            {data.asks.map((a) => (
                              <li key={a.id}>
                                <strong>{a.title}</strong> ({a.projectName}) — {askRecapTail(a, todayKey)}
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    );
                  }
                  if (id === "exceptions") {
                    if (exceptions.length === 0) return null;
                    return (
                      <div className="sync-recap-block" key={id}>
                        <h3 className="sync-recap-h">Exceptions</h3>
                        <ul className="sync-recap-list">
                          {exceptions.map((p) => {
                            const reasons = healthReasonsLine(p.healthReasons);
                            return (
                              <li key={p.id}>
                                <strong>{p.name}</strong> — {statusHeadline(p)}{reasons ? ` ${reasons}.` : ""}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  }
                  if (id === "milestones") {
                    const ms = data.milestones ?? [];
                    if (ms.length === 0) return null;
                    return (
                      <div className="sync-recap-block" key={id}>
                        <h3 className="sync-recap-h">Milestones ahead</h3>
                        <ul className="sync-recap-list">
                          {ms.map((mm, i) => (
                            <li key={i}>{formatDateKey(mm.date)}: <strong>{mm.title}</strong> ({mm.projectName})</li>
                          ))}
                        </ul>
                      </div>
                    );
                  }
                  if (id === "wins" || id === "blockers") {
                    const label = id === "wins" ? "Wins" : "Blockers";
                    const block = recapBlocks.find((b) => b.label === label);
                    if (!block) return null;
                    return (
                      <div className="sync-recap-block" key={id}>
                        <h3 className="sync-recap-h">{label}</h3>
                        <ul className="sync-recap-list">
                          {block.lines.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    );
                  }
                  return null;
                })}
                </>
                )}
                {audience === "sponsor" && (
                <>
                {data.projects.length === 0 ? (
                  <p className="sync-recap-p">No active projects.</p>
                ) : data.projects.map((p) => {
                  const pAsks = data.asks.filter((a) => a.projectId === p.id);
                  const budgetKey = `sponsor:${p.id}:budget`;
                  const workKey = `sponsor:${p.id}:work`;
                  const pct = (p.tasksTotal ?? 0) > 0
                    ? p.percentComplete != null
                      ? Math.round(p.percentComplete * 100)
                      : Math.round(((p.tasksDone ?? 0) / (p.tasksTotal ?? 1)) * 100)
                    : null;
                  const facts: string[] = [];
                  if (p.overdueTasks > 0) facts.push(`${p.overdueTasks} ${plural(p.overdueTasks, "task", "tasks")} past due`);
                  if ((p.highRisks ?? 0) > 0) facts.push(`${p.highRisks} high ${plural(p.highRisks ?? 0, "risk", "risks")} open`);
                  else if ((p.openRisks ?? 0) > 0) facts.push(`${p.openRisks} ${plural(p.openRisks ?? 0, "risk", "risks")} open`);
                  if ((p.pendingChanges ?? 0) > 0) facts.push(`${p.pendingChanges} scope ${plural(p.pendingChanges ?? 0, "change", "changes")} awaiting approval`);
                  const showWaiting = enabled.includes("waiting") && pAsks.length > 0;
                  const showFigures = enabled.includes("figures") && (p.bac != null || pct !== null);
                  const showFacts = enabled.includes("facts") && facts.length > 0;
                  const showRisks = enabled.includes("top_risks") && (p.topRisks ?? []).length > 0;
                  const showChanges = enabled.includes("changes") && (p.pendingChangeTitles ?? []).length > 0;
                  const nothingToShow = !(showWaiting || showFigures || showFacts || showRisks || showChanges);
                  return (
                    <div className="sync-sponsor-card" key={p.id}>
                      <div className="sync-sponsor-head">
                        <span className="sync-sponsor-name">{p.name}</span>
                        <span className={`sync-health-chip tone-${p.health}`}>
                          <span className="sync-health-dot" aria-hidden="true" />
                          {HEALTH_LABEL[p.health]}
                        </span>
                      </div>
                      {nothingToShow && <p className="sync-sponsor-facts">Nothing outstanding.</p>}
                      {enabled.map((id) => {
                        if (id === "waiting") {
                          if (!showWaiting) return null;
                          return (
                            <div className="sync-recap-block" key={id}>
                              <h3 className="sync-recap-h">Waiting on a decision</h3>
                              <ul className="sync-recap-list">
                                {pAsks.map((a) => (
                                  <li key={a.id}>
                                    <strong>{a.title}</strong> — {askRecapTail(a, todayKey)}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          );
                        }
                        if (id === "figures") {
                          if (!showFigures) return null;
                          return (
                            <div key={id}>
                              <div className="sync-stats" aria-label={`${p.name} figures`}>
                                {p.bac != null && (
                                  <button type="button" className="sync-stat sync-stat-btn" aria-expanded={detail === budgetKey} onClick={() => setDetail(detail === budgetKey ? null : budgetKey)}>
                                    <span className={statValueClass(fmtMoney(p.bac))}>{fmtMoney(p.bac)}</span>
                                    <span className="sync-stat-label">Budget</span>
                                  </button>
                                )}
                                {p.bac != null && (
                                  <button type="button" className="sync-stat sync-stat-btn" aria-expanded={detail === budgetKey} onClick={() => setDetail(detail === budgetKey ? null : budgetKey)}>
                                    <span className={statValueClass(fmtMoney(p.spent ?? 0))}>{fmtMoney(p.spent ?? 0)}</span>
                                    <span className="sync-stat-label">Spent</span>
                                  </button>
                                )}
                                {p.forecast != null && (
                                  <button type="button" className="sync-stat sync-stat-btn" aria-expanded={detail === budgetKey} onClick={() => setDetail(detail === budgetKey ? null : budgetKey)}>
                                    <span className={statValueClass(fmtMoney(p.forecast))}>{fmtMoney(p.forecast)}</span>
                                    <span className="sync-stat-label">Forecast final cost</span>
                                  </button>
                                )}
                                {pct !== null && (
                                  <button type="button" className="sync-stat sync-stat-btn" aria-expanded={detail === workKey} onClick={() => setDetail(detail === workKey ? null : workKey)}>
                                    <span className="sync-stat-value">{pct}%</span>
                                    <span className="sync-stat-label">Work complete</span>
                                  </button>
                                )}
                              </div>
                              {detail === budgetKey && p.bac != null && (
                                <div className="sync-detail">
                                  Budget {fmtMoney(p.bac)} · Spent {fmtMoney(p.spent ?? 0)} · Remaining {fmtMoney(p.bac - (p.spent ?? 0))}
                                  {p.cpi != null ? ` · CPI ${p.cpi.toFixed(2)}` : ""}
                                  {p.spi != null ? ` · SPI ${p.spi.toFixed(2)}` : ""}
                                </div>
                              )}
                              {detail === workKey && (
                                <div className="sync-detail">
                                  {p.tasksDone ?? 0} of {p.tasksTotal ?? 0} tasks done
                                  {p.overdueTasks > 0 ? ` · ${p.overdueTasks} past due` : ""}
                                </div>
                              )}
                            </div>
                          );
                        }
                        if (id === "facts") {
                          if (!showFacts) return null;
                          return <p className="sync-sponsor-facts" key={id}>{facts.join(" · ")}</p>;
                        }
                        if (id === "top_risks") {
                          if (!showRisks) return null;
                          return (
                            <div className="sync-recap-block" key={id}>
                              <h3 className="sync-recap-h">Top risks</h3>
                              <ul className="sync-recap-list">
                                {(p.topRisks ?? []).map((t, i) => (
                                  <li key={i}>{t}</li>
                                ))}
                              </ul>
                            </div>
                          );
                        }
                        if (id === "changes") {
                          if (!showChanges) return null;
                          return (
                            <div className="sync-recap-block" key={id}>
                              <h3 className="sync-recap-h">Scope changes awaiting approval</h3>
                              <ul className="sync-recap-list">
                                {(p.pendingChangeTitles ?? []).map((t, i) => (
                                  <li key={i}>{t}</li>
                                ))}
                              </ul>
                            </div>
                          );
                        }
                        return null;
                      })}
                    </div>
                  );
                })}
                </>
                )}
                </>
                )}
              </div>
            </section>
          </>
        )}
        </ContentSheet>
      </main>
    </div>
  );
}
