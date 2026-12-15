import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const status = JSON.parse(readFileSync('/home/prhstorage/prh-r711/start-private.json', 'utf8'))
const env = status.env
const api = env.API_URL ?? env.SUPABASE_URL ?? 'http://127.0.0.1:55421'
const key = env.PUBLISHABLE_KEY ?? env.ANON_KEY ?? env.SUPABASE_ANON_KEY
const mail = env.MAILPIT_URL ?? env.INBUCKET_URL ?? 'http://127.0.0.1:55424'
for (const address of [api, mail]) assert.match(address, /^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/)
assert.ok(key, 'Missing local publishable key')
const originalFetch = globalThis.fetch
let recoverFault
let lastRecoverStatus
let updateFault = false
let exchanges = 0
globalThis.fetch = async (input, options) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input.href)
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') exchanges++
  if (url.pathname === '/auth/v1/user' && options?.method === 'PUT' && updateFault) {
    return new Response(JSON.stringify({ message: 'synthetic update outage' }), { status: 503 })
  }
  if (url.pathname !== '/auth/v1/recover') return originalFetch(input, options)
  if (options.method !== 'POST' || !JSON.parse(options.body).code_challenge) {
    console.error('Fixture received recover without POST or PKCE challenge')
    throw new Error('Unexpected recover request shape')
  }
  if (recoverFault === 'network') throw new TypeError('Synthetic transport failure')
  if (recoverFault) {
    return new Response(JSON.stringify({ code: recoverFault.code, message: 'Synthetic HTTP failure' }), {
      status: recoverFault.status, headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' },
    })
  }
  const response = await originalFetch(input, options)
  lastRecoverStatus = response.status
  return response
}
globalThis.prhFixtureEnv = { VITE_SUPABASE_URL: api, VITE_SUPABASE_ANON_KEY: key }
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/') && specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
      return next(specifier + '.ts', context)
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (!url.includes('/src/') || !new URL(url).pathname.endsWith('.ts')) return next(url, context)
    const source = readFileSync(new URL(url), 'utf8').replaceAll('import.meta.env', 'globalThis.prhFixtureEnv')
    return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true }
  },
})

const web = 'http://localhost:4173/'
globalThis.window = { location: new URL(web), history: {
  replaceState(_state, _title, path) { window.location = new URL(path, web) },
} }
const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: (key) => storage.delete(key),
}, configurable: true })
const { requireSupabase } = await import('../src/lib/supabase.ts')
const { signInWithPassword, signUpWithPassword, signOut, getCurrentSession } = await import('../src/services/authService.ts')
const recovery = await import('../src/services/passwordRecovery.ts')
const email = 'prh-reset-' + randomUUID() + '@example.test'
const oldPassword = 'SyntheticOld!123'
const newPassword = 'SyntheticNew!456'
const redirect = new URL('?prh-recovery=1', web)

async function emailLink(subject, recipient = email) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(mail + '/api/v1/messages')
    assert.equal(response.status, 200, 'Mailpit list')
    const { messages } = await response.json()
    const message = messages.find((entry) => entry.To.some(({ Address }) => Address === recipient) && subject.test(entry.Subject))
    if (message) {
      const details = await (await fetch(mail + '/api/v1/message/' + message.ID)).json()
      const link = (details.HTML ?? '').match(/href="([^"]+\/verify\?[^"]+)"/i)
      assert.ok(link, 'Auth message must contain verification link')
      return link[1].replaceAll('&amp;', '&')
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  assert.fail('Synthetic email not captured')
}

async function follow(link) {
  const destination = new URL(link)
  assert.ok(['127.0.0.1', 'localhost'].includes(destination.hostname), 'Never request external verification links')
  const response = await fetch(destination, { redirect: 'manual' })
  assert.ok([302, 303].includes(response.status), 'Auth verification must redirect')
  return new URL(response.headers.get('location'))
}

