const MAX_BODY = 4096
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function verifySupabaseUser({ projectUrl, publishableKey, fetcher = fetch }) {
  const base = new URL(projectUrl)
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && base.hostname === '127.0.0.1')) {
    throw new Error('Invalid Supabase origin')
  }
  return async request => {
    const token = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
    if (!token || token.length > 8192) return null
    const response = await fetcher(new URL('/auth/v1/user', base), {
      headers: { apikey: publishableKey, authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (response.status === 401 || response.status === 403) return null
    if (!response.ok) throw new Error('Auth verification unavailable')
    const user = await response.json()
    return typeof user.id === 'string' && uuid.test(user.id) && user.role === 'authenticated' && !user.is_anonymous ? user.id : null
  }
}

export function createAssistantManagementApi({ verifySession, access, allowedOrigins }) {
  return async request => {
    const origin = request.headers.get('origin')
    const headers = { 'cache-control': 'no-store', vary: 'Origin' }
    const respond = (body, status = 200) => Response.json(body, { status, headers })
    if (origin && !allowedOrigins.has(origin)) return respond({ error: 'origin_not_allowed' }, 403)
    if (origin) headers['access-control-allow-origin'] = origin
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      ...headers, 'access-control-allow-methods':'GET, POST, DELETE', 'access-control-allow-headers':'Authorization, Content-Type',
    } })
    const { pathname } = new URL(request.url)
    const base = '/v1/account/assistant-connections'
    const id = pathname.startsWith(base + '/') ? pathname.slice(base.length + 1) : ''
    if (pathname !== base && !uuid.test(id)) return respond({ error: 'not_found' }, 404)
    let ownerId
    try { ownerId = await verifySession(request) } catch { return respond({ error: 'auth_unavailable' }, 503) }
    if (!ownerId) return respond({ error: 'sign_in_required' }, 401)
    try {
      if (request.method === 'GET' && pathname === base) return respond({ connections: await access.list(ownerId) })
      if (request.method === 'DELETE' && id) {
        return await access.revoke(ownerId,id) ? new Response(null,{ status:204,headers }) : respond({ error:'not_found' },404)
      }
      if (request.method === 'POST' && pathname === base) {
        if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return respond({error:'json_required'},415)
        if (!request.body) return respond({error:'invalid_input'},400)
        let payload
        try {
          const reader = request.body.getReader()
          let bytes = 0
          const decoder = new TextDecoder('utf8',{fatal:true})
          let body = ''
          try {
            for (;;) {
              const {done,value} = await reader.read()
              if (done) break
              bytes += value.byteLength
              if (bytes > MAX_BODY) {
                await reader.cancel()
                return respond({error:'payload_too_large'},413)
              }
              body += decoder.decode(value,{stream:true})
            }
            payload = JSON.parse(body + decoder.decode())
          } finally { reader.releaseLock() }
        } catch { return respond({error:'invalid_input'},400) }
        if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
            Object.keys(payload).some(k => k !== 'name' && k !== 'scopes')) return respond({error:'invalid_input'},400)
        try { return respond(await access.issue(ownerId, payload), 201) }
        catch(error){ if(error instanceof TypeError)return respond({error:'invalid_input'},400);throw error }
      }
      return respond({error:'method_not_allowed'},405)
    } catch { return respond({error:'request_failed'},500) }
  }
}
