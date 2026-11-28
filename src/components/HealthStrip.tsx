import { useEffect, useState } from "react";
import { api, type PortfolioProjectSummary } from "../lib/api";
import { projectReasonParts } from "../lib/projectReason";
import { HEALTH_LABEL, statedLine } from "../lib/healthLabels";
import { fmtMoment } from "../lib/format";

const LABEL = HEALTH_LABEL;
const PILL: Record<PortfolioProjectSummary["health"], string> = { on_track: "pill-green", at_risk: "pill-gold", off_track: "pill-red" };

/**
 * One calm line under a project's title: how it is doing and why. Read-only, built from the
 * same portfolio rollup the Projects list uses (no new health logic). If the data cannot load,
 * it renders nothing and the page is unchanged.
 */
export function HealthStrip({ projectId, refreshKey, onOpenTab, bare, isOwner }: { projectId: string; refreshKey?: string; onOpenTab: (tab: string) => void; bare?: boolean; isOwner?: boolean }) {
  const [summary, setSummary] = useState<PortfolioProjectSummary | null>(null);

  // Refetch when the tab changes as well as when the project does: work added
  // in one tab (the first task, say) should update this strip when the person
  // moves on, instead of still announcing the state from first load. The old
  // summary stays on screen while refetching so the strip doesn't flicker.
  useEffect(() => {
    let live = true;
    try {
      Promise.resolve(api.getPortfolio(projectId))
        .then((d) => { if (live) setSummary(d?.projects?.find((x) => x.id === projectId) ?? null); })
        .catch(() => {});
    } catch {
      // Nothing to show: the strip is optional.
    }
    return () => { live = false; };
  }, [projectId, refreshKey]);

  if (!summary) return null;
  // A closed project is done, not "off track": its leftover overdue counts
  // are history, not a current health signal.
  if (summary.closed_at) {
    return (
      <div className={bare ? "hs-strip hs-bare" : "hs-strip"} role="status" aria-label="Project health">
        <span className="pill pill-neutral">Closed</span>
        <span className="hs-why">This project has been closed. Everything stays readable — reopen it from the Closure tab if work resumes.</span>
      </div>
    );
  }
  const allParts = projectReasonParts(summary);
  // R3 (plan §2.2): the pill ALWAYS wears the engine verdict — a stated
  // check-in status never outranks it (the v156 rule is reversed). The
  // stated status shows only as line 2's attributed, dated quote. The
  // "New" neutral state is unchanged: it requires that nothing was ever
  // stated — a stated status is a real statement, not a default.
  const isNew = summary.totalTasks === 0 && summary.health === "on_track" && !summary.statedHealth;
  const headline = summary.health;
  // v151 (Part A2): the stage-checklist hint does not belong in the health
  // strip -- inside the project it read as a second, disagreeing task list
  // (the Next Step card owns "what's next" here). The hint stays on the
  // Dashboard rows, where it names its stage. If it was the only part, the
  // strip falls back to a plain "Nothing flagged".
  const parts = allParts.filter((p) => !p.nextUp);
  const shownParts = parts.length > 0 ? parts : [{ text: "Nothing flagged" }];

  return (
    <div className={bare ? "hs-strip hs-bare" : "hs-strip"} role="status" aria-label="Project health">
      <span className={`pill ${isNew ? "hs-new" : PILL[headline]}`}>{isNew ? "New" : LABEL[headline]}</span>
      <span className="hs-why">
        {shownParts.map((p, i) => (
          <span key={p.text}>
            {i > 0 && ", "}
            {p.tab ? (
              <button type="button" className="hs-link" onClick={() => onOpenTab(p.tab!)}>{p.text}</button>
            ) : (
              p.text
            )}
          </span>
        ))}
      </span>
      <span className="hs-stated">
        {statedLine(summary, { isOwner: isOwner ?? false, formatDate: (iso: string) => fmtMoment(iso, null, { dayOnly: true }) })}
      </span>
    </div>
  );
}
