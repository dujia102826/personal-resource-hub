

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
const RESOURCE_TYPES = new Set(['article', 'video', 'tool', 'course', 'document', 'website', 'podcast', 'image', 'other'])

class RequestError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

function invalid() {
  throw new RequestError(400, 'invalid_input')
}

function parseResource(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid()
  const allowed = new Set(['requestId', 'url', 'title', 'type', 'categoryId', 'tags', 'note'])
  if (Object.keys(body).some(key => !allowed.has(key))) invalid()
  const { requestId, url, title, type = 'website', categoryId = null, tags = [], note = '' } = body
  if (typeof requestId !== 'string' || !UUID.test(requestId) || typeof url !== 'string' ||
      url.length > 2048 || /\s/.test(url) || typeof title !== 'string' ||
      title.trim().length < 1 || title.trim().length > 200 ||
      !RESOURCE_TYPES.has(type) || (categoryId !== null && (typeof categoryId !== 'string' || !UUID.test(categoryId))) ||
      !Array.isArray(tags) || tags.length > 20 ||
      tags.some(tag => typeof tag !== 'string' || !tag.trim() || tag.trim().length > 30) ||
      typeof note !== 'string' || note.length > 4000) invalid()
  let parsed
  try { parsed = new URL(url) } catch { invalid() }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) invalid()
  return { requestId, url, title: title.trim(), type, categoryId, tags: tags.map(tag => tag.trim()), note: note.trim() }
}

async function readBody(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new RequestError(415, 'json_required')
  }
  if (!request.body) invalid()
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let total = 0
  let text = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > 16_384) throw new RequestError(413, 'payload_too_large')
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode())
  } catch (error) {
    await reader.cancel().catch(() => {})
    if (error instanceof RequestError) throw error
    invalid()
  } finally {
    reader.releaseLock()
  }
}

function listedCategories(rows) {
  return rows.map(({ id, name }) => ({ id, name }))
}

/**
 * authorize(request) must verify a revocable, integration-scoped token and
 * return { userId, scopes }. Stores must enforce ownership independently.
 * createOnce must atomically bind requestId and payload to this user.
 */
export function createPrhGptApi({ authorize, store }) {
  return async request => {
    const traceId = crypto.randomUUID()
    const respond = (body, status = 200) => Response.json(body, {
      status,
      headers: { 'cache-control': 'no-store', 'x-request-id': traceId },
    })
    try {
      const { pathname } = new URL(request.url)
      const endpoint = request.method + ' ' + pathname
      const scope = {
        'GET /v1/categories': 'categories:read',
        'GET /v1/resources/uncategorized': 'resources:organize:preview',
        'POST /v1/resources': 'resources:create',
        'POST /v1/organization/preview': 'resources:organize:preview',
      }[endpoint]
      if (!scope) return respond({ error: 'not_found' }, 404)
      const actor = await authorize(request)
      if (!actor?.userId) return respond({ error: 'unauthorized' }, 401)
      if (!actor.scopes.includes(scope)) return respond({ error: 'forbidden' }, 403)
      if (endpoint === 'GET /v1/categories') {
        return respond({ categories: listedCategories(await store.listCategories(actor.userId)) })
      }
      if (endpoint === 'GET /v1/resources/uncategorized') {
        const rows = await store.listUncategorized(actor.userId, 20)
        return respond({ resources: rows.slice(0, 20).map(({ id, title, url, type }) => ({ id, title, url, type })) })
      }
      const body = await readBody(request)
      if (endpoint === 'POST /v1/organization/preview') {
        if (Object.keys(body ?? {}).some(key => key !== 'suggestions') || !Array.isArray(body?.suggestions) ||
            body.suggestions.length < 1 || body.suggestions.length > 20) invalid()
        const seen = new Set()
        for (const item of body.suggestions) {
          if (!item || typeof item !== 'object' || Object.keys(item).some(key => !['resourceId','categoryId'].includes(key)) ||
              typeof item.resourceId !== 'string' || !UUID.test(item.resourceId) ||
              typeof item.categoryId !== 'string' || !UUID.test(item.categoryId) || seen.has(item.resourceId)) invalid()
          seen.add(item.resourceId)
        }
        const preview = await store.previewOrganization(actor.userId, body.suggestions)
        if (!preview) return respond({ error: 'unknown_resource_or_category' }, 422)
        return respond({ preview })
      }
      const input = parseResource(body)
      if (input.categoryId && !(await store.ownsCategory(actor.userId, input.categoryId))) {
        return respond({ error: 'unknown_category' }, 422)
      }
      const result = await store.createOnce(actor.userId, input)
      if (result.status === 'conflict') return respond({ error: 'request_id_conflict' }, 409)
      if (result.status === 'pending') return respond({ error: 'save_unconfirmed' }, 503)
      if (result.status === 'unavailable') return respond({ error: 'idempotent_rpc_unavailable' }, 503)
      if (!['created', 'existing', 'saved'].includes(result.status) || !result.id) throw Error('Invalid store result')
      return respond({ id: result.id, categoryId: result.categoryId, result: result.status }, result.status === 'created' ? 201 : 200)
    } catch (error) {
      if (error instanceof RequestError) return respond({ error: error.code }, error.status)
      return respond({ error: 'request_failed' }, 500)
    }
  }
}

