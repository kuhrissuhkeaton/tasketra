import { Suspense, useEffect } from "react";
import { Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth-context";
import { ConfirmProvider } from "./components/ConfirmDialog";
import { VerifyEmailGate } from "./components/VerifyEmailGate";
import { takeTrialIntent } from "./lib/trialIntent";
import { lazyPage } from "./lib/lazyPage";

// Every route is loaded on demand rather than bundled into the initial
// chunk -- ProjectHome in particular carries every tab's logic (Tasks,
// RAID, Budget, Meetings, ...) and was most of what pushed the single
// bundled chunk past Vite's 500kB warning. Splitting per route means a
// login or dashboard visit no longer pays for code it doesn't use yet.
const Login = lazyPage(() => import("./pages/Login"));
const ForgotPassword = lazyPage(() => import("./pages/ForgotPassword"));
const ResetPassword = lazyPage(() => import("./pages/ResetPassword"));
const VerifyEmail = lazyPage(() => import("./pages/VerifyEmail"));
const Dashboard = lazyPage(() => import("./pages/Dashboard"));
const WeeklySync = lazyPage(() => import("./pages/WeeklySync"));
const Workload = lazyPage(() => import("./pages/Workload"));
const PortfolioDecisions = lazyPage(() => import("./pages/PortfolioDecisions"));
const PortfolioRisks = lazyPage(() => import("./pages/PortfolioRisks"));
const Today = lazyPage(() => import("./pages/Today"));
const ProjectHome = lazyPage(() => import("./pages/ProjectHome"));
const DecisionPublic = lazyPage(() => import("./pages/DecisionPublic"));
const RoadmapPublic = lazyPage(() => import("./pages/RoadmapPublic"));
const SharePublic = lazyPage(() => import("./pages/SharePublic"));
const RaciPrint = lazyPage(() => import("./pages/RaciPrint"));
const StakeholderPrint = lazyPage(() => import("./pages/StakeholderPrint"));
const RiskPrint = lazyPage(() => import("./pages/RiskPrint"));
const SnapshotPrint = lazyPage(() => import("./pages/SnapshotPrint"));
const Resources = lazyPage(() => import("./pages/Resources"));
const WhatsNew = lazyPage(() => import("./pages/WhatsNew"));
const Checkout = lazyPage(() => import("./pages/Checkout"));
const Account = lazyPage(() => import("./pages/Account"));
const People = lazyPage(() => import("./pages/People"));
const InvitePublic = lazyPage(() => import("./pages/InvitePublic"));
const Founding = lazyPage(() => import("./pages/Founding"));
const MyActivity = lazyPage(() => import("./pages/MyActivity"));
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

/** v173.2: a Pro signup's trial intent is remembered at registration
 *  (lib/trialIntent) because the email-confirmation round trip used to drop
 *  it -- the tab the emailed link opens could only continue to the app home,
 *  so the trial never started. This sits in Protected's verified branch, the
 *  one place every post-verification entry passes through (the confirmation
 *  tab's continue, a later sign-in, a fresh app open), and sends a verified
 *  free account with a stored intent on to Billing exactly once. The intent
 *  is consumed even when the person is already on a Billing page (the
 *  original tab's path), so it can never fire late on a later visit. */
export function TrialIntentRedirect() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (!user || user.emailVerified === false) return;
    if (takeTrialIntent(user) && !location.pathname.startsWith("/app/billing")) {
      // ?verified=1 tells Billing this arrival came straight from the email
      // confirmation, so it can say the address is confirmed and name the
      // trial as the next step (v221) instead of dropping the person on an
      // unexplained Billing page.
      navigate("/app/billing?verified=1", { replace: true });
    }
  }, [user, location.pathname, navigate]);
  return null;
}

/** Billing lives in the new design now. Stripe still returns to /app/billing,
 *  so that address forwards here with its ?billing=… or ?verified=1 note intact. */
function ToNextBilling() {
  const { search } = useLocation();
  return <Navigate to={`/next/billing${search}`} replace />;
}

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading, sessionExpired } = useAuth();
  if (loading) return <div className="shell"><p className="muted" style={{ padding: 24 }}>Loading...</p></div>;
  if (!user) return <Navigate to={sessionExpired ? "/login?expired=1" : "/login"} replace />;
  if (user.emailVerified === false) return <VerifyEmailGate />;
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
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/invite/:token" element={<InvitePublic />} />
            <Route path="/invite" element={<InvitePublic />} />
            <Route path="/app" element={<Protected><Today /></Protected>} />
            <Route path="/app/projects" element={<Protected><Dashboard /></Protected>} />
            <Route path="/app/dashboard" element={<Navigate to="/app/projects?view=dashboard" replace />} />
            <Route path="/app/today" element={<Navigate to="/app" replace />} />
            <Route path="/app/sync" element={<Protected><WeeklySync /></Protected>} />
            <Route path="/app/workload" element={<Protected><Workload /></Protected>} />
        <Route path="/app/decisions" element={<Protected><PortfolioDecisions /></Protected>} />
        <Route path="/app/risks" element={<Protected><PortfolioRisks /></Protected>} />
            <Route path="/app/resources" element={<Protected><Resources /></Protected>} />
            <Route path="/app/whats-new" element={<Protected><WhatsNew /></Protected>} />
            <Route path="/app/billing" element={<ToNextBilling />} />
            <Route path="/app/billing/checkout" element={<Protected><Checkout /></Protected>} />
            <Route path="/app/account" element={<Protected><Account /></Protected>} />
            <Route path="/app/people" element={<Protected><People /></Protected>} />
            <Route path="/app/founding" element={<Protected><Founding /></Protected>} />
            <Route path="/app/activity" element={<Protected><MyActivity /></Protected>} />
            <Route path="/admin/waitlist" element={<AdminProtected><AdminWaitlist /></AdminProtected>} />
            <Route path="/admin/feedback" element={<AdminProtected><AdminFeedback /></AdminProtected>} />
            <Route path="/admin/founding-members" element={<AdminProtected><AdminFoundingMembers /></AdminProtected>} />
            <Route path="/admin/founder-hub" element={<AdminProtected><AdminFounderHub /></AdminProtected>} />
            <Route path="/admin/email-founding-members" element={<AdminProtected><AdminBroadcast /></AdminProtected>} />
            <Route path="/admin/support/:userId" element={<AdminProtected><AdminUserProjects /></AdminProtected>} />
            <Route path="/admin/support/project/:projectId" element={<AdminProtected><AdminProjectView /></AdminProtected>} />
            <Route path="/app/projects/:id" element={<Protected><ProjectHome /></Protected>} />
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