const check = (label) => console.log('PASS ' + label)
try {
  assert.equal(recovery.parseRecoveryCallback(web, redirect, false), null)
  assert.equal(recovery.parseRecoveryCallback('https://foreign.example/?prh-recovery=1', redirect, false), null)
  assert.ok(recovery.parseRecoveryCallback(redirect.href, redirect, false))
  const android = new URL('com.personalresourcehub.prh://auth/recovery')
  assert.ok(recovery.parseRecoveryCallback(android.href + '?code=synthetic', android, true))
  assert.equal(recovery.parseRecoveryCallback(android.href + '/other', android, true), null)
  assert.equal(recovery.parseRecoveryCallback('com.personalresourcehub.prh://other/recovery', android, true), null)
  assert.equal(recovery.parseRecoveryCallback('com.personalresourcehub.prh://name@auth/recovery', android, true), null)
  assert.equal(recovery.parseRecoveryCallback('http://localhost:4173/?prh-recovery=1&prh-recovery=1', redirect, false), null)
  for (const suffix of [
    '&code=one&code=two',
    '&code=synthetic&sb_flow_id=bad',
    '&code=synthetic&sb_flow_id=abcdefgh&sb_flow_id=abcdefgh',
    '&code=synthetic&error_code=otp_expired',
    '&code=synthetic&access_token=synthetic',
    '&code=synthetic#refresh_token=synthetic',
    '#access_token=synthetic',
  ]) assert.equal(await recovery.beginPasswordReset(new URL(redirect.href + suffix)), false)
  assert.equal(exchanges, 0)
  check('Web and Android callback allowlist parsing')
  const registration = await signUpWithPassword(email, oldPassword)
  if (registration.requiresEmailConfirmation) await follow(await emailLink(/confirm/i))
  await signInWithPassword(email, oldPassword)
  assert.ok(await getCurrentSession())
  assert.equal(await recovery.beginPasswordReset(redirect), false)
  assert.equal(await recovery.updateRecoveredPassword(newPassword), 'expired')
  assert.ok(await getCurrentSession(), 'Ordinary login remains untouched by invalid callback')
  await signOut()
  assert.equal(await getCurrentSession(), null)
  check('Registration, login, logout and ordinary session rejection')
  recoverFault = 'network'
  await assert.rejects(recovery.requestPasswordReset(email), /网络连接失败/)
  check('Simulated transport failure is reported distinctly')
  for (const fault of [
    { status: 429, code: 'over_email_send_rate_limit', category: 'http' },
    { status: 503, code: 'unexpected_failure', category: 'http' },
    { status: 500, code: 'email_send_failed', category: 'mail' },
  ]) {
    recoverFault = fault
    let diagnostic
    const warn = console.warn
    console.warn = (_message, data) => { diagnostic = data }
    try { assert.equal(await recovery.requestPasswordReset(email), undefined) }
    catch (cause) { throw new Error('Case ' + fault.status + ': ' + JSON.stringify(diagnostic) + ': ' + cause.message) }
    finally { console.warn = warn }
    assert.deepEqual(diagnostic, { failure: fault.category, status: fault.status })
    check('Sanitized ' + fault.category + ' classification ' + fault.status + ' preserves public confirmation')
  }
  recoverFault = undefined
  await recovery.requestPasswordReset(email)
  assert.equal(lastRecoverStatus, 200)
  check('POST /auth/v1/recover reached native Auth with HTTP 200')
  const link = await emailLink(/reset|recovery/i)
  const callback = await follow(link)
  assert.equal(callback.origin + callback.pathname, web)
  assert.equal(callback.searchParams.get('prh-recovery'), '1')
  assert.ok(callback.searchParams.get('code'))
  assert.ok(storage.has('prh-password-recovery-code-verifier'), 'Exact redirect uses default verifier key')
  assert.ok([...storage.keys()].some((key) => /^prh-password-recovery-flow-.+-code-verifier$/.test(key)))
  assert.equal(storage.has('prh-password-recovery'), false)
  const coldRecovery = await import('../src/services/passwordRecovery.ts?cold')
  window.location = callback
  let captured
  coldRecovery.watchRecoveryCallback((url) => { captured = url })
  assert.equal(window.location.href, web)
  assert.equal(await coldRecovery.beginPasswordReset(captured), true)
  assert.equal(await getCurrentSession(), null, 'Recovery session must not log into workspace')
  updateFault = true
  await assert.rejects(coldRecovery.updateRecoveredPassword(newPassword), /暂时无法更新/)
  updateFault = false
  assert.equal(await getCurrentSession(), null)
  check('HTTP 503 updating password leaves authorized recovery available for retry')
  assert.equal(await coldRecovery.updateRecoveredPassword(newPassword), 'updated')
  assert.equal(await coldRecovery.updateRecoveredPassword(newPassword), 'expired')
  assert.equal(await getCurrentSession(), null)
  await assert.rejects(signInWithPassword(email, oldPassword))
  await signInWithPassword(email, newPassword)
  await signOut()
  check('Real Supabase reset email, PKCE session, update, new password login and old password rejection')
  assert.equal(await recovery.beginPasswordReset(await follow(link)), false)
  check('Consumed real recovery link rejected')
  const expiryEmail = 'prh-expired-' + randomUUID() + '@example.test'
  const expiryRegistration = await signUpWithPassword(expiryEmail, oldPassword)
  if (expiryRegistration.requiresEmailConfirmation) await follow(await emailLink(/confirm/i, expiryEmail))
  await signOut()
  await recovery.requestPasswordReset(expiryEmail)
  const expiredLink = await emailLink(/reset|recovery/i, expiryEmail)
  const db = new URL(env.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:55422/postgres')
  assert.ok(['127.0.0.1', 'localhost'].includes(db.hostname) && db.port)
  const pg = '/home/prhstorage/native/runtime/.supabase/cache/stack/slim-services/postgres/17.12.0.000-r0/linux-amd64/4ac5109d37675558b9e2ede5486a23dcb287b61702983c97093c792632c4b219'
  const changed = execFileSync(pg + '/bin/psql', [
    '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-h', db.hostname, '-p', db.port,
    '-U', decodeURIComponent(db.username), '-d', 'postgres', '-c',
    "UPDATE auth.users SET recovery_sent_at = now() - interval '2 days' WHERE email = '" + expiryEmail + "'",
  ], { env: { ...process.env, PGPASSWORD: decodeURIComponent(db.password) }, encoding: 'utf8' })
  assert.equal(changed.trim(), 'UPDATE 1')
  const expired = await follow(expiredLink)
  const expiryParameters = new URLSearchParams(expired.hash.slice(1))
  assert.equal(expired.searchParams.get('error_code') ?? expiryParameters.get('error_code'), 'otp_expired')
  assert.equal(await recovery.beginPasswordReset(expired), false)
  check('Real Auth rejects an expired synthetic email link as otp_expired')
  await recovery.requestPasswordReset('absent-' + randomUUID() + '@example.test')
  check('Unknown address returns the same public success contract')
} catch (error) {
  console.error(error.name + ': ' + error.message.replace(/https?:\/\/\S+/g, '[URL]'))
  process.exitCode = 1
} finally {
  requireSupabase().auth.stopAutoRefresh()
}
process.exit(process.exitCode ?? 0)

