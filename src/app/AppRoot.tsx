import { useState } from 'react'
import AuthPage from '../pages/AuthPage'
import { useAuth } from '../hooks/useAuth'
import ResourcesProvider from '../contexts/ResourcesProvider'
import { PROJECT } from '../config/project'
import { LoaderCircle } from 'lucide-react'
import Workspace from './Workspace'

export default function AppRoot() {
  const { configured, initializing, session } = useAuth()
  const [demoMode, setDemoMode] = useState(false)

  if (initializing) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-slate-50 text-slate-500">
        <span className="grid size-10 place-items-center rounded-xl bg-slate-900 text-xs font-semibold text-white">
          {PROJECT.shortName}
        </span>
        <p className="inline-flex items-center gap-2 text-sm">
          <LoaderCircle className="size-4 animate-spin" strokeWidth={1.8} />
          正在恢复登录状态…
        </p>
      </div>
    )
  }

  if (!configured) {
    if (!demoMode) {
      return <AuthPage onEnterDemo={() => setDemoMode(true)} />
    }
    return (
      <ResourcesProvider mode="demo">
        <Workspace />
      </ResourcesProvider>
    )
  }

  if (!session) {
    return <AuthPage />
  }

  return (
    <ResourcesProvider key={session.user.id} mode="supabase">
      <Workspace />
    </ResourcesProvider>
  )
}