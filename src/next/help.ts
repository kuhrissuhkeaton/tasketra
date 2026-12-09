// Help (mockups R19, R27): the path to follow and the common questions.
import { NEXT_BASE } from "./nav";

/** The path a project manager follows (mockup R19), each step a real page. */
export const HELP_STEPS: { title: string; blurb: string; to: string; action: string }[] = [
  { title: "Start a project from a template", blurb: "Stages, tasks and risks are ready to edit.", to: `${NEXT_BASE}/projects/new`, action: "Pick a template" },
  { title: "Give each task one owner and one date", blurb: "Open Tasks inside a project and fill in the gaps.", to: `${NEXT_BASE}/projects`, action: "Open your projects" },
  { title: "Check the timeline", blurb: "Dates, gates and what waits on what.", to: `${NEXT_BASE}/timeline`, action: "See the timeline" },
  { title: "Keep risks and decisions moving", blurb: "Each one gets an owner and a next step.", to: `${NEXT_BASE}/risks`, action: "Open risks" },
  { title: "Log your meetings", blurb: "Turn what was agreed into tasks.", to: `${NEXT_BASE}/meetings`, action: "Open meetings" },
  { title: "Send the weekly status", blurb: "Build it for your sponsor, team or client in a minute.", to: `${NEXT_BASE}/reports`, action: "Build a report" },
];

export const HELP_QUESTIONS: { q: string; a: string }[] = [
  { q: "Why isn't a task on My work?", a: "My work shows tasks where you are the owner. Tasks with no owner are counted on the side, so nothing hides. Give the task an owner on the Tasks page." },
  { q: "How does Tasketra decide what \"today\" is?", a: "It uses the time zone in your settings. If due dates look a day off, check your time zone in Settings." },
  { q: "What happens when an account is paused?", a: "You can still see and copy everything. Adding and changing things comes back as soon as you subscribe. Your work is safe." },
  { q: "How do I add someone to my team?", a: "Go to People and invite them by email. Owners and admins can invite people and change roles." },
  { q: "Where did the old pages go?", a: "Tasketra has one design now, and nothing was lost. The list at the top of Help shows where each page lives. A few tools, like exporting a project, still open an older page for now while we finish moving them." },
];

/** Where each page from the older design lives now (Help, and the welcome note's link). */
export const WHERE_MOVED: { was: string; now: string; to: string }[] = [
  { was: "Today", now: "Home", to: "/next" },
  { was: "Projects and Dashboard", now: "Projects", to: "/next/projects" },
  { was: "Risks & Issues and Decisions", now: "Risks and decisions", to: "/next/risks" },
  { was: "Workload", now: "Workload", to: "/next/workload" },
  { was: "People", now: "People", to: "/next/people" },
  { was: "Account", now: "Settings", to: "/next/settings" },
  { was: "Billing", now: "Plan and billing", to: "/next/billing" },
  { was: "Weekly sync", now: "part of Reports", to: "/next/reports?project=all" },
  { was: "My activity", now: "part of Me", to: "/next/me" },
  { was: "What's new", now: "part of Help", to: "/next/help#nx-help-new" },
  { was: "Resources", now: "Guides in Help", to: "/next/help#nx-help-guides" },
  { was: "Founder hub", now: "part of Settings", to: "/next/settings#nx-set-founding" },
];
