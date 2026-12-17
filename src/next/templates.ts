// The "Pick a starting point" options (mockup U2): the built-in templates,
// the person's own saved templates, and a blank start. Pure.
import type { ProjectApproach } from "../lib/projectView";
import type { UserTemplate } from "../lib/api";
import { PROJECT_TEMPLATES, planPhases, templateCounts } from "../lib/projectTemplates";

export type StartOption = {
  /** Template id sent to the server; "" for a blank project. */
  id: string;
  name: string;
  blurb: string;
  /** "5 phases, 23 tasks" */
  meta: string;
  /** Phase names, in order, for the preview. Empty when unknown. */
  phases: string[];
  /** One line on what you get, for the preview. */
  includes: string;
  approach?: ProjectApproach;
  kind: "builtin" | "saved" | "blank";
};

const n = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`;

export function startOptions(saved: UserTemplate[] = []): StartOption[] {
  const builtins: StartOption[] = PROJECT_TEMPLATES.map((t) => {
    const c = templateCounts(t);
    return {
      id: t.id,
      name: t.name,
      blurb: t.blurb,
      meta: `${n(c.phases, "phase")}, ${n(c.tasks, "task")}`,
      phases: planPhases(t).map((p) => p.title),
      includes: `${n(c.tasks, "task")}, ${n(c.milestones, "milestone")}, ${n(c.risks, "risk")} and ${n(c.stakeholders, "stakeholder role")}. Best for: ${t.bestFor}`,
      approach: t.suggestedApproach,
      kind: "builtin",
    };
  });
  const own: StartOption[] = saved.map((t) => ({
    id: t.id,
    name: t.name,
    blurb: t.description || "One of your saved templates.",
    meta: `${n(t.counts.phases, "phase")}, ${n(t.counts.tasks, "task")}`,
    phases: [],
    includes: t.summary,
    kind: "saved",
  }));
  const blank: StartOption = {
    id: "",
    name: "Start blank",
    blurb: "No template. Add stages and tasks yourself.",
    meta: "0 tasks",
    phases: [],
    includes: "An empty project. You can apply a template later.",
    kind: "blank",
  };
  return [...builtins, ...own, blank];
}
