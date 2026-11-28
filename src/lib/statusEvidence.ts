// The check-in composer's stated-status vocabulary (v143): the pills a
// member picks when THEY state a status. The labels are healthLabels'
// HEALTH_LABEL — a stated value and a computed verdict share words; what
// differs is who is speaking, and the surfaces keep that straight.
//
// R3 removed this module's old second job: statusEvidence() assembled
// the composer's evidence-line phrases from counts the caller
// re-derived client-side — including blocked-task and quiet-day counts
// that are NOT engine inputs (plan §2.3 C5's closed list), counted
// against a UTC "today". The composer's phrases now come from the
// engine's reason codes on the portfolio payload (healthLabels'
// healthReasonPhrase/healthReasonsLine), like every other surface.

import { HEALTH_LABEL } from "./healthLabels";

export type StatedHealth = "on_track" | "at_risk" | "off_track";

export const STATED_HEALTH_LABEL: Record<StatedHealth, string> = HEALTH_LABEL;

export const STATED_HEALTH_PILL: Record<StatedHealth, string> = {
  on_track: "pill-green",
  at_risk: "pill-gold",
  off_track: "pill-red",
};

export const STATED_HEALTH_VALUES: StatedHealth[] = ["on_track", "at_risk", "off_track"];
