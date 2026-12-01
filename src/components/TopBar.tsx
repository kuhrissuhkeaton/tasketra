import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth-context";
import { api } from "../lib/api";
import { avatarColor, initials } from "../lib/avatar";
import { sectionLabel } from "../lib/projectNav";
import { GlobalSearch } from "./GlobalSearch";
import { NotificationBell } from "./NotificationBell";
import { FeedbackModal } from "./FeedbackModal";

/**
 * v184 (redesign Phase 1, token sheet §4 layer 1): the top bar. 60px, the
 * --page background, no border. The current place at the left as
 * breadcrumb + page ("Portal · Tasks"); at the right exactly four
 * quiet round controls -- search, help, notifications, and the avatar
 * (36px). Everything account-shaped lives in the avatar menu: Account,
 * Billing, Feedback, Tour, Community, Legal, Sign out (plus Founder hub
 * for founding members and the Admin pages for admins). Nothing else ever
 * goes up here.
 *
 * v184.1: the wordmark no longer sits at this bar's left -- on the light
 * --page ground it disappeared into the background (Kk, at the v184
 * visual gate). It lives at the head of the sidebar now, on the dark
 * bar it was drawn for (see AppSidebar).
 *
 * v184.2: the bar no longer spans the window. The shell grid places it
 * only over the content column, starting at the sidebar's right edge,
 * so the breadcrumb/page label sits over the page it names (Kk, at the
 * v184.1 visual gate); the sidebar runs the full height beside it, its
 * header row sharing this bar's height (--topbar-height).
 */

const PAGE_LABELS: Record<string, string> = {
  "/app": "Today",
  "/app/projects": "Projects",
  "/app/sync": "Weekly Sync",
  "/app/workload": "Workload",
  "/app/decisions": "Decisions",
  "/app/risks": "Risks & Issues",
  "/app/resources": "Learn",
  "/app/whats-new": "What's new",
  "/app/activity": "My activity",
  "/app/account": "Account",
  "/app/people": "People",
  "/app/billing": "Billing",
  "/app/founding": "Founder hub",
};

