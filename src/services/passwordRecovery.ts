import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { createClient, type AuthError } from '@supabase/supabase-js'
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase'

const storageKey = 'prh-password-recovery'
const verifierKey = storageKey + '-code-verifier'
const verifierSlotPrefix = storageKey + '-flow-'
const verifierIndexKey = storageKey + '-flows-code-verifier'
declare const __PRH_ANDROID_RECOVERY_URL__: string
const recoveryMarker = 'prh-recovery'
const native = Capacitor.getPlatform() === 'android'
const androidCallback = native ? __PRH_ANDROID_RECOVERY_URL__ : ''
const sessionValues = new Map<string, string>()
let recoveryAuthorized = false

function isVerifierStorage(key: string) {
  return key === verifierKey || key === verifierIndexKey ||
    (key.startsWith(verifierSlotPrefix) && key.endsWith('-code-verifier'))
}

async function observeRecoveryHttp(input: RequestInfo | URL, init?: RequestInit) {
  const response = await globalThis.fetch(input, init)
  const url = new URL(input instanceof Request ? input.url : input.toString())
  if (!response.ok && url.pathname.endsWith('/auth/v1/recover')) {
    const body = await response.clone().json().catch(() => null)
    const code = body?.code ?? body?.error_code
    const failure = code === 'email_send_failed' || code === 'smtp_error' ? 'mail' : 'http'
    console.warn('[prh] password recovery request', { failure, status: response.status })
  }
  return response
}

const recovery = isSupabaseConfigured ? createClient(
  import.meta.env.VITE_SUPABASE_URL?.trim() ?? '',
  import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '',
  { global: { fetch: observeRecoveryHttp }, auth: {
    flowType: 'pkce',
    storageKey,
    persistSession: true,
    detectSessionInUrl: false,
    autoRefreshToken: false,
    storage: {
      getItem: (key) => isVerifierStorage(key) ? localStorage.getItem(key) : sessionValues.get(key) ?? null,
      setItem: (key, value) => {
        if (isVerifierStorage(key)) localStorage.setItem(key, value)
        else sessionValues.set(key, value)
      },
      removeItem: (key) => {
        if (isVerifierStorage(key)) localStorage.removeItem(key)
        else sessionValues.delete(key)
      },
    },
  } },
).auth : null

const RecoveryLink = registerPlugin<{
  takeLaunchUrl(): Promise<{ url?: string }>
  addListener(name: 'recoveryUrl', listener: (data: { url: string }) => void): Promise<PluginListenerHandle>
}>('RecoveryLink')

function webCallback() {
  const url = new URL(window.location.pathname, window.location.origin)
  url.searchParams.set(recoveryMarker, '1')
  return url
}

export function parseRecoveryCallback(rawUrl: string, expected: URL, isNative: boolean): URL | null {
  try {
    const url = new URL(rawUrl)
    if (url.protocol !== expected.protocol || url.host !== expected.host ||
      url.pathname !== expected.pathname || url.username || url.password) return null
    return isNative || (url.searchParams.getAll(recoveryMarker).length === 1 &&
      url.searchParams.get(recoveryMarker) === '1') ? url : null
  } catch {
    return null
  }
}

export function watchRecoveryCallback(handle: (url: URL) => void) {
  if (!native) {
    const url = parseRecoveryCallback(window.location.href, webCallback(), false)
    if (url) {
      window.history.replaceState(window.history.state, '', url.pathname)
      handle(url)
    }
    return () => {}
  }

  if (!androidCallback) return () => {}
  let active = true
  let subscription: PluginListenerHandle | undefined
  const receive = ({ url }: { url?: string }) => {
    if (!active || !url) return
    const parsed = parseRecoveryCallback(url, new URL(androidCallback), true)
    if (parsed) handle(parsed)
  }
  void RecoveryLink.addListener('recoveryUrl', receive).then(async (listener) => {
    if (!active) { await listener.remove(); return }
    subscription = listener
    receive(await RecoveryLink.takeLaunchUrl())
  }).catch(() => {
    if (active) handle(new URL(androidCallback))
  })
  return () => {
    active = false
    void subscription?.remove()
  }
}

export async function requestPasswordReset(email: string) {
  if (!recovery) throw new Error('找回密码暂不可用。')
  if (native && !androidCallback) throw new Error('此安装包缺少安卓找回回调配置。')
  let error: AuthError | null
  try {
    ({ error } = await recovery.resetPasswordForEmail(email.trim(), {
      redirectTo: native ? androidCallback : webCallback().href,
    }))
  } catch {
    console.warn('[prh] password recovery request', { failure: 'client', status: null })
    throw new Error('暂时无法发起找回请求，请稍后重试。')
  }
  if (error?.name === 'AuthRetryableFetchError' && error.status === 0) {
    console.warn('[prh] password recovery request', { failure: 'transport', status: 0 })
    throw new Error('网络连接失败，请检查网络后重试。')
  }
  // Per-account HTTP and mail failures share the public confirmation.
}

export async function beginPasswordReset(url: URL) {
  const code = url.searchParams.get('code')
  const flowId = url.searchParams.get('sb_flow_id')
  const fragment = new URLSearchParams(url.hash.slice(1))
  const rejectedParameters = ['error', 'error_code', 'error_description', 'access_token', 'refresh_token']
  if (!recovery || !code ||
      rejectedParameters.some((name) => url.searchParams.has(name) || fragment.has(name)) ||
      url.searchParams.getAll('code').length !== 1 ||
      url.searchParams.getAll('sb_flow_id').length > 1 ||
      (flowId !== null && !/^[a-zA-Z0-9_-]{8,64}$/.test(flowId))) return false
  closePasswordReset()
  let recoveryToken: string | undefined
  const { data: { subscription } } = recovery.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') recoveryToken = session?.access_token
  })
  try {
    const { data, error } = await recovery.exchangeCodeForSession(code, flowId ? { flowId } : undefined)
    recoveryAuthorized = !error && Boolean(recoveryToken && data.session?.access_token === recoveryToken)
    if (!recoveryAuthorized) closePasswordReset()
    return recoveryAuthorized
  } catch {
    closePasswordReset()
    return false
  } finally {
    subscription.unsubscribe()
  }
}

export function closePasswordReset() {
  recoveryAuthorized = false
  sessionValues.delete(storageKey)
}

export async function updateRecoveredPassword(password: string) {
  if (!recovery || !recoveryAuthorized) return 'expired'
  const { error } = await recovery.updateUser({ password })
  if (error) {
    if (['session_not_found', 'session_expired', 'bad_jwt', 'refresh_token_not_found'].includes(error.code ?? '') ||
        error.name === 'AuthSessionMissingError' || error.status === 401) {
      closePasswordReset()
      return 'expired'
    }
    if (error.code === 'same_password') throw new Error('新密码不能与原密码相同。')
    if (error.code === 'weak_password') throw new Error('新密码不符合安全要求，请使用更长且更复杂的密码。')
    throw new Error('暂时无法更新密码，请稍后重试。')
  }
  try {
    await recovery.signOut({ scope: 'local' })
    const { error: signOutError } = await requireSupabase().auth.signOut({ scope: 'local' })
    if (signOutError) return 'signout-failed'
    return 'updated'
  } catch {
    return 'signout-failed'
  } finally {
    closePasswordReset()
  }
}
