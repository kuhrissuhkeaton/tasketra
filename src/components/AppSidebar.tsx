import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth-context";
import { api } from "../lib/api";
import { isHighExposureRisk } from "../lib/riskExposure";
import { NavIcon } from "./NavIcon";
import { Wordmark } from "./Wordmark";
import { TopBar } from "./TopBar";
import { CountBadge } from "./CountBadge";
import { PhoneBottomBar } from "./PhoneBottomBar";
import { readSidebarCollapsed, writeSidebarCollapsed, readNavGroupCollapsed, writeNavGroupCollapsed } from "../lib/sidebarState";

/** Phone-width media query, the QuickAddJump useMatch pattern: the Menu
 * sheet's modal behaviour (R3-pre) attaches only while the sheet is the
 * phone sheet, never to the desktop rail. */
const PHONE_QUERY = "(max-width: 860px)";
function usePhoneWidth(): boolean {
  const [matches, setMatches] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(PHONE_QUERY).matches : false));
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(PHONE_QUERY);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return matches;
}

/** Collapsible nav section used by both the sidebar's own groups and
 * ProjectHome's project groups -- clicking the label toggles a chevron
 * and shows/hides the items below it. On phones the items always render
 * regardless of collapsed state (see the CSS media query in v174: nav
 * groups never sit collapsed in the phone Menu sheet). */
export function NavGroup({
  label,
  children,
  defaultCollapsed = false,
  forceExpanded = false,
}: {
  label: string;
  children: ReactNode;
  defaultCollapsed?: boolean;
  /** Overrides the collapsed state open, e.g. so the product tour can reveal
   * a sidebar group whose contents it's about to spotlight. Doesn't fight
   * the user's own toggle -- it only ever forces open, never closed. */
  forceExpanded?: boolean;
}) {
  // v151 (Part E1): the stored choice for this group wins over the default;
  // toggling stores the new one. Groups the user never touched start from
  // defaultCollapsed, exactly as before.
  const [collapsed, setCollapsed] = useState<boolean>(() => readNavGroupCollapsed(label) ?? defaultCollapsed);

  useEffect(() => {
    if (forceExpanded) setCollapsed(false);
  }, [forceExpanded]);

  function toggle() {
    setCollapsed((c) => {
      writeNavGroupCollapsed(label, !c);
      return !c;
    });
  }

  return (
    <div className={collapsed ? "side-nav-group collapsed" : "side-nav-group"}>
      <div
        className="side-nav-label collapsible"
        onClick={toggle}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } }}
      >
        {label}
        <span className="side-nav-chevron" aria-hidden="true">▾</span>
      </div>
      <div className="side-nav-items">{children}</div>
    </div>
  );
}

/**
 * The single persistent navigation system (v174, navigation consolidation).
 * One left rail carries everything: the primary destinations, the Portfolio
 * group (the cross-project Decisions and Risks & Issues views that used to
 * live only in the retired AppTabs top bar), the project block ProjectHome
 * passes as children, Help, and the footer. On phones the rail's body
 * becomes the Menu sheet behind the bottom bar's Menu button, with groups
 * always expanded and the account items listed flat.
 */
