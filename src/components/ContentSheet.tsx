import type { ReactNode } from "react";
import { PausedBanner } from "./PausedBanner";

/**
 * v184 (redesign Phase 1, token sheet §4): the content sheet -- layer 3 of
 * the frame. Every screen's work sits on one --card surface with a 1px
 * --border edge and the 20px sheet radius, on the --page background.
 *
 * v184.1: the main app screens are wrapped in it now (Kk at the v184
 * visual gate: unwrapped screens "look like panels floating"). There is
 * no central layout component -- each page renders its own shell -- so
 * the wrap is per-screen, around the children of each page's <main>:
 * Today, Projects (Dashboard), ProjectHome (every project tab, via its
 * one shared layout), Decisions, Risks & Issues, Weekly Sync, Workload,
 * People, Account, Billing, Founder hub, Learn (hub + article views),
 * What's new and My activity. Print routes, public share pages, auth
 * pages and modal/drawer internals are deliberately NOT wrapped; a
 * screen's own panels and content are unchanged inside the sheet --
 * only the surface and the outer padding are new.
 */
export function ContentSheet({
  children,
  className,
  labelledBy,
}: {
  children: ReactNode;
  className?: string;
  labelledBy?: string;
}) {
  return (
    <div
      className={className ? `content-sheet ${className}` : "content-sheet"}
      aria-labelledby={labelledBy}
    >
      {/* v219: the paused (read-only) workspace bar rides at the top of
          every sheet; it renders nothing unless the plan is paused. */}
      <PausedBanner />
      {children}
    </div>
  );
}
