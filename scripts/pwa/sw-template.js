/*
 * PRH Service Worker（3.2-B）
 * 职责边界：只负责「应用外壳的静态资源」缓存，绝不缓存任何用户数据。
 *
 * 明确不处理 / 不缓存：
 *   - 任何非 GET 请求（POST / PUT / PATCH / DELETE）
 *   - Supabase 的 REST、Auth、Storage、Functions、Realtime 全部路径
 *   - 跨域请求（包括 Supabase 项目域名）
 *   - 携带 Authorization 头的请求
 *   - 任何 JSON 接口响应、登录回调、用户资源数据
 *   - 不在构建产物白名单（PRECACHE_URLS）内的同源请求，以及任何带查询参数的请求
 *
 * 缓存策略是「白名单制」：运行时只认构建阶段生成的 PRECACHE_URLS，
 * 白名单之外的请求既不拦截也不写入缓存。
 * 断网时：导航请求回落到离线提示页，静态资源走缓存；不提供离线写操作与自动同步。
 */
const SW_VERSION = '__PRH_SW_VERSION__'
const PRECACHE_URLS = __PRH_PRECACHE__

const CACHE_PREFIX = 'prh-static-'
const STATIC_CACHE = CACHE_PREFIX + SW_VERSION
const OFFLINE_URL = '/offline.html'

// 构建产物白名单：只有构建时写入 PRECACHE_URLS 的资源才允许被缓存
const PRECACHE_PATHS = new Set(PRECACHE_URLS)

// Supabase 与后端接口路径：一律不拦截、不缓存
const EXCLUDED_PATHS = ['/rest/v1', '/auth/v1', '/storage/v1', '/functions/v1', '/realtime/v1', '/api']

function isExcludedPath(pathname) {
  return EXCLUDED_PATHS.some((prefix) => pathname === prefix || pathname.startsWith(prefix + '/'))
}

// 严格白名单判定：路径必须命中构建产物，且不接受任何查询参数
function isPrecachedAsset(url) {
  if (url.search) return false
  return PRECACHE_PATHS.has(url.pathname)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE)
      // 逐个预缓存：单个资源失败（例如 404）不应让整个安装失败
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: 'reload' }))
          } catch {
            // 忽略单个资源失败，保留已成功的部分
          }
        }),
      )
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // 清理旧版本缓存，保证新版本资源与缓存一致
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== STATIC_CACHE)
          .map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  // 只接受页面显式确认后的激活指令（用户主动更新）
  if (event.data && event.data.type === 'PRH_SKIP_WAITING') {
    self.skipWaiting()
  }
})

async function offlineResponse() {
  const cache = await caches.open(STATIC_CACHE)
  // ignoreVary：静态服务器的 Vary: Accept-Encoding 之类的响应头不应让离线命中失效
  const offline = await cache.match(OFFLINE_URL, { ignoreVary: true })
  if (offline) return offline
  return new Response('网络不可用，请检查网络连接后重试。', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}

async function handleNavigate(request) {
  try {
    // 导航始终优先走网络：保证拿到的 HTML 指向最新版本资源
    return await fetch(request)
  } catch {
    return offlineResponse()
  }
}

// 只处理白名单内的构建产物：以路径作为缓存键，天然排除查询参数差异
async function handleStatic(request, pathname) {
  const cache = await caches.open(STATIC_CACHE)
  // ignoreVary：避免因为响应头差异导致离线时静态资源命中失败
  const cached = await cache.match(pathname, { ignoreVary: true })
  if (cached) return cached
  try {
    const response = await fetch(request)
    // 只缓存同源、成功、非重定向的静态响应
    if (response.ok && response.type === 'basic' && !response.redirected) {
      await cache.put(pathname, response.clone())
    }
    return response
  } catch {
    return new Response('', { status: 504, statusText: 'Gateway Timeout' })
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  // 1) 写请求一律放行，不拦截、不缓存
  if (request.method !== 'GET') return
  // 2) 认证请求一律放行
  if (request.headers.has('authorization')) return

  let url
  try {
    url = new URL(request.url)
  } catch {
    return
  }
  // 3) 跨域（含 Supabase 域名）一律放行
  if (url.origin !== self.location.origin) return
  // 4) 后端接口路径一律放行
  if (isExcludedPath(url.pathname)) return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigate(request))
    return
  }
  // 5) 白名单之外的请求一律不拦截：交给浏览器按正常网络策略处理，绝不写入缓存
  if (!isPrecachedAsset(url)) return
  event.respondWith(handleStatic(request, url.pathname))
})