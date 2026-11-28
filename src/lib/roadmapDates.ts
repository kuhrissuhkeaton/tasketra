// R4: the roadmap range is rendered by the one day formatter now
// (src/lib/format.ts fmtRange — the two-function contract, plan §3.2).
// This module stays only as the import path its callers already use.
export { fmtRange as fmtRoadmapRange } from "./format";