export function AppSidebar({ children }: { children?: ReactNode }) {
  const { user, logout } = useAuth();
  const { pathname, search } = useLocation();
  // Phone-width menu sheet. On desktop the sidebar is always open and this
  // does nothing; below 860px the navigation sits in a sheet the bottom
  // bar's Menu button opens (PhoneBottomBar).
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  // R3-pre: the sheet is a modal dialog only while it is open at phone
  // width. On desktop the same .sidebar-body element is the rail
  // (display:contents) and none of this attaches.
  const phoneWidth = usePhoneWidth();
  const sheetActive = menuOpen && phoneWidth;
  // Desktop only: tuck the sidebar down to a strip of icons. Remembered per browser.
  const [collapsed, setCollapsed] = useState<boolean>(() => readSidebarCollapsed());
  const asideRef = useRef<HTMLElement>(null);
  // The needs-a-look counts (v184, token sheet §5: the red badge's one
  // meaning): open decision requests waiting, and high-exposure risks,
  // both across the member's projects from the same portfolio rollup the
  // Dashboard uses and the shared high-exposure definition (lib/
  // riskExposure -- the count the Risks register header itself uses).
  const [decisionsWaiting, setDecisionsWaiting] = useState(0);
  const [risksHigh, setRisksHigh] = useState(0);
  // The switcher's team name (R6 workspace): the workspace's own name
  // when it has one, else its display name ("Karissa Keaton's team").
  const [teamName, setTeamName] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .getPortfolio()
      .then((d) => {
        if (!live) return;
        setDecisionsWaiting(d.openDecisions?.length ?? 0);
        setRisksHigh((d.openRisks ?? []).filter((r) => isHighExposureRisk(r)).length);
      })
      .catch(() => { /* badges just stay as they were */ });
    return () => { live = false; };
  }, [pathname]);

  useEffect(() => {
    let live = true;
    api
      .getWorkspaceSummary()
      .then((s) => {
        if (!live) return;
        setTeamName(s.ownWorkspace?.name ?? s.ownWorkspace?.displayName ?? null);
      })
      .catch(() => { /* the switcher falls back to the member's own name */ });
    return () => { live = false; };
  }, []);

  // Going somewhere closes the menu sheet.
  useEffect(() => { setMenuOpen(false); }, [pathname, search]);

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { setMenuOpen(false); menuButtonRef.current?.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  // R3-pre: while the Menu sheet is open at phone width it behaves as the
  // modal dialog it now declares itself to be -- the union of the Create
  // sheet's pattern (PhoneBottomBar) and Modal.tsx's: the page behind is
  // scroll-locked (with Modal's scrollbar compensation), focus moves into
  // the sheet on open, Tab cycles inside it, and focus returns to the
  // Menu button on close when it was inside the sheet. Escape stays with
  // the effect above, exactly as it already behaved.
  useEffect(() => {
    if (!sheetActive) return;
    const sheet = sheetRef.current;
    const body = document.body;
    const prevOverflow = body.style.overflow;
    const prevPadding = body.style.paddingRight;
    const barWidth = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = "hidden";
    if (barWidth > 0) body.style.paddingRight = `${barWidth}px`;

    const focusables = () =>
      sheet
        ? Array.from(
            sheet.querySelectorAll<HTMLElement>(
              'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => !el.closest("[hidden]"))
        : [];
    focusables()[0]?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === firstEl || !sheet?.contains(active))) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && (active === lastEl || !sheet?.contains(active))) {
        e.preventDefault();
        firstEl.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      body.style.overflow = prevOverflow;
      body.style.paddingRight = prevPadding;
      if (sheet?.contains(document.activeElement)) menuButtonRef.current?.focus();
    };
  }, [sheetActive]);

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      writeSidebarCollapsed(next);
      return next;
    });
  }

  // v207: Ctrl/Cmd+B toggles the rail, the way other apps with a
  // sidebar do it. Not while typing -- in a text field the shortcut
  // belongs to the field.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "b") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      toggleCollapsed();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // In the icon rail the text is hidden, so give each item a tooltip from its own
  // label. Only titles added here are removed again on expand.
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    const apply = () => {
      el.querySelectorAll<HTMLElement>(".side-nav .side-tab").forEach((tab) => {
        if (collapsed) {
          const label = (tab.textContent || "").trim();
          if (label && !tab.hasAttribute("title")) {
            tab.setAttribute("title", label);
            tab.setAttribute("data-rail-title", "1");
          }
        } else if (tab.hasAttribute("data-rail-title")) {
          tab.removeAttribute("title");
          tab.removeAttribute("data-rail-title");
        }
      });
    };
    apply();
    if (!collapsed) return;
    const observer = new MutationObserver(apply);
    observer.observe(el, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [collapsed, pathname]);

  const sidebarClass = ["sidebar", menuOpen && "sidebar-open", collapsed && "sidebar-collapsed"]
    .filter(Boolean)
    .join(" ");

  const tabCls = (active: boolean) => (active ? "side-tab active" : "side-tab");

  return (
    <>
    {/* v184: the frame's top bar (breadcrumb, search / help / bell /
        avatar); the sidebar is the dark work bar. v184.1: the wordmark
        moved into this bar -- it disappeared into the top bar's light
        background, and the dark bar is the surface it was drawn for.
        v184.2: the shell is a grid (index.css) -- this bar runs the
        full height of the screen beside the top bar, which now lives
        only over the content column; the wordmark sits in the bar's
        header row at the very top (below). */}
    <TopBar collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
    <aside ref={asideRef} className={sidebarClass}>
      {/* Keyboard shortcut past the navigation: visible only when focused. */}
      <a
        href="#main-content"
        className="skip-link"
        onClick={(e) => {
          const main = document.querySelector("main");
          if (!main) return;
          e.preventDefault();
          main.setAttribute("tabindex", "-1");
          main.focus();
          main.scrollIntoView?.({ block: "start" });
        }}
      >
        Skip to main content
      </a>
      {/* v184.2: this row is the sidebar's header row -- the same
          height as the top bar (--topbar-height), so the corner reads
          as one row, the wordmark at the left. It sits at the very top
          of the full-height bar; in v184.1 the wordmark lived below
          this row (at the top of the body), which left an empty dark
          band above it -- Kk's catch at the v184.1 visual gate. On
          phones this row is hidden (CSS) -- the top bar carries the
          chrome there, and the wordmark copy inside the body below
          heads the Menu sheet itself. v207: the collapse control that
          used to sit at this row's right moved to the top bar (the
          standard panel glyph; see TopBar). */}
      <div className="sidebar-bar">
        {/* v185.1: the lockup sits in a brand card -- a soft panel in
            the sidebar's own raised tone with a hairline border, the
            same shape as the team switcher card below it (Kk, at the
            Phase 2 gate: the bare lockup "still looks just thrown
            together"). The lockup itself is unchanged -- glyph, name,
            Beta tag on one line; the card wraps it so it reads as one
            designed unit. */}
        <div className="sidebar-brand-card">
        <Link to="/app" className="sidebar-wordmark" aria-label="Tasketra home">
          <Wordmark size="sm" beta mark />
        </Link>
        </div>
      </div>

      {/* R3-pre: while the sheet is open at phone width, a backdrop sits
          behind it (above the page, below the sheet) and a tap on it
          closes the sheet. It never renders on desktop. */}
      {sheetActive && (
        <div
          className="menu-sheet-backdrop"
          aria-hidden="true"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setMenuOpen(false); }}
        />
      )}

      {/* On phones this wrapper is the Menu sheet (fixed, above the bottom
          bar); on desktop it is display:contents and the rail lays out as
          before. While open at phone width it is presented as a modal
          dialog (R3-pre); the dialog attributes attach only in that
          state, so the desktop rail keeps its plain landmark structure. */}
      <div
        className="sidebar-body"
        ref={sheetRef}
        role={sheetActive ? "dialog" : undefined}
        aria-modal={sheetActive ? true : undefined}
        aria-label={sheetActive ? "Menu" : undefined}
      >
      {/* v184.1: the wordmark heads the bar, on the dark surface where
          it reads (it sat in the top bar in v184 and disappeared into
          that light background -- Kk's call at the visual gate).
          v184.2: THIS copy is the phone Menu sheet's brand -- the sheet
          is this body, so it opens with the logo at its top. On desktop
          it is hidden (CSS): the header row above carries the wordmark
          there, at the very top of the full-height bar. Same lockup
          throughout: the Level glyph, the name, the Beta tag; the
          .sidebar rules give it the ivory styling. */}
      <Link to="/app" className="sidebar-wordmark sidebar-wordmark-sheet" aria-label="Tasketra home">
        <Wordmark size="sm" beta mark />
      </Link>

      {/* v184 (token sheet §4 layer 2): the switcher at the top of the
          bar, styled like a card. One workspace per account in the R6
          model, so this names the team and links to its home (People);
          inside a project the project block below carries its own
          switcher. */}
      <Link to="/app/people" className="side-switcher" title="Your team">
        <span className="side-switcher-name">{teamName ?? (user?.display_name ? `${user.display_name}'s team` : "Your team")}</span>
        <span className="side-switcher-sub">Team <span aria-hidden="true">▾</span></span>
      </Link>

      <nav className="side-nav" id="sidebar-nav" aria-label="Main">
        {/* v184: the in-sidebar New Project button is gone -- Projects
            keeps the create path (the Projects page's own New project,
            /app/projects?new=1), and the phone bottom bar's + sheet
            keeps New project too. The bar now holds only the work. */}

        {/* The work: exactly six items, ungrouped (token sheet §4). The
            two cross-project views carry the red needs-a-look badge. */}
        <div className="side-nav-group">
          <div className="side-nav-items">
            <Link to="/app" className={tabCls(pathname === "/app")}>
              <NavIcon name="today" active={pathname === "/app"} />
              Today
            </Link>
            <Link to="/app/projects" className={tabCls(pathname === "/app/projects")}>
              <NavIcon name="dashboard" active={pathname === "/app/projects"} />
              Projects
            </Link>
            <Link to="/app/sync" className={tabCls(pathname === "/app/sync")}>
              <NavIcon name="decisions" active={pathname === "/app/sync"} />
              Weekly Sync
            </Link>
            <Link to="/app/workload" className={tabCls(pathname === "/app/workload")}>
              <NavIcon name="team" active={pathname === "/app/workload"} />
              Workload
            </Link>
            <Link to="/app/decisions" className={tabCls(pathname === "/app/decisions")}>
              <NavIcon name="decisions" active={pathname === "/app/decisions"} />
              Decisions
              <CountBadge count={decisionsWaiting} label={`${decisionsWaiting} waiting`} />
            </Link>
            <Link to="/app/risks" className={tabCls(pathname === "/app/risks")}>
              <NavIcon name="risks" active={pathname === "/app/risks"} />
              Risks &amp; Issues
              <CountBadge count={risksHigh} label={`${risksHigh} high risks`} />
            </Link>
          </div>
        </div>

        {children}

        {/* The quiet zone (token sheet §4): below a hairline, the three
            quiet destinations. Tour, Feedback, Community and Legal moved
            to the top bar's avatar menu; the Admin pages live there too
            (and in the Admin group below, admin-gated as before). */}
        <div className="side-nav-group side-quiet-zone">
          <div className="side-nav-items">
            <Link to="/app/resources" className={tabCls(pathname === "/app/resources")}>
              <NavIcon name="resources" active={pathname === "/app/resources"} />
              Learn
            </Link>
            <Link to="/app/whats-new" className={tabCls(pathname === "/app/whats-new")}>
              <NavIcon name="whatsnew" active={pathname === "/app/whats-new"} />
              What&apos;s new
            </Link>
            <Link to="/app/activity" className={tabCls(pathname === "/app/activity")}>
              <NavIcon name="report" active={pathname === "/app/activity"} />
              My activity
            </Link>
          </div>
        </div>

        {user?.isAdmin && (
          <NavGroup label="Admin" defaultCollapsed={!!children}>
            <Link
              to="/admin/waitlist"
              className={tabCls(pathname === "/admin/waitlist")}
            >
              <NavIcon name="waitlist" active={pathname === "/admin/waitlist"} />
              Waitlist
            </Link>
            <Link
              to="/admin/feedback"
              className={tabCls(pathname === "/admin/feedback")}
            >
              <NavIcon name="feedback" active={pathname === "/admin/feedback"} />
              Feedback inbox
            </Link>
            <Link
              to="/admin/founding-members"
              className={tabCls(pathname === "/admin/founding-members")}
            >
              <NavIcon name="founding" active={pathname === "/admin/founding-members"} />
              Founding members
            </Link>
            <Link
              to="/admin/founder-hub"
              className={tabCls(pathname === "/admin/founder-hub")}
            >
              <NavIcon name="founding" active={pathname === "/admin/founder-hub"} />
              Founder console
            </Link>
            <Link
              to="/admin/email-founding-members"
              className={tabCls(pathname === "/admin/email-founding-members")}
            >
              <NavIcon name="email" active={pathname === "/admin/email-founding-members"} />
              Email members
            </Link>
          </NavGroup>
        )}
      </nav>

      <div className="sidebar-footer">
        {/* v184: the account sits at the foot of the bar (name + email,
            as the sidebar mockup's foot). The account ACTIONS (Account,
            Billing, Feedback, Tour, Community, Legal, Sign out) live in
            the top bar's avatar menu now. */}
        <div className="sidebar-account-foot">
          <span className="sidebar-account-name">{user?.display_name || user?.email}</span>
          {user?.display_name && user?.email && <span className="sidebar-account-email">{user.email}</span>}
        </div>
        {/* Phones only (CSS): the account items listed flat in the Menu
            sheet, so Account and Billing are two taps from anywhere
            instead of three through the nested user menu. */}
        <div className="phone-account-links">
          <Link
            to="/app/account"
            className={tabCls(pathname === "/app/account")}
            style={{ marginBottom: 4 }}
          >
            <NavIcon name="account" active={pathname === "/app/account"} />
            Account
          </Link>
          {user?.plan === "founding" && (
            <Link
              to="/app/founding"
              className={tabCls(pathname === "/app/founding")}
              style={{ marginBottom: 4 }}
            >
              <NavIcon name="founding" active={pathname === "/app/founding"} />
              Founder hub
            </Link>
          )}
          {/* Founding members have Pro for free: nothing to bill, so no Billing entry. */}
          {user?.plan !== "founding" && (
            <Link
              to="/app/billing"
              className={tabCls(pathname === "/app/billing")}
              style={{ marginBottom: 4 }}
            >
              <NavIcon name="billing" active={pathname === "/app/billing"} />
              Billing
            </Link>
          )}
          <button type="button" className="side-tab user-menu-signout" onClick={() => logout()}>
            <NavIcon name="signout" active={false} />
            Sign out
          </button>
        </div>
        {/* v184: the v159 user menu moved to the top bar's avatar menu
            (TopBar.tsx) with the rest of the account items. Phones keep
            the flat list above. */}
      </div>
      </div>
    </aside>
    {/* v174: the portfolio top tabs (AppTabs) are retired; on phones the
        bottom bar takes their place as the persistent chrome, and its
        Menu button opens the sidebar body above as a sheet. */}
    <PhoneBottomBar menuOpen={menuOpen} onToggleMenu={() => setMenuOpen((o) => !o)} menuButtonRef={menuButtonRef} />
    </>
  );
}
