import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  getCurrentSession,
  signInWithPassword,
  signOut as signOutRequest,
  signUpWithPassword,
  subscribeToAuthChanges,
} from '../services/authService'
import { getErrorMessage } from '../services/errors'
import { isSupabaseConfigured, supabaseSetupIssues } from '../lib/supabase'
import { AuthContext, type AuthContextValue } from './authContext'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthContextValue['session']>(null)
  const [initializing, setInitializing] = useState(isSupabaseConfigured)

  useEffect(() => {
    if (!isSupabaseConfigured) return

    let active = true

    getCurrentSession()
      .then((restored) => {
        if (!active) return
        setSession(restored)
      })
      .catch(() => {
        if (!active) return
        setSession(null)
      })
      .finally(() => {
        if (active) setInitializing(false)
      })

    const unsubscribe = subscribeToAuthChanges((nextSession) => {
      if (!active) return
      setSession(nextSession)
      setInitializing(false)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const nextSession = await signInWithPassword(email, password)
    setSession(nextSession)
  }, [])

  const signUp = useCallback(async (email: string, password: string) => {
    return signUpWithPassword(email, password)
  }, [])

  const signOut = useCallback(async () => {
    try {
      await signOutRequest()
    } catch (error) {
      throw new Error(getErrorMessage(error, '退出登录失败。'))
    } finally {
      setSession(null)
    }
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      configured: isSupabaseConfigured,
      initializing,
      session,
      userEmail: session?.user.email ?? null,
      setupIssues: supabaseSetupIssues,
      signIn,
      signUp,
      signOut,
    }),
    [initializing, session, signIn, signUp, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}