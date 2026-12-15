import type { AuthError, Session } from '@supabase/supabase-js'
import { Capacitor } from '@capacitor/core'
import { requireSupabase, supabase } from '../lib/supabase'
import { DataServiceError } from './errors'

const AUTH_ERROR_MESSAGES: Array<[RegExp, string]> = [
  [/invalid login credentials/i, '邮箱或密码不正确。'],
  [/email not confirmed/i, '邮箱尚未验证，请先完成邮箱确认。'],
  [/user already registered/i, '该邮箱已注册，请直接登录。'],
  [/password should be at least/i, '密码长度不足，至少需要 6 位。'],
  [/email.*invalid|invalid.*email/i, '邮箱格式不正确。'],
  [/rate limit|too many requests/i, '操作过于频繁，请稍后再试。'],
  [/signups not allowed/i, '当前项目未开放注册，请联系管理员。'],
]

function toAuthError(error: AuthError): DataServiceError {
  const matched = AUTH_ERROR_MESSAGES.find(([pattern]) => pattern.test(error.message))
  return new DataServiceError(
    matched?.[1] ?? error.message ?? '认证失败，请稍后重试。',
    error.code,
  )
}

export async function getCurrentSession(): Promise<Session | null> {
  if (!supabase) return null
  const { data, error } = await supabase.auth.getSession()
  if (error) throw toAuthError(error)
  return data.session
}

export function subscribeToAuthChanges(
  callback: (session: Session | null) => void,
): () => void {
  if (!supabase) return () => {}

  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session)
  })

  return () => data.subscription.unsubscribe()
}

export async function signInWithPassword(email: string, password: string): Promise<Session> {
  const client = requireSupabase()
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  })

  if (error) throw toAuthError(error)
  if (!data.session) throw new DataServiceError('登录失败，未获取到会话。')
  return data.session
}

export async function signUpWithPassword(
  email: string,
  password: string,
): Promise<{ requiresEmailConfirmation: boolean }> {
  const client = requireSupabase()
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: Capacitor.isNativePlatform() ? undefined : { emailRedirectTo: window.location.origin },
  })

  if (error) throw toAuthError(error)
  return { requiresEmailConfirmation: !data.session }
}

export async function signOut(): Promise<void> {
  const client = requireSupabase()
  const { error } = await client.auth.signOut()
  if (error) throw toAuthError(error)
}
