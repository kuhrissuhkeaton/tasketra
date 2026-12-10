import { Suspense, type ComponentType } from "react";
import { Routes, Route, Navigate, useLocation, useParams } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth-context";
import { ConfirmProvider } from "./components/ConfirmDialog";
import { TrialIntentRedirect } from "./components/TrialIntentRedirect";
import { newProjectHref } from "./next/project";
import { NEXT_BASE } from "./next/nav";
import { guideForClassicArticle } from "./next/guides";
import { lazyPage } from "./lib/lazyPage";

// Every route is loaded on demand rather than bundled into the initial
// chunk, so a visit to one page never pays for code it doesn't use yet.
/** A printable or shared document, loaded with the new design's frame
 *  (v253) so the frame's styles load only when such a page opens. */
function docPage(load: () => Promise<{ default: ComponentType }>) {
  return lazyPage(() => Promise.all([load(), import("./next/DocFrame")]).then(([page, frame]) => {
    const Page = page.default;
    return { default: () => <frame.DocFrame><Page /></frame.DocFrame> };
  }));
}

const SignIn = lazyPage(() => import("./next/pages/SignIn"));
const ForgotPassword = lazyPage(() => import("./next/pages/ForgotPassword"));
const ResetPassword = lazyPage(() => import("./next/pages/ResetPassword"));
const VerifyEmail = lazyPage(() => import("./next/pages/ConfirmEmail"));
const CheckEmailGate = lazyPage(() => import("./next/pages/ConfirmEmail").then((m) => ({ default: m.CheckEmailGate })));
const DecisionPublic = docPage(() => import("./pages/DecisionPublic"));
const RoadmapPublic = docPage(() => import("./pages/RoadmapPublic"));
const SharePublic = docPage(() => import("./pages/SharePublic"));
const RaciPrint = docPage(() => import("./pages/RaciPrint"));
const StakeholderPrint = docPage(() => import("./pages/StakeholderPrint"));
const RiskPrint = docPage(() => import("./pages/RiskPrint"));
const SnapshotPrint = docPage(() => import("./pages/SnapshotPrint"));
const InvitePublic = lazyPage(() => import("./next/pages/Invite"));
const AdminWaitlist = lazyPage(() => import("./pages/AdminWaitlist"));
const AdminFeedback = lazyPage(() => import("./pages/AdminFeedback"));
const AdminFoundingMembers = lazyPage(() => import("./pages/AdminFoundingMembers"));
const AdminBroadcast = lazyPage(() => import("./pages/AdminBroadcast"));
const AdminFounderHub = lazyPage(() => import("./pages/AdminFounderHub"));
const AdminUserProjects = lazyPage(() => import("./pages/AdminProjectView").then((m) => ({ default: m?.AdminUserProjects })));
const AdminProjectView = lazyPage(() => import("./pages/AdminProjectView").then((m) => ({ default: m?.AdminProjectView })));
const LegalHub = lazyPage(() => import("./pages/legal/LegalHub"));
const Terms = lazyPage(() => import("./pages/legal/Terms"));
const Privacy = lazyPage(() => import("./pages/legal/Privacy"));
const AcceptableUse = lazyPage(() => import("./pages/legal/AcceptableUse"));
const Cookies = lazyPage(() => import("./pages/legal/Cookies"));
const NotFound = lazyPage(() => import("./pages/NotFound"));
// The new app built from the approved mockups, beside the current one until switch-over.
const NextApp = lazyPage(() => import("./next/NextApp"));
const Forbidden = lazyPage(() => import("./pages/Forbidden"));

function RouteLoading() {
  return <div className="shell"><p className="muted" style={{ padding: 24 }}>Loading...</p></div>;
}

export { TrialIntentRedirect };

/** The classic design is retiring. Its addresses (bookmarks, old emails, the
 *  sign-in landing) forward to the same page in the new design. The moved
 *  flag lets the new design say once, kindly, why the page looks different. */
export const MOVED_STATE = { nxMoved: true } as const;

export function ToNext({ to }: { to: string }) {
  return <Navigate to={`/next${to}`} replace state={MOVED_STATE} />;
}

/** A classic project page forwards to its new-design area. A tab the new
 *  design does not know (an old bookmark) opens the project's Overview. */
export function ProjectRoute() {
  const { id = "" } = useParams();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const to = newProjectHref(id, params.get("tab") || "home", params.get("highlight"))
    ?? newProjectHref(id, "home")
    ?? `${NEXT_BASE}/projects`;
  return <Navigate to={to} replace state={MOVED_STATE} />;
}

/** Resources became Guides in Help. A link to one classic article
 *  (?article=risks) opens its guide when there is one; anything else opens
 *  the list of guides. */
export function ToNextGuides() {
  const { search } = useLocation();
  const slug = guideForClassicArticle(new URLSearchParams(search).get("article"));
  return <ToNext to={slug ? `/help/guides/${slug}` : "/help#nx-help-guides"} />;
}

