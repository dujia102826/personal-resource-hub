import { useEffect, useRef, useState } from 'react'
import AuthPage, { PasswordRecoveryPage } from '../pages/AuthPage'
import { useAuth } from '../hooks/useAuth'
import ResourcesProvider from '../contexts/ResourcesProvider'
import { PROJECT } from '../config/project'
import { LoaderCircle } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import Workspace from './Workspace'
import { beginPasswordReset, closePasswordReset, watchRecoveryCallback } from '../services/passwordRecovery'

export default function AppRoot() {
  const { configured, initializing, session } = useAuth()
  const [demoMode, setDemoMode] = useState(false)
  const [recovery, setRecovery] = useState<'checking' | 'ready' | 'invalid' | null>(null)
  const [passwordUpdated, setPasswordUpdated] = useState(false)
  const callback = useRef({ checking: false, ready: false, acceptedCode: '' })

  useEffect(() => {
    if (!configured) return
    return watchRecoveryCallback((url) => {
      const current = callback.current
      const code = url.searchParams.get('code') ?? ''
      if (current.checking || current.ready || (code && code === current.acceptedCode)) return
      current.checking = true
      setRecovery('checking')
      void beginPasswordReset(url)
        .then((valid) => {
          current.ready = valid
          if (valid) current.acceptedCode = code
          setRecovery(valid ? 'ready' : 'invalid')
        })
        .catch(() => setRecovery('invalid'))
        .finally(() => { current.checking = false })
    })
  }, [configured])

  if (recovery) {
    return <PasswordRecoveryPage status={recovery} onExit={(updated) => {
      closePasswordReset()
      callback.current.ready = false
      setPasswordUpdated(updated)
      setRecovery(null)
    }} />
  }

  if (initializing) {
    if (Capacitor.getPlatform() === 'android') {
      return (
        <div className="prh-splash flex min-h-dvh flex-col items-center justify-center text-white" role="status">
          <img src="/brand/xiaobai-default.png" alt="" width={144} height={144} className="size-36 object-contain" />
          <p className="mt-2 text-3xl font-bold tracking-tight">{PROJECT.shortName}</p>
          <p className="mt-1 text-sm">{PROJECT.subName}</p>
          <span className="mt-4 tracking-[.45em]" aria-hidden="true">•••</span>
          <span className="sr-only">正在恢复登录状态</span>
        </div>
      )
    }
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-subtle text-muted">
        <span className="grid size-10 place-items-center rounded-xl bg-primary text-xs font-semibold text-on-primary">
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
    return <AuthPage passwordUpdated={passwordUpdated} />
  }

  return (
    <ResourcesProvider key={session.user.id} mode="supabase">
      <Workspace />
    </ResourcesProvider>
  )
}

