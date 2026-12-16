import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api'
import { setViewerTimezone } from './format'

let user = {
  id: 'sample-alex', display_name: 'Alex Morgan', email: 'alex@example.invalid',
  job_title: 'Program manager', timezone: 'America/New_York', plan: 'free',
}
setViewerTimezone(user.timezone)

const listeners = new Set<() => void>()
let loadStarted = false
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

async function refresh() {
  const profile = await api.getReviewProfile()
  user = { ...user, display_name: profile.display_name, job_title: profile.job_title, timezone: profile.timezone }
  setViewerTimezone(user.timezone)
  listeners.forEach(listener => listener())
}

async function logout() {
  window.location.reload()
}

export function useAuth() {
  const current = useSyncExternalStore(subscribe, () => user)
  useEffect(() => {
    if (loadStarted) return
    loadStarted = true
    void refresh().catch(() => { loadStarted = false })
  }, [])
  return { user: current, refresh, logout }
}
