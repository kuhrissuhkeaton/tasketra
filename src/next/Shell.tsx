import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth-context";
import { readSidebarCollapsed, writeSidebarCollapsed } from "../lib/sidebarState";
import { Icon } from "./icons";
import { Logo } from "./Logo";
import { MAIN_NAV, MORE_NAV, HOME_PATH, NEXT_BASE, PHONE_TABS, activeNav, isMePath, navHref, tabFor, type NavItem } from "./nav";
import { clearBillingCache } from "./useBilling";
import { useRootAttrs } from "./appearance";
import { readShortcut } from "./shortcuts";
import { ShortcutsDialog } from "./ShortcutsDialog";

/**
 * The new app's frame: the sidebar from the mockups on the left, the page
 * on the right. On tablets the sidebar opens from a Menu button instead; on
 * phones a tab bar at the bottom holds Today, Projects, Inbox and More.
 * The paused notice rides at the top of every page while the account is
 * read-only (R11).
 */
export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const moved = useMovedNotice((state as { nxMoved?: boolean } | null)?.nxMoved === true);
  const rootAttrs = useRootAttrs();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const sidebarAction = sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar";
  const menuBtn = useRef<HTMLButtonElement>(null);
  // Whichever button opened the menu (top bar or tab bar) gets focus back.
  const opener = useRef<HTMLButtonElement | null>(null);
  const openMenu = (btn: HTMLButtonElement) => { opener.current = btn; setMenuOpen(true); };
  const closeMenu = () => { setMenuOpen(false); (opener.current ?? menuBtn.current)?.focus(); };
  const current = activeNav(pathname);

  // Going somewhere closes the phone menu.
  useEffect(() => { setMenuOpen(false); }, [pathname]);

  // Escape closes the phone menu and returns focus to the Menu button.
  useEffect(() => {
    if (!menuOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeMenu();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  // Keyboard shortcuts (mockup R27): ? shows them, G then a letter goes to a page.
  const [keysOpen, setKeysOpen] = useState(false);
  const closeKeys = useCallback(() => setKeysOpen(false), []);
  const armedAt = useRef<number | null>(null);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || keysOpen) return;
      const hit = readShortcut(e, armedAt.current, Date.now());
      if (!hit) { armedAt.current = null; return; }
      if (hit.kind === "arm") { armedAt.current = Date.now(); return; }
      armedAt.current = null;
      e.preventDefault();
      if (hit.kind === "help") setKeysOpen(true);
      else navigate(hit.path);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [keysOpen, navigate]);

  async function signOut() {
    clearBillingCache();
    await logout();
    navigate(`${NEXT_BASE}/login`, { replace: true });
  }

  function toggleSidebar() {
    const collapsed = !sidebarCollapsed;
    setSidebarCollapsed(collapsed);
    writeSidebarCollapsed(collapsed);
  }

  const link = (item: NavItem) => (
    <Link
      key={item.label}
      to={navHref(item)}
      className="nx-nav-link"
      aria-current={current === item ? "page" : undefined}
      aria-label={item.label}
      title={sidebarCollapsed ? item.label : undefined}
    >
      <Icon name={item.icon} />
      <span className="nx-side-text">{item.label}</span>
    </Link>
  );

  return (
    <div className="nx" {...rootAttrs}>
      <a className="nx-skip" href="#nx-main">Skip to content</a>
      <div className="nx-layout">
        <header className="nx-topbar">
          <Logo to={HOME_PATH} />
          <button
            ref={menuBtn}
            type="button"
            className="nx-menu-btn"
            aria-expanded={menuOpen}
            aria-controls="nx-side"
            onClick={(e) => openMenu(e.currentTarget)}
          >
            <Icon name="menu" /> Menu
          </button>
        </header>

        <nav
          id="nx-side"
          aria-label="Main"
          className={`nx-side${menuOpen ? " nx-side-open" : ""}`}
          data-collapsed={sidebarCollapsed ? "true" : undefined}
        >
          <div className="nx-side-head">
            <Logo to={HOME_PATH} />
            <button
              type="button"
              className="nx-side-toggle"
              aria-label={sidebarAction}
              aria-expanded={!sidebarCollapsed}
              aria-controls="nx-side"
              title={sidebarAction}
              onClick={toggleSidebar}
            >
              <Icon name={sidebarCollapsed ? "sidebarExpand" : "sidebarCollapse"} size={16} />
            </button>
            <button
              type="button"
              className="nx-menu-btn nx-side-close"
              aria-label="Close menu"
              onClick={closeMenu}
            >
              <Icon name="close" />
            </button>
          </div>
          {MAIN_NAV.map(link)}
          <div className="nx-side-group" id="nx-more-label">More</div>
          <div role="group" aria-labelledby="nx-more-label">{MORE_NAV.map(link)}</div>
          <div className="nx-side-foot">
            {user && (
              <Link
                to={`${NEXT_BASE}/me`}
                className="nx-side-user"
                aria-label={user.display_name || user.email}
                title={sidebarCollapsed ? user.display_name || user.email : user.email}
                aria-current={isMePath(pathname) ? "page" : undefined}
              >
                <span className="nx-side-foot-icon"><Icon name="me" /></span>
                <span className="nx-side-text">{user.display_name || user.email}</span>
              </Link>
            )}
            <button
              type="button"
              className="nx-side-signout"
              aria-label="Sign out"
              title={sidebarCollapsed ? "Sign out" : undefined}
              onClick={signOut}
            >
              <span className="nx-side-foot-icon"><Icon name="signout" /></span>
              <span className="nx-side-text">Sign out</span>
            </button>
          </div>
        </nav>

        <main id="nx-main" className="nx-main" tabIndex={-1}>
          {moved.show && <MovedNotice onDone={moved.dismiss} />}
          {user?.plan === "paused" && pathname !== `${NEXT_BASE}/billing` && <PausedNotice />}
          {children}
        </main>

        <nav aria-label="Tabs" className="nx-phonebar">
          {PHONE_TABS.map((t) => (
            <Link key={t.path} to={`${NEXT_BASE}/${t.path}`} className="nx-phonebar-tab" aria-current={tabFor(pathname, current) === t.path ? "page" : undefined}>
              <Icon name={t.icon} size={22} />
              <span>{t.label}</span>
            </Link>
          ))}
        </nav>
      </div>
      {keysOpen && <ShortcutsDialog onClose={closeKeys} />}
    </div>
  );
}

