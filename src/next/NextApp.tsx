import { Link, Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "../lib/auth-context";
import { CheckEmailGate } from "./pages/ConfirmEmail";
import { TrialIntentRedirect } from "../components/TrialIntentRedirect";
import { Shell } from "./Shell";
import { ALL_NAV, HOME_PATH, NEXT_BASE } from "./nav";
import Home from "./pages/Home";
import SignIn from "./pages/SignIn";
import Coming from "./pages/Coming";
import Projects from "./pages/Projects";
import NewProject from "./pages/NewProject";
import ProjectImport from "./pages/ProjectImport";
import ProjectHome from "./pages/ProjectHome";
import Tasks from "./pages/Tasks";
import Timeline, { TimelinePicker } from "./pages/Timeline";
import Report from "./pages/Report";
import Risks from "./pages/Risks";
import ProjectChanges from "./pages/ProjectChanges";
import ProjectQuality from "./pages/ProjectQuality";
import RisksQueue from "./pages/RisksQueue";
import Inbox from "./pages/Inbox";
import MyWork from "./pages/MyWork";
import Reports from "./pages/Reports";
import People from "./pages/People";
import Workload from "./pages/Workload";
import Budget from "./pages/Budget";
import Meetings from "./pages/Meetings";
import MeetingAgenda from "./pages/MeetingAgenda";
import Team from "./pages/Team";
import ProjectRaci from "./pages/ProjectRaci";
import ProjectCommunications from "./pages/ProjectCommunications";
import Charter from "./pages/Charter";
import Settings from "./pages/Settings";
import Help from "./pages/Help";
import Me from "./pages/Me";
import Programs from "./pages/Programs";
import Close from "./pages/Close";
import Trash from "./pages/Trash";
import ProjectSettings from "./pages/ProjectSettings";
import Guide from "./pages/Guide";
import OlderRecords from "./pages/OlderRecords";
import DecisionRecord from "./pages/DecisionRecord";
import Billing from "./pages/Billing";
import Checkout from "./pages/Checkout";
import { AdminOnly, FounderHub, SupportProject, SupportUser } from "./pages/Admin";
import { Accounts, FeedbackInbox, Waitlist } from "./pages/AdminPeople";
import Broadcast from "./pages/AdminBroadcast";
import { ProjectPicker } from "./ProjectPicker";
import { ToastProvider } from "./Toast";
import { useRootAttrs } from "./appearance";
import "./next.css";

/**
 * The new Tasketra, built from the approved mockups. It lives under /next
 * while it is being built, beside the current app, and reads and writes
 * through the same server functions. At switch-over it moves to /app.
 */
export default function NextApp() {
  return (
    <Routes>
      <Route path="login" element={<SignIn />} />
      <Route path="*" element={<Protected><Pages /></Protected>} />
    </Routes>
  );
}

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const rootAttrs = useRootAttrs();
  if (loading) return <div className="nx" {...rootAttrs}><p className="nx-sr-only" role="status">Loading</p></div>;
  if (!user) return <Navigate to={`${NEXT_BASE}/login`} replace />;
  if (user.emailVerified === false) return <CheckEmailGate />;
  return <><TrialIntentRedirect />{children}</>;
}

function Pages() {
  return (
    <Shell>
      <ToastProvider>
      <Routes>
        <Route index element={<Home />} />
        <Route path="projects" element={<Projects />} />
        <Route path="projects/new" element={<NewProject />} />
        <Route path="projects/import" element={<ProjectImport />} />
        <Route path="projects/:id" element={<ProjectHome />} />
        <Route path="projects/:id/tasks" element={<Tasks />} />
        <Route path="projects/:id/tasks/:taskId" element={<Tasks />} />
        <Route path="projects/:id/timeline" element={<Timeline />} />
        <Route path="projects/:id/status" element={<Report />} />
        <Route path="projects/:id/risks" element={<Risks />} />
        <Route path="projects/:id/risks/changes" element={<ProjectChanges />} />
        <Route path="projects/:id/risks/quality" element={<ProjectQuality />} />
        <Route path="projects/:id/meetings" element={<Meetings />} />
        <Route path="projects/:id/team" element={<Team />} />
        <Route path="projects/:id/team/raci" element={<ProjectRaci />} />
        <Route path="projects/:id/team/communications" element={<ProjectCommunications />} />
        <Route path="projects/:id/charter" element={<Charter />} />
        <Route path="projects/:id/older" element={<OlderRecords />} />
        <Route path="projects/:id/decision-record" element={<DecisionRecord />} />
        <Route path="projects/:id/close" element={<Close />} />
        <Route path="projects/:id/trash" element={<Trash />} />
        <Route path="projects/:id/settings" element={<ProjectSettings />} />
        <Route path="projects/:id/meetings/:meetingId" element={<Meetings />} />
        <Route path="my-work" element={<MyWork />} />
        <Route path="reports" element={<Reports />} />
        <Route path="people" element={<People />} />
        <Route path="settings" element={<Settings />} />
        <Route path="billing" element={<Billing />} />
        <Route path="billing/checkout" element={<Checkout />} />
        <Route path="help" element={<Help />} />
        <Route path="help/guides/:slug" element={<Guide />} />
        <Route path="me" element={<Me />} />
        <Route path="inbox" element={<Inbox />} />
        <Route path="workload" element={<Workload />} />
        <Route path="projects/:id/budget" element={<Budget />} />
        <Route path="budget" element={<ProjectPicker title="Budget" area="budget" />} />
        <Route path="risks" element={<RisksQueue />} />
        <Route path="meetings" element={<MeetingAgenda />} />
        <Route path="programs" element={<Programs />} />
        <Route path="programs/:programId" element={<Programs />} />
        <Route path="timeline" element={<TimelinePicker />} />
        <Route path="admin" element={<Navigate to={`${NEXT_BASE}/admin/founder-hub`} replace />} />
        <Route path="admin/founder-hub" element={<AdminOnly><FounderHub /></AdminOnly>} />
        <Route path="admin/support/:userId" element={<AdminOnly><SupportUser /></AdminOnly>} />
        <Route path="admin/support/project/:projectId" element={<AdminOnly><SupportProject /></AdminOnly>} />
        <Route path="admin/founding-members" element={<AdminOnly><Accounts /></AdminOnly>} />
        <Route path="admin/feedback" element={<AdminOnly><FeedbackInbox /></AdminOnly>} />
        <Route path="admin/waitlist" element={<AdminOnly><Waitlist /></AdminOnly>} />
        <Route path="admin/email-founding-members" element={<AdminOnly><Broadcast /></AdminOnly>} />
        {ALL_NAV.filter((n) => n.path && !n.ready).map((n) => (
          <Route key={n.path} path={`${n.path}/*`} element={<Coming />} />
        ))}
        <Route path="*" element={<NotFoundHere />} />
      </Routes>
      </ToastProvider>
    </Shell>
  );
}

function NotFoundHere() {
  return (
    <section className="nx-card nx-empty">
      <h1 className="nx-empty-title">We could not find that page</h1>
      <p>The link may be old or mistyped.</p>
      <Link className="nx-btn nx-btn-outline" to={HOME_PATH}>Back to Home</Link>
    </section>
  );
}
