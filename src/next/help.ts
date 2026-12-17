import { GUIDES } from "./guides";
import { NEXT_BASE } from "./nav";

export const HELP_TOPICS = ["Tasks and timelines", "Projects and setup", "Team and access", "Risks and decisions", "Communication and reporting", "Account and settings"] as const;
export type HelpTopic = typeof HELP_TOPICS[number];

/** Setup is a personal checklist. Opening a step does not mark it complete. */
export const HELP_STEPS: { id: string; title: string; blurb: string; to: string; action: string; topic: HelpTopic }[] = [
  { id: "project", title: "Start a project from a template", blurb: "Stages, tasks and risks are ready to edit.", to: `${NEXT_BASE}/projects/new`, action: "Pick a template", topic: "Projects and setup" },
  { id: "task", title: "Give each task one owner and one date", blurb: "Open Tasks inside a project and fill in the gaps.", to: `${NEXT_BASE}/projects`, action: "Open your projects", topic: "Tasks and timelines" },
  { id: "timeline", title: "Check the timeline", blurb: "Dates, gates and what waits on what.", to: `${NEXT_BASE}/timeline`, action: "See the timeline", topic: "Tasks and timelines" },
  { id: "risks", title: "Keep risks and decisions moving", blurb: "Each one gets an owner and a next step.", to: `${NEXT_BASE}/risks`, action: "Open risks", topic: "Risks and decisions" },
  { id: "meetings", title: "Log your meetings", blurb: "Turn what was agreed into tasks.", to: `${NEXT_BASE}/meetings`, action: "Open meetings", topic: "Communication and reporting" },
  { id: "report", title: "Send the weekly status", blurb: "Build it for your sponsor, team or client in a minute.", to: `${NEXT_BASE}/reports`, action: "Build a report", topic: "Communication and reporting" },
];

type HelpQuestion = { id: string; q: string; a: string; topic: HelpTopic; keywords?: string; steps?: readonly string[] };

export const HELP_QUESTIONS = [
  {
    id: "missing-task", q: "Why isn't a task on My work?", topic: "Tasks and timelines",
    a: "My tasks shows open work assigned to you. Blocked tasks are in Waiting on, and tasks without an owner are in Unassigned.",
    keywords: "missing tasks assignment assigning assign assignee owner blocked overdue find task",
    steps: ["Open Tasks in the project and select the task.", "Find Owner in the task details and choose the person responsible.", "Check My work again. For a task you finished, check its status in the project."],
  },
  {
    id: "inbox", q: "How do I filter or snooze an Inbox update?", topic: "Communication and reporting",
    a: "Use Project to narrow the Inbox. Open an update to read its conversation and reply when your project role allows it.",
    keywords: "reply replies conversation notification message defer reminder filter",
    steps: ["Choose a project in the Inbox filter.", "Open the update you want to come back to and choose a Snooze duration.", "Open Snoozed to find it early or return it to the Inbox. Snoozes are saved in your browser."],
  },
  { id: "today", q: "How does Tasketra decide what \"today\" is?", a: "It uses the time zone in your settings. If due dates look a day off, check your time zone in Settings.", topic: "Account and settings", keywords: "timezone date time zone" },
  { id: "paused", q: "What happens when an account is paused?", a: "You can still see and copy everything. Adding and changing things comes back as soon as you subscribe. Your work is safe.", topic: "Account and settings", keywords: "billing read only subscription" },
  { id: "invite", q: "How do I add someone to my team?", a: "Go to People and invite them by email. Owners and admins can invite people and change roles.", topic: "Team and access", keywords: "invite teammate members roles share permissions" },
] as const satisfies readonly HelpQuestion[];

export type HelpQuestionId = typeof HELP_QUESTIONS[number]["id"];
export const helpQuestionHref = (id: string) => `${NEXT_BASE}/help#nx-help-question-${id}`;

type HelpResult = { title: string; detail: string; kind: string; topic: HelpTopic; href: string; terms: string };

function guideTopic(slug: string): HelpTopic {
  if (slug === "stakeholders") return "Team and access";
  if (["risks", "issues", "decisions"].includes(slug)) return "Risks and decisions";
  if (slug === "meetings") return "Communication and reporting";
  return "Projects and setup";
}

const SEARCH_INDEX: HelpResult[] = [
  ...HELP_QUESTIONS.map((question) => ({
    title: question.q, detail: question.a, kind: "Common question", topic: question.topic,
    href: helpQuestionHref(question.id), terms: question.keywords,
  })),
  ...GUIDES.map((guide) => ({
    title: guide.title, detail: guide.blurb, kind: "Guide", topic: guideTopic(guide.slug),
    href: `${NEXT_BASE}/help/guides/${guide.slug}`, terms: `${guide.where} ${guide.body.join(" ")}`,
  })),
  ...HELP_STEPS.map((step) => ({
    title: step.title, detail: step.blurb, kind: "Setup step", topic: step.topic,
    href: `${NEXT_BASE}/help#nx-help-step-${step.id}`, terms: step.action,
  })),
];

const words = (value: string) => value.toLowerCase().replace(/['’]/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];

const COMMON_WORDS = new Set(["a", "an", "the", "how", "do", "does", "i", "can", "to", "my", "is", "why", "what"]);

export function searchHelp(query: string, topic: HelpTopic | ""): HelpResult[] {
  const queryWords = words(query);
  const useful = queryWords.filter((word) => !COMMON_WORDS.has(word));
  const terms = useful.length ? useful : queryWords;
  return SEARCH_INDEX.flatMap((result) => {
    if (topic && result.topic !== topic) return [];
    const title = words(result.title);
    const all = [...title, ...words(`${result.detail} ${result.topic} ${result.terms}`)];
    if (!terms.every((term) => all.some((word) => word.startsWith(term)))) return [];
    const score = terms.reduce((total, term) => total + (title.some((word) => word.startsWith(term)) ? 1 : 0), 0);
    return [{ result, score }];
  }).sort((a, b) => b.score - a.score).map(({ result }) => result);
}

const progressKey = (userId: string) => `tasketra-help-setup:${userId}`;

export function readHelpProgress(userId: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(progressKey(userId)) ?? "[]");
    return Array.isArray(saved) ? HELP_STEPS.filter((step) => saved.includes(step.id)).map((step) => step.id) : [];
  } catch {
    return [];
  }
}

export function saveHelpProgress(userId: string, done: string[]) {
  try { localStorage.setItem(progressKey(userId), JSON.stringify(done)); } catch { /* The checklist still works on the current page. */ }
}
