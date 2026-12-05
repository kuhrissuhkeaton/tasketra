import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth-context";
import { api } from "../lib/api";
import { avatarColor, initials } from "../lib/avatar";
import { GlobalSearch } from "./GlobalSearch";
import { NotificationBell } from "./NotificationBell";
import { FeedbackModal } from "./FeedbackModal";

/**
 * v184 (redesign Phase 1, token sheet §4 layer 1): the top bar. 60px, the
 * --page background, no border. As built it carried the current place
 * at the left as breadcrumb + page ("Portal · Tasks"); at the right
 * exactly four quiet round controls -- search, help, notifications,
 * and the avatar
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
 *
 * v185.1: the page label is GONE from this bar (Kk, at the Phase 2
 * gate: a lone word floating at the left of an otherwise empty bar
 * "looks out of place and not intentional"). The bar is a quiet
 * utility bar now -- the four controls, right-aligned, nothing else.
 * Every page names itself in its sheet: project pages carry their own
 * breadcrumb (v174), Today its headline, the rest their headings. The
 * bar also slimmed: --topbar-height 60px -> 52px, so the page sits a
 * little higher.
 *
 * v207: the sidebar's collapse control lives here now, at the bar's
 * left -- the standard panel glyph (a framed panel with a chevron:
 * pointing left to close, right to open) instead of the « / » text
 * marks the sidebar's own header row used to carry. The bar has no
 * page title to sit beside (v185.1 removed it), so the control takes
 * the left end on its own. AppSidebar owns the collapsed state and
 * passes it down; mounts without the props (tests, sheets) simply
 * render no control. The bar is display:none at phone widths, so the
 * control is desktop-only for free, like the rail itself.
 */

export function TopBar({ collapsed, onToggleCollapsed }: { collapsed?: boolean; onToggleCollapsed?: () => void } = {}) {
  const { user, logout } = useAuth();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [tourBusy, setTourBusy] = useState(false);
  const [helpNotice, setHelpNotice] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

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

  const itemCls = "topbar-menu-item";

  return (
    <header className="app-topbar">
      {onToggleCollapsed && (
        <button
          type="button"
          className="topbar-icon-btn topbar-collapse-btn"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          aria-controls="sidebar-nav"
          title={collapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
          onClick={onToggleCollapsed}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="9" y1="3" x2="9" y2="21" />
            {collapsed ? <path d="m14 9 3 3-3 3" /> : <path d="m16 9-3 3 3 3" />}
          </svg>
        </button>
      )}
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