const MOVED_SEEN = "nx-moved-seen";
const MOVED_PENDING = "nx-moved-pending";

function store(kind: "local" | "session"): Storage | null {
  try { return kind === "local" ? window.localStorage : window.sessionStorage; } catch { return null; }
}

/** The welcome note shows once per device, the first time someone arrives
 *  from a classic address. It stays across pages until they close it. */
export function useMovedNotice(arrivedFromClassic: boolean) {
  const seen = () => store("local")?.getItem(MOVED_SEEN) === "1";
  const [show, setShow] = useState(() => !seen() && (arrivedFromClassic || store("session")?.getItem(MOVED_PENDING) === "1"));
  useEffect(() => {
    if (arrivedFromClassic && !seen()) {
      store("session")?.setItem(MOVED_PENDING, "1");
      setShow(true);
    }
  }, [arrivedFromClassic]);
  const dismiss = useCallback(() => {
    store("local")?.setItem(MOVED_SEEN, "1");
    store("session")?.removeItem(MOVED_PENDING);
    setShow(false);
  }, []);
  return { show, dismiss };
}

/** Says why the page looks different, that nothing was lost, and where to look. */
export function MovedNotice({ onDone }: { onDone: () => void }) {
  return (
    <section className="nx-moved" role="status" aria-labelledby="nx-moved-title">
      <div className="nx-paused-text">
        <p className="nx-paused-title" id="nx-moved-title">Tasketra has a new look</p>
        <p>Your projects and work are all here, just easier to find.</p>
      </div>
      <div className="nx-moved-actions">
        <Link to={`${NEXT_BASE}/help#nx-help-path`} className="nx-btn nx-btn-outline" onClick={onDone}>Find your way around</Link>
        <button type="button" className="nx-btn nx-btn-primary" onClick={onDone}>Got it</button>
      </div>
    </section>
  );
}

/** R11: view-only until they subscribe. Says what happened, that work is safe, and the one way back. */
export function PausedNotice() {
  return (
    <section className="nx-paused" role="status" aria-labelledby="nx-paused-title">
      <div className="nx-paused-text">
        <p className="nx-paused-title" id="nx-paused-title">Your account is paused</p>
        <p>You can still view everything. To add or change things, subscribe. Your work is safe.</p>
      </div>
      <Link to={`${NEXT_BASE}/billing`} className="nx-btn nx-btn-primary">Subscribe now</Link>
    </section>
  );
}