/** Billing lives in the new design now. Stripe still returns to /app/billing,
 *  so that address forwards here with its ?billing=… or ?verified=1 note intact.
 *  v252: so does the old checkout address, keeping ?interval=… */
function ToNextBilling({ path = "" }: { path?: string }) {
  const { search } = useLocation();
  return <Navigate to={`/next/billing${path}${search}`} replace />;
}

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading, sessionExpired } = useAuth();
  if (loading) return <div className="shell"><p className="muted" style={{ padding: 24 }}>Loading...</p></div>;
  if (!user) return <Navigate to={sessionExpired ? "/login?expired=1" : "/login"} replace />;
  if (user.emailVerified === false) return <CheckEmailGate />;
  return <><TrialIntentRedirect />{children}</>;
}

function AdminProtected({ children }: { children: React.ReactNode }) {
  const { user, loading, sessionExpired } = useAuth();
  if (loading) return <div className="shell"><p className="muted" style={{ padding: 24 }}>Loading...</p></div>;
  if (!user) return <Navigate to={sessionExpired ? "/login?expired=1" : "/login"} replace />;
  if (!user.isAdmin) return <Forbidden />;
  return <>{children}</>;
}

function Root() {
  const { user, loading } = useAuth();
  if (loading) return <div className="shell"><p className="muted" style={{ padding: 24 }}>Loading...</p></div>;
  if (user) return <Navigate to="/app" replace />;
  // Marketing/waitlist content lives on tasketra.com root, a separate site --
  // this app has no logged-out landing page of its own anymore, on any
  // hostname (including raw Netlify preview/deploy subdomains), so always
  // send a logged-out visitor straight to login.
  return <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <ConfirmProvider>
        <Suspense fallback={<RouteLoading />}>
          <Routes>
            <Route path="/" element={<Root />} />
            <Route path="/login" element={<SignIn />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/invite/:token" element={<InvitePublic />} />
            <Route path="/invite" element={<InvitePublic />} />
            <Route path="/app" element={<ToNext to="" />} />
            <Route path="/app/projects" element={<ToNext to="/projects" />} />
            <Route path="/app/dashboard" element={<ToNext to="/projects" />} />
            <Route path="/app/today" element={<ToNext to="" />} />
            <Route path="/app/sync" element={<ToNext to="/reports?project=all" />} />
            <Route path="/app/workload" element={<ToNext to="/workload" />} />
        <Route path="/app/decisions" element={<ToNext to="/risks" />} />
        <Route path="/app/risks" element={<ToNext to="/risks" />} />
            <Route path="/app/resources" element={<ToNextGuides />} />
            <Route path="/app/whats-new" element={<ToNext to="/help#nx-help-new" />} />
            <Route path="/app/billing" element={<ToNextBilling />} />
            <Route path="/app/billing/checkout" element={<ToNextBilling path="/checkout" />} />
            <Route path="/app/account" element={<ToNext to="/settings" />} />
            <Route path="/app/people" element={<ToNext to="/people" />} />
            <Route path="/app/founding" element={<ToNext to="/settings#nx-set-founding" />} />
            <Route path="/app/activity" element={<ToNext to="/me" />} />
            <Route path="/admin/waitlist" element={<AdminProtected><AdminWaitlist /></AdminProtected>} />
            <Route path="/admin/feedback" element={<AdminProtected><AdminFeedback /></AdminProtected>} />
            <Route path="/admin/founding-members" element={<AdminProtected><AdminFoundingMembers /></AdminProtected>} />
            <Route path="/admin/founder-hub" element={<AdminProtected><AdminFounderHub /></AdminProtected>} />
            <Route path="/admin/email-founding-members" element={<AdminProtected><AdminBroadcast /></AdminProtected>} />
            <Route path="/admin/support/:userId" element={<AdminProtected><AdminUserProjects /></AdminProtected>} />
            <Route path="/admin/support/project/:projectId" element={<AdminProtected><AdminProjectView /></AdminProtected>} />
            <Route path="/app/projects/:id" element={<ProjectRoute />} />
            <Route path="/app/projects/:id/print/risks" element={<Protected><RiskPrint /></Protected>} />
            <Route path="/app/projects/:id/print/snapshot" element={<Protected><SnapshotPrint /></Protected>} />
            <Route path="/app/projects/:id/print/raci" element={<Protected><RaciPrint /></Protected>} />
            <Route path="/app/projects/:id/print/stakeholders" element={<Protected><StakeholderPrint /></Protected>} />
            <Route path="/s/:token" element={<SharePublic />} />
            <Route path="/d/:token" element={<DecisionPublic />} />
            <Route path="/r/:token" element={<RoadmapPublic />} />
            <Route path="/legal" element={<LegalHub />} />
            <Route path="/legal/terms" element={<Terms />} />
            <Route path="/legal/privacy" element={<Privacy />} />
            <Route path="/legal/acceptable-use" element={<AcceptableUse />} />
            <Route path="/legal/cookies" element={<Cookies />} />
            <Route path="/next/*" element={<NextApp />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ConfirmProvider>
    </AuthProvider>
  );
}
