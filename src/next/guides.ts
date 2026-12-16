// Guides in Help: short, plain reading for the parts of a project the new
// design has. They grow out of the classic Learn articles, reworded to match
// the screens people see now (Low, Medium and High in place of 1 to 5 scores,
// the Team tab in place of the stakeholder register, and so on). Guides for
// classic-only tabs were left out.
import { NEXT_BASE } from "./nav";

export type Guide = {
  slug: string;
  title: string;
  blurb: string;
  body: string[];
  /** Where the subject lives, in words, and a page that leads there. */
  where: string;
  to: string;
  action: string;
};

export const GUIDES: Guide[] = [
  {
    slug: "stakeholders",
    title: "How stakeholders work",
    blurb: "Who has a stake in the project, and how closely to keep each person.",
    body: [
      "A stakeholder is anyone with a stake in the project: sponsors, customers, the teams doing the work, and anyone who can help it or block it. Writing them down is how the project remembers who they are and what they need.",
      "Rate each person on influence, how much they can affect the project, and interest, how much they care. Tasketra turns the two into a plain suggestion. High influence and high interest means work closely with them, with real detail and early sight of problems. High influence and low interest means keep them satisfied with short, high-level updates and no surprises.",
      "The ratings are a working tool, not a judgment of the person. They change as the project moves, so look at them again when the stage changes, and keep contact details current.",
    ],
    where: "On each project's Team tab, under Outside the team.",
    to: `${NEXT_BASE}/projects`,
    action: "Open your projects",
  },
  {
    slug: "risks",
    title: "How risks work",
    blurb: "Anything that might go wrong, written down before it does.",
    body: [
      "A risk is anything that might go wrong, written down before it does. The point is not the list itself. It is that each risk gets thought about while there is still time to do something cheap about it.",
      "Rate each risk Low, Medium or High for how likely it is and how much it would hurt. The worst sit on top, so the dangerous ones are the first thing you see. A risk with no owner is not being managed yet, so give each one a name.",
      "Write the plan while the risk is still only a possibility: what you will do now to make it less likely, or less painful if it lands. When a risk actually happens, log it as an issue so it gets fixed, not just watched.",
    ],
    where: "On each project's Risks tab, and across projects in Risks and decisions.",
    to: `${NEXT_BASE}/risks`,
    action: "Open risks and decisions",
  },
  {
    slug: "issues",
    title: "How issues work",
    blurb: "Problems that are already here, with an owner and a status.",
    body: [
      "An issue is a problem that is already here: a blocker, a failure, a disagreement that is stopping work now. It gets logged so it has an owner and a status, instead of living as a mention in a meeting that everyone forgets by Friday.",
      "The difference from a risk is timing. A risk might happen. An issue has happened.",
      "Rate severity honestly. High and Critical issues are the ones the project's health pays attention to, so a list where everything is critical teaches people to ignore all of it. Move each one from Open to Being fixed to Fixed where the team can see the count coming down.",
    ],
    where: "On each project's Risks tab, under issues.",
    to: `${NEXT_BASE}/risks`,
    action: "Open risks and decisions",
  },
  {
    slug: "decisions",
    title: "How decisions work",
    blurb: "Ask for a decision like you mean it: who, what, by when.",
    body: [
      "Projects stall on unmade decisions more than on any other single thing. A decision request makes the ask concrete: who decides, what the options are, and the date the answer is needed by. The person deciding gets a link, answers from it, and the answer comes back to the project.",
      "How long a decision has been waiting is the number to watch. A decision that has waited a week is usually not being considered, it is being avoided. That is the moment for a friendly nudge.",
      "Decided is not the end of the record. Months later, when someone asks why the project went the way it did, the decided list is the answer, with the date and the person who decided.",
    ],
    where: "On each project's Risks tab, and across projects in Risks and decisions.",
    to: `${NEXT_BASE}/risks`,
    action: "Open risks and decisions",
  },
  {
    slug: "meetings",
    title: "How meetings work",
    blurb: "Who was there, what was decided, and what is owed.",
    body: [
      "Log the meetings that actually drive the project: who was there, what was decided, and the action items that came out of it. Meetings that produce none of those three rarely needed to happen.",
      "Action items are the point. Turn them into tasks from the meeting, so they carry into the project's work instead of disappearing when the call ends.",
      "Give recurring meetings the same shape each time: the kickoff, the weekly status, the steering session and the retrospective. A consistent record is much easier to look back on.",
    ],
    where: "On each project's Meetings tab, and in Meetings across projects.",
    to: `${NEXT_BASE}/meetings`,
    action: "Open meetings",
  },
  {
    slug: "budget",
    title: "How the budget works",
    blurb: "What the project may spend, what is promised, and what is gone.",
    body: [
      "The budget is what the project itself may spend. A contingency reserve, if you set one, sits beside it for known risks. The reserve is real money, but spending it is a decision, not a drift, so it is kept apart.",
      "Every cost you log adds to what has been spent. Money that is promised but not yet paid, like a signed order, counts as committed, so you see what is really left before the bills arrive.",
      "Early in a project, any forecast of the final cost swings a lot, because a handful of tasks is not a pattern. Treat it as a rough guide until about a third of the work is done, then treat it as a promise you need to manage.",
    ],
    where: "On each project's Budget tab, and across projects in Budget.",
    to: `${NEXT_BASE}/budget`,
    action: "Open budget",
  },
  {
    slug: "files",
    title: "How project files work",
    blurb: "The project's reference shelf, close at hand.",
    body: [
      "Files are the project's reference shelf: specs, contracts, and other material the team needs close at hand while the work runs. If people keep asking where something lives, it belongs here.",
      "PDF, Word, Excel and image files up to 5 MB each can be added. To update a file, remove the old copy and add the new one, so nobody works from a stale version by accident.",
      "Files are for reference, not for the work itself. Choices about a file still belong in decisions, and work on it belongs in tasks. The shelf just makes sure the current version is one click away.",
    ],
    where: "On each project's Overview, in the Files card.",
    to: `${NEXT_BASE}/projects`,
    action: "Open your projects",
  },
  {
    slug: "lessons",
    title: "How lessons work",
    blurb: "What went well, what did not, written while it is still fresh.",
    body: [
      "Lessons are the project's memory of itself: what went well, what did not, and what to change next time. They are not only for the end. Add one whenever something teaches you something, while the details are still fresh.",
      "A useful lesson names the situation and the change, not just the feeling. \"Vendor reviews need two weeks, not two days\" is a lesson a future project can act on. \"Communication could be better\" is not.",
      "When the project closes, its lessons stay with it, so the next project can start from what this one learned.",
    ],
    where: "On each project's Close tab.",
    to: `${NEXT_BASE}/projects`,
    action: "Open your projects",
  },
];

