import type { IconName } from "./icons";

// The navigation from the mockups: six main places, then "More".
// `ready` marks screens already built in the new app; the rest show a
// short "being built" page so every link goes somewhere honest.

// v260: the app lives at the plain address (app.tasketra.com/projects).
// It used to sit under /next while the redesign ran beside the old look;
// old /next links forward (netlify.toml and LegacyNext in App.tsx).
export const NEXT_BASE = "";
/** The Home page's address. Use this, not NEXT_BASE, for a link to Home. */
export const HOME_PATH = "/";

export type NavItem = { label: string; path: string; icon: IconName; ready: boolean };

export const MAIN_NAV: NavItem[] = [
  { label: "Home", path: "", icon: "home", ready: true },
  { label: "My work", path: "my-work", icon: "mywork", ready: true },
  { label: "Projects", path: "projects", icon: "projects", ready: true },
  { label: "Timeline", path: "timeline", icon: "timeline", ready: true },
  { label: "Reports", path: "reports", icon: "reports", ready: true },
  { label: "People", path: "people", icon: "people", ready: true },
];

export const MORE_NAV: NavItem[] = [
  { label: "Programs", path: "programs", icon: "programs", ready: true },
  { label: "Meetings", path: "meetings", icon: "meetings", ready: true },
  { label: "Workload", path: "workload", icon: "workload", ready: true },
  { label: "Budget", path: "budget", icon: "budget", ready: true },
  { label: "Risks and decisions", path: "risks", icon: "risks", ready: true },
  { label: "Inbox", path: "inbox", icon: "inbox", ready: true },
  { label: "Help", path: "help", icon: "help", ready: true },
  { label: "Settings", path: "settings", icon: "settings", ready: true },
];

export const ALL_NAV = [...MAIN_NAV, ...MORE_NAV];

/**
 * The phone tab bar (mockups U7, R9, R10): the three places people go most,
 * by thumb, then Me, which also lists every other place.
 */
export const PHONE_TABS: { label: string; path: string; icon: IconName }[] = [
  { label: "Today", path: "my-work", icon: "mywork" },
  { label: "Projects", path: "projects", icon: "projects" },
  { label: "Inbox", path: "inbox", icon: "inbox" },
  { label: "Me", path: "me", icon: "me" },
];

export function navHref(item: NavItem): string {
  return item.path ? `${NEXT_BASE}/${item.path}` : HOME_PATH;
}

/** The nav item a pathname belongs to (deeper pages light up their section). */
export function activeNav(pathname: string): NavItem | undefined {
  const rest = pathname.replace(/\/+$/, "").slice(NEXT_BASE.length).replace(/^\//, "");
  if (rest === "") return MAIN_NAV[0];
  const first = rest.split("/")[0];
  return ALL_NAV.find((n) => n.path === first);
}

/** The Me page itself (not Meetings, which also starts with "me"). */
export function isMePath(pathname: string): boolean {
  return pathname.replace(/\/+$/, "") === `${NEXT_BASE}/me`;
}

/**
 * Which phone tab a page belongs to. Pages that are only in the menu belong
 * to Me, because Me lists them.
 */
export function tabFor(pathname: string, current: NavItem | undefined): string {
  if (isMePath(pathname)) return "me";
  if (!current) return "";
  if (PHONE_TABS.some((t) => t.path === current.path)) return current.path;
  return current.path === "" ? "" : "me";
}
