// The four stage names as the new app writes them. "Do" is the server's
// "execute" stage. Plain, so the server's emailed reports can use it too.
export type StageKey = "initiate" | "plan" | "execute" | "close";
export const STAGE_LABEL: Record<StageKey, string> = { initiate: "Initiate", plan: "Plan", execute: "Do", close: "Close" };
