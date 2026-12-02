// v172 (Plan A, "Layer It"): the standard/full project home used to open
// with a stack — a setup checklist in the page head, a health strip, up
// to three notice banners, then the cockpit gauges — five surfaces all
// answering "how is this project?" before the work started. The status
// tier merged them into one card.
//
// v186 (redesign Phase 3): the tier becomes the Overview's headline
// block, per the approved mockup — the verdict AS the page headline
// ("Off track — 7 high risks"), the evidence line under it with the
// stated check-in line appended, the pill at the right. The progress
// row (bar, tasks-done count, decisions chip, next-up button) retires:
// those numbers now live in the Overview's stat cards, Up next panel,
// and the sidebar's Decisions badge, each in its own home (Phase 0
// §3). The quiet notice lines and the first-run checklist stay, as
// does every tab's standalone HealthStrip — this block exists only on
// the home tab, exactly as the tier did.

import { useEffect, useState, type ReactNode } from "react";
import { api, type PortfolioProjectSummary, type ProjectStage } from "../lib/api";
import { projectReasonParts } from "../lib/projectReason";
import { HEALTH_LABEL, statedLine } from "../lib/healthLabels";
import { fmtMoment } from "../lib/format";

type BaselineLike = {
  baseline: { lockedAt: string; taskCount: number } | null;
  variance: { movedTasks: unknown[]; addedTasks: number; removedTasks: number } | null;
} | null;

const PILL: Record<PortfolioProjectSummary["health"], string> = {
  on_track: "pill-green",
  at_risk: "pill-gold",
  off_track: "pill-red",
};

export function StatusTier({
  projectId,
  projectName,
  stage,
  purpose,
  sizeLabel,
  hiddenCount,
  isOwner,
  baselineData,
  checklist,
  refreshKey,
  onOpenTab,
  onShowAllTabs,
}: {
  projectId: string;
  projectName?: string;
  stage: ProjectStage;
  purpose?: string;
  sizeLabel: string | null; // non-null when a size view is hiding tabs
  hiddenCount: number;
  isOwner: boolean;
  baselineData: BaselineLike;
  checklist?: ReactNode;
  refreshKey?: string;
  onOpenTab: (tab: string) => void;
  onShowAllTabs: () => void;
}) {
  const [summary, setSummary] = useState<PortfolioProjectSummary | null>(null);

  useEffect(() => {
    let live = true;
    try {
      Promise.resolve(api.getPortfolio(projectId))
        .then((d) => { if (live) setSummary(d?.projects?.find((x) => x.id === projectId) ?? null); })
        .catch(() => {});
    } catch {
      // Nothing to show: the headline is optional, the page still works.
    }
    return () => { live = false; };
  }, [projectId, refreshKey]);

  const showCharterNote = !purpose && (stage === "plan" || stage === "execute");
  const baseline = baselineData?.baseline;
  const variance = baselineData?.variance;
  const baselineMoved =
    variance && (variance.movedTasks.length > 0 || variance.addedTasks > 0 || variance.removedTasks > 0);

  // The headline block renders only once the summary lands (the strip
  // behaved the same way); the notes and checklist below render
  // regardless, as they did inside the tier card.
  let headlineBlock: ReactNode = null;
  if (summary?.closed_at) {
    headlineBlock = (
      <>
        <div className="ov-eyebrow">{projectName ? `${projectName} · Overview` : "Overview"}</div>
        <div className="ov-headline-row">
          <h1 className="ov-headline">Closed</h1>
          <span className="pill pill-neutral">Closed</span>
        </div>
        <p className="ov-evidence">
          This project has been closed. Everything stays readable — reopen it from the Closure tab if work resumes.
        </p>
      </>
    );
  } else if (summary) {
    const isNew = summary.totalTasks === 0 && summary.health === "on_track" && !summary.statedHealth;
    const parts = projectReasonParts(summary).filter((p) => !p.nextUp);
    const firstPart = parts[0]?.text;
    const headline = isNew
      ? "New — nothing flagged yet"
      : firstPart
        ? `${HEALTH_LABEL[summary.health]} — ${firstPart.charAt(0).toLowerCase()}${firstPart.slice(1)}`
        : `${HEALTH_LABEL[summary.health]} — nothing flagged`;
    headlineBlock = (
      <>
        <div className="ov-eyebrow">{projectName ? `${projectName} · Overview` : "Overview"}</div>
        <div className="ov-headline-row">
          <h1 className="ov-headline">{headline}</h1>
          <span className={`pill ${isNew ? "hs-new" : PILL[summary.health]}`}>{isNew ? "New" : HEALTH_LABEL[summary.health]}</span>
        </div>
        <p className="ov-evidence">
          {parts.length > 0 && (
            <>
              Evidence:{" "}
              {parts.map((p, i) => (
                <span key={p.text}>
                  {i > 0 && ", "}
                  {p.tab ? (
                    <button type="button" className="hs-link" onClick={() => onOpenTab(p.tab!)}>{p.text}</button>
                  ) : (
                    p.text
                  )}
                </span>
              ))}
              .{" "}
            </>
          )}
          {statedLine(summary, { isOwner, formatDate: (iso: string) => fmtMoment(iso, null, { dayOnly: true }) })}
        </p>
      </>
    );
  }

  return (
    <section className="status-tier" aria-label="Project status">
      {headlineBlock}

      {sizeLabel && (
        <p className="status-note">
          Showing the {sizeLabel} view, which hides {hiddenCount} tabs.{" "}
          {isOwner && (
            <button type="button" className="view-banner-link" onClick={onShowAllTabs}>
              Show all sections
            </button>
          )}
        </p>
      )}
      {showCharterNote && (
        <p className="status-note">
          This project is under way without a charter. A short one, why it exists, who it is for, what done looks
          like, settles the scope questions before they become arguments.{" "}
          <button type="button" className="view-banner-link" onClick={() => onOpenTab("charter")}>
            Write the charter
          </button>
        </p>
      )}
      {baseline && (
        <p className="status-note">
          Baseline locked {fmtMoment(baseline.lockedAt, null, { dayOnly: true })} · {baseline.taskCount} tasks
          {variance
            ? baselineMoved
              ? ` · since then: ${variance.movedTasks.length} moved, ${variance.addedTasks} added, ${variance.removedTasks} removed`
              : " · nothing has moved against it yet"
            : ""}{" "}
          <button type="button" className="view-banner-link" onClick={() => onOpenTab("roadmap")}>
            See it on the Roadmap
          </button>
        </p>
      )}
      {baselineData && !baseline && stage === "execute" && (
        <p className="status-note">
          No baseline locked yet. Once the plan settles, locking one gives you a fixed point to measure slippage
          against.{" "}
          <button type="button" className="view-banner-link" onClick={() => onOpenTab("roadmap")}>
            Go to the Roadmap
          </button>
        </p>
      )}

      {checklist}
    </section>
  );
}
