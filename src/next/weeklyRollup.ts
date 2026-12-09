// The weekly summary across all your projects (the classic Weekly sync,
// now a choice in Reports). The words come from the same tested builders
// the classic page used (lib/syncRecap), so the text people copy is
// unchanged; this file only turns that text into blocks for the preview.
import type { WeeklySyncData } from "../lib/api";
import { buildExecutiveRecap, buildRecap, buildSponsorRecap, type SyncSections } from "../lib/syncRecap";
import type { SyncAudience } from "../lib/syncSections";

/** The value the Reports project picker uses for "All my projects". */
export const ALL_PROJECTS = "all";

export const ROLLUP_AUDIENCES: { key: SyncAudience; label: string; help: string }[] = [
  { key: "team", label: "My team", help: "Every project's status, what is waiting on whom, and your notes for the week." },
  { key: "executive", label: "Leadership", help: "Counts, decisions needed and the exceptions. Short on purpose." },
  { key: "sponsor", label: "A sponsor", help: "What is waiting on them, the figures, top risks and scope changes." },
];

/** The text to copy or send, for one audience and the sections switched on. */
export function rollupText(audience: SyncAudience, data: WeeklySyncData, todayKey: string, sections: string[], notes: SyncSections): string {
  if (audience === "executive") return buildExecutiveRecap(data, todayKey, sections);
  if (audience === "sponsor") return buildSponsorRecap(data, todayKey, sections);
  return buildRecap(data, todayKey, notes, { delight: false, order: sections });
}

export type RollupNode = { kind: "heading" | "text"; text: string } | { kind: "list"; items: string[] };

/**
 * The recap text as preview groups, in the text's own order: the first
 * line is the title; a blank line starts a new group; a line ending in ":"
 * is a small heading; "- " lines become a list; anything else is a line of
 * text. Keeping the order means the preview reads exactly like the copy.
 */
export function rollupBlocks(text: string): { title: string; groups: RollupNode[][] } {
  const [title = "", ...rest] = text.split("\n");
  const groups: RollupNode[][] = [];
  let cur: RollupNode[] = [];
  const close = () => { if (cur.length) groups.push(cur); cur = []; };
  for (const raw of rest) {
    const line = raw.trimEnd();
    if (!line.trim()) { close(); continue; }
    if (line.startsWith("- ")) {
      const last = cur[cur.length - 1];
      if (last && last.kind === "list") last.items.push(line.slice(2));
      else cur.push({ kind: "list", items: [line.slice(2)] });
    } else if (line.endsWith(":")) {
      cur.push({ kind: "heading", text: line.slice(0, -1) });
    } else {
      cur.push({ kind: "text", text: line.trim() });
    }
  }
  close();
  return { title, groups };
}
