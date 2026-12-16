import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Link, Route, Routes } from 'react-router-dom'
import './src/next/next.css'
import { Shell } from './src/next/Shell'
import { ToastProvider } from './src/next/Toast'
import Home from './src/next/pages/Home'
import Projects from './src/next/pages/Projects'
import NewProject from './src/next/pages/NewProject'
import Charter from './src/next/pages/Charter'
import ProjectHome from './src/next/pages/ProjectHome'
import ProjectSettings from './src/next/pages/ProjectSettings'
import Close from './src/next/pages/Close'
import Risks from './src/next/pages/Risks'
import Budget from './src/next/pages/Budget'
import Meetings from './src/next/pages/Meetings'
import Workload from './src/next/pages/Workload'
import People from './src/next/pages/People'
import Programs from './src/next/pages/Programs'
import Settings from './src/next/pages/Settings'
import Help from './src/next/pages/Help'
import Guide from './src/next/pages/Guide'
import Me from './src/next/pages/Me'
import Team from './src/next/pages/Team'
import { ProjectPicker } from './src/next/ProjectPicker'
import Tasks from './src/next/pages/Tasks'
import Trash from './src/next/pages/Trash'
import Timeline, { TimelinePicker } from './src/next/pages/Timeline'
import MyWork from './src/next/pages/MyWork'
import Inbox from './src/next/pages/Inbox'
import Report from './src/next/pages/Report'
import Reports from './src/next/pages/Reports'
import { resetStatuses, saveScheduleDates, statusPreview } from './src/lib/api'

function WorkspacePreview() {
  const [revision, setRevision] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)

  async function reset() {
    if (!window.confirm('Reset task statuses for everyone using this preview?')) return
    setPending(true)
    setError(false)
    try {
      await resetStatuses()
      setRevision(value => value + 1)
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <Shell>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 16 }}>
        <span className="nx-crumb">Private preview · Shared sample data · Refresh to see team changes</span>
        <button className="nx-btn" disabled={pending} onClick={reset}>Reset task statuses</button>
      </div>
      {error && <p role="alert">Could not reset the task statuses. Try again.</p>}
      <ToastProvider>
        <Routes key={revision}>
          <Route index element={<Home />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/new" element={<NewProject />} />
          <Route path="projects/:id" element={<ProjectHome preview />} />
          <Route path="projects/:id/settings" element={<ProjectSettings preview />} />
          <Route path="projects/:id/charter" element={<Charter preview />} />
          <Route path="projects/:id/status" element={<Report preview={statusPreview} />} />
          <Route path="projects/:id/close" element={<Close />} />
          <Route path="projects/:id/risks" element={<Risks />} />
          <Route path="projects/:id/budget" element={<Budget />} />
          <Route path="projects/:id/meetings" element={<Meetings />} />
          <Route path="projects/:id/meetings/:meetingId" element={<Meetings />} />
          <Route path="meetings" element={<ProjectPicker title="Meetings" area="meetings" />} />
          <Route path="budget" element={<ProjectPicker title="Budget" area="budget" />} />
          <Route path="risks" element={<ProjectPicker title="Risks and decisions" area="risks" />} />
          <Route path="projects/:id/tasks" element={<Tasks preview />} />
          <Route path="projects/:id/trash" element={<Trash preview />} />
          <Route path="projects/:id/tasks/:taskId" element={<Tasks preview />} />
          <Route path="projects/:id/timeline" element={<Timeline saveSchedule={saveScheduleDates} />} />
          <Route path="timeline" element={<TimelinePicker />} />
          <Route path="programs" element={<Programs />} />
          <Route path="programs/:programId" element={<Programs />} />
          <Route path="help" element={<Help />} />
          <Route path="help/guides/:slug" element={<Guide />} />
          <Route path="me" element={<Me />} />
          <Route path="settings" element={<Settings />} />
          <Route path="people" element={<People />} />
          <Route path="projects/:id/team" element={<Team />} />
          <Route path="workload" element={<Workload />} />
          <Route path="my-work" element={<MyWork />} />
          <Route path="inbox" element={<Inbox />} />
          <Route path="reports" element={<><p className="nx-muted">Report drafting preview. Delivery and scheduling are disabled in staging.</p><Reports /></>} />
          <Route path="*" element={<Unavailable />} />
        </Routes>
      </ToastProvider>
    </Shell>
  )
}

function Unavailable() {
  return (
    <section className="nx-card nx-empty">
      <h1 className="nx-empty-title">This screen is outside the current preview</h1>
      <Link className="nx-btn nx-btn-outline" to="/">Back to Home</Link>
    </section>
  )
}

createRoot(document.getElementById('root')!).render(<HashRouter><WorkspacePreview /></HashRouter>)