export function guideBySlug(slug: string | null | undefined): Guide | null {
  if (!slug) return null;
  return GUIDES.find((g) => g.slug === slug) ?? null;
}

/** The classic Learn link (?article=<slug>) mapped to its new guide, where there is one. */
export function guideForClassicArticle(slug: string | null): string | null {
  if (!slug) return null;
  if (slug === "documents") return "files";
  return guideBySlug(slug) ? slug : null;
}

/**
 * Recently added, newest first, in plain words. Keep it short: five or six
 * entries, each something a person can go and use. Replaces the classic
 * What's new page.
 */
export const RECENTLY_ADDED: { when: string; title: string; text: string }[] = [
  { when: "December 2026", title: "Collapse the desktop sidebar", text: "Use the button beside the Tasketra logo to make more room for your work. Tasketra remembers your choice on this browser." },
  { when: "December 2026", title: "Settings for each project", text: "Rename a project, remove the example data, or delete it, from Project settings on its Overview." },
  { when: "December 2026", title: "Guides in Help", text: "Short reading on risks, decisions, meetings, budgets and more, right here in Help." },
  { when: "December 2026", title: "Close a project properly", text: "A wrap-up checklist, notes and lessons on each project's Close tab." },
  { when: "December 2026", title: "Bring back deleted things", text: "Deleted items on each project, and Recently deleted on Projects." },
  { when: "December 2026", title: "A simpler sign-in", text: "New pages to sign in, reset a password and accept an invitation." },
];
