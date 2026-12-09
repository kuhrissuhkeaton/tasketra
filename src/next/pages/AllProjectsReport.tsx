import { useEffect, useMemo, useState } from "react";
import { api, type WeeklySyncData } from "../../lib/api";
import { todayKeyInZone } from "../../lib/format";
import { buildSyncSections, type SyncSections } from "../../lib/syncRecap";
import { SYNC_SECTION_LIBRARY, enabledSectionIds, useSectionPrefs, type SyncAudience } from "../../lib/syncSections";
import { LoadError, Loading } from "../states";
import { useToast } from "../Toast";
import { ROLLUP_AUDIENCES, rollupBlocks, rollupText } from "../weeklyRollup";

const NOTES: { key: keyof SyncSections; label: string; help: string }[] = [
  { key: "wins", label: "Wins", help: "What went well this week." },
  { key: "blockers", label: "Blockers", help: "What is stuck, and on what." },
  { key: "nextWeek", label: "Next week", help: "What has to happen before the next sync." },
];
const NOTE_SECTION: Record<keyof SyncSections, string> = { wins: "wins", blockers: "blockers", nextWeek: "next_week" };

/**
 * Reports, "All my projects": the week across every project you can see,
 * for your team, leadership or a sponsor. Replaces the classic Weekly sync.
 * The form sits beside the preview, like the one-project report.
 */
export function AllProjectsReport({ picker }: { picker: React.ReactNode }) {
  const toast = useToast();
  const [data, setData] = useState<WeeklySyncData | null>(null);
  const [failed, setFailed] = useState(false);
  const [audience, setAudience] = useState<SyncAudience>("team");
  const [prefs, setPrefs] = useSectionPrefs(audience);
  const [notes, setNotes] = useState<SyncSections>({ wins: "", blockers: "", nextWeek: "" });
  const todayKey = todayKeyInZone();

  async function load() {
    setFailed(false);
    setData(null);
    try {
      const d = await api.getWeeklySync();
      setData(d);
      setNotes(buildSyncSections(d, todayKey));
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { void load(); }, []);

  const sections = enabledSectionIds(prefs);
  const text = useMemo(() => (data ? rollupText(audience, data, todayKey, sections, notes) : ""), [data, audience, todayKey, sections.join(","), notes]);
  const doc = useMemo(() => rollupBlocks(text), [text]);
  const audienceInfo = ROLLUP_AUDIENCES.find((a) => a.key === audience)!;
  const noteFields = audience === "team" ? NOTES.filter((n) => sections.includes(NOTE_SECTION[n.key])) : [];

  function toggle(id: string) {
    const off = prefs.off.includes(id) ? prefs.off.filter((x) => x !== id) : [...prefs.off, id];
    setPrefs({ ...prefs, off });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: "Copied", detail: "Paste it into an email or chat." });
    } catch {
      toast.show({ title: "That did not copy", detail: "Your browser blocked it. Try Download as PDF instead." });
    }
  }

  return (
    <div className="nx-rb">
      <section className="nx-card nx-card-pad nx-rb-form nx-no-print" aria-label="Build a report for all your projects">
        {picker}

        <fieldset className="nx-rb-q">
          <legend className="nx-rb-legend">1. Who is it for?</legend>
          <div className="nx-rb-choices" role="radiogroup" aria-label="Who is it for?">
            {ROLLUP_AUDIENCES.map((a) => (
              <button key={a.key} type="button" role="radio" aria-checked={audience === a.key} className="nx-chip" onClick={() => setAudience(a.key)}>{a.label}</button>
            ))}
          </div>
          <p className="nx-muted nx-rb-help">{audienceInfo.help}</p>
        </fieldset>

        <fieldset className="nx-rb-q">
          <legend className="nx-rb-legend">2. What to include</legend>
          <div className="nx-rb-checks">
            {SYNC_SECTION_LIBRARY[audience].map((s) => (
              <label key={s.id} className="nx-check-row">
                <input type="checkbox" checked={!prefs.off.includes(s.id)} onChange={() => toggle(s.id)} />
                {s.label}
              </label>
            ))}
          </div>
        </fieldset>

        {noteFields.length > 0 && (
          <fieldset className="nx-rb-q">
            <legend className="nx-rb-legend">3. Your notes for the week</legend>
            <p className="nx-muted nx-rb-help nx-rb-help-top">We started these from your projects. Change anything; one item per line. Nothing here is saved.</p>
            {noteFields.map((n) => (
              <div key={n.key} className="nx-field">
                <label className="nx-field-label" htmlFor={`nx-rollup-${n.key}`}>{n.label}</label>
                <textarea
                  id={`nx-rollup-${n.key}`}
                  className="nx-input nx-rollup-note"
                  rows={3}
                  value={notes[n.key]}
                  placeholder={n.help}
                  onChange={(e) => setNotes({ ...notes, [n.key]: e.target.value })}
                />
              </div>
            ))}
          </fieldset>
        )}

        <div className="nx-rb-q">
          <p className="nx-rb-legend">Share it</p>
          <div className="nx-rb-actions">
            <button type="button" className="nx-btn nx-btn-primary" onClick={copy} disabled={!data}>Copy as text</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => window.print()} disabled={!data}>Download as PDF</button>
          </div>
          <p className="nx-muted nx-rb-help">Emailing on a schedule works one project at a time. Pick a project above to set that up.</p>
        </div>
      </section>

      <div className="nx-rb-preview">
        <p className="nx-eyebrow nx-no-print">Preview, updates as you choose</p>
        {failed ? (
          <LoadError what="the week across your projects" onRetry={load} />
        ) : !data ? (
          <Loading label="Writing the summary" />
        ) : (
          <article className="nx-card nx-rb-doc" aria-label="Report: all my projects">
            <header className="nx-rb-doc-head">
              <p className="nx-rb-week">All my projects</p>
              <h2 className="nx-rb-title">{doc.title}</h2>
            </header>
            {doc.groups.map((g, i) => (
              <section key={i} className="nx-rb-sec nx-rollup-group">
                {g.map((n, j) => n.kind === "list"
                  ? <ul key={j} className="nx-rb-work">{n.items.map((it, k) => <li key={k}>{it}</li>)}</ul>
                  : n.kind === "heading" ? <h3 key={j}>{n.text}</h3> : <p key={j}>{n.text}</p>)}
              </section>
            ))}
          </article>
        )}
      </div>
    </div>
  );
}