export function TopBar() {
  const { user, logout } = useAuth();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [tourBusy, setTourBusy] = useState(false);
  const [helpNotice, setHelpNotice] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const projectMatch = pathname.match(/^\/app\/projects\/([^/]+)/);
  const projectId = projectMatch && projectMatch[1] !== undefined ? projectMatch[1] : null;
  const [projectName, setProjectName] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) { setProjectName(null); return; }
    let live = true;
    api
      .getProject(projectId)
      .then(({ project }) => { if (live) setProjectName(project.name); })
      .catch(() => { if (live) setProjectName(null); });
    return () => { live = false; };
  }, [projectId]);

  // Going somewhere closes the menu.
  useEffect(() => { setMenuOpen(false); }, [pathname, search]);

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setMenuOpen(false); }
    function onDown(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [menuOpen]);

  // The Tour entry: the same replay the Resource hub offers -- the tour
  // walks through a real project, so it opens the first one. (Moved here
  // from the sidebar's old Help group with the rest of the account items.)
  async function replayTour() {
    setTourBusy(true);
    setHelpNotice(null);
    try {
      const { projects } = await api.listProjects();
      if (projects.length === 0) {
        setHelpNotice("Create a project first, the tour walks through a real one.");
        return;
      }
      setMenuOpen(false);
      navigate(`/app/projects/${projects[0].id}`, { state: { startTour: true, forceReplay: true } });
    } catch {
      setHelpNotice("Couldn't load your projects. Try again from the Resource hub.");
    } finally {
      setTourBusy(false);
    }
  }

  let crumb: string;
  let crumbTitle: string | undefined;
  if (projectId) {
    const tab = new URLSearchParams(search).get("tab") ?? "home";
    const page = pathname.includes("/print/") ? "Print view" : (sectionLabel(tab) ?? "Overview");
    // The mockup's "Portal · Tasks" is the pattern (place · page); the
    // place is the project's full name -- the crumb ellipsises only if
    // the bar runs out of room, and the full text is in the title.
    const place = projectName ?? "Project";
    crumb = `${place} · ${page}`;
    crumbTitle = projectName ? `${projectName} · ${page}` : undefined;
  } else if (pathname.startsWith("/admin/")) {
    crumb = "Admin";
  } else {
    crumb = PAGE_LABELS[pathname] ?? "Tasketra";
  }

  const itemCls = "topbar-menu-item";

  return (
    <header className="app-topbar">
      <div className="topbar-crumb" title={crumbTitle}>{crumb}</div>
      <div className="topbar-actions">
        <GlobalSearch variant="icon" />
        <Link to="/app/resources" className="topbar-icon-btn" aria-label="Help and guides" title="Help and guides">
          <span aria-hidden="true" className="topbar-help-glyph">?</span>
        </Link>
        <NotificationBell variant="topbar" />
        <div className="topbar-avatar-wrap" ref={menuRef}>
          <button
            type="button"
            className="topbar-avatar-btn"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Account menu"
            onClick={() => setMenuOpen((o) => !o)}
          >
            {user?.has_avatar ? (
              <img src={api.avatarUrl(user.id)} alt="" width={36} height={36} className="topbar-avatar" />
            ) : (
              <span className="topbar-avatar topbar-avatar-initials" style={{ background: avatarColor(user?.email ?? "") }} aria-hidden="true">
                {initials(user?.display_name || user?.email || "")}
              </span>
            )}
          </button>
          <div className="topbar-menu" role="menu" hidden={!menuOpen}>
            <div className="topbar-menu-head">
              <span className="topbar-menu-name">{user?.display_name || user?.email}</span>
              {user?.display_name && user?.email && <span className="topbar-menu-email">{user.email}</span>}
            </div>
            <Link to="/app/account" className={itemCls} role="menuitem">Account</Link>
            {user?.plan === "founding" && (
              <Link to="/app/founding" className={itemCls} role="menuitem">Founder hub</Link>
            )}
            {/* Founding members have Pro for free: nothing to bill, so no Billing entry. */}
            {user?.plan !== "founding" && (
              <Link to="/app/billing" className={itemCls} role="menuitem">Billing</Link>
            )}
            <button type="button" className={itemCls} role="menuitem" onClick={() => { setMenuOpen(false); setFeedbackOpen(true); }}>
              Feedback
            </button>
            <button type="button" className={itemCls} role="menuitem" disabled={tourBusy} onClick={() => void replayTour()}>
              {tourBusy ? "Loading..." : "Tour"}
            </button>
            {helpNotice && <p className="topbar-menu-note">{helpNotice}</p>}
            <a href="https://discord.gg/R66gSFz9d" target="_blank" rel="noopener noreferrer" className={itemCls} role="menuitem">
              Community
            </a>
            <Link to="/legal" className={itemCls} role="menuitem">Legal</Link>
            {user?.isAdmin && (
              <>
                <div className="topbar-menu-label" aria-hidden="true">Admin</div>
                <Link to="/admin/waitlist" className={itemCls} role="menuitem">Waitlist</Link>
                <Link to="/admin/feedback" className={itemCls} role="menuitem">Feedback inbox</Link>
                <Link to="/admin/founding-members" className={itemCls} role="menuitem">Founding members</Link>
                <Link to="/admin/founder-hub" className={itemCls} role="menuitem">Founder console</Link>
                <Link to="/admin/email-founding-members" className={itemCls} role="menuitem">Email members</Link>
              </>
            )}
            <button type="button" className={`${itemCls} topbar-menu-signout`} role="menuitem" onClick={() => logout()}>
              Sign out
            </button>
          </div>
        </div>
      </div>
      {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
    </header>
  );
}
