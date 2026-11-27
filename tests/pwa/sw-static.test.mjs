// Service Worker 静态校验：预缓存清单与「绝不缓存用户数据」的边界代码（3.2-B）
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeChecker } from './lib/cdp.mjs'

const checker = makeChecker()
const check = checker.check
const sw = readFileSync(resolve('dist/sw.js'), 'utf8')

check('dist/sw.js 已生成', sw.length > 2000, `${sw.length} B`)
check('版本占位符已替换', !sw.includes('__PRH_SW_VERSION__') && /const SW_VERSION = '[0-9a-f]{12}'/.test(sw), (sw.match(/SW_VERSION = '([^']+)'/) ?? [])[1])
check('预缓存占位符已替换', !sw.includes('__PRH_PRECACHE__'))

const precache = JSON.parse((sw.match(/const PRECACHE_URLS = (\[[^\]]*\])/s) ?? [null, 'null'])[1])
check('预缓存清单可解析', Array.isArray(precache), `${precache.length} 项`)
check('预缓存包含 index.html', precache.includes('/index.html'))
check('预缓存包含离线页', precache.includes('/offline.html'))
check('预缓存包含 manifest', precache.includes('/manifest.webmanifest'))
check('预缓存包含打包 JS', precache.some((url) => /^\/assets\/.*\.js$/.test(url)), precache.filter((u) => u.endsWith('.js')).join(','))
check('预缓存包含打包 CSS', precache.some((url) => /^\/assets\/.*\.css$/.test(url)), precache.filter((u) => u.endsWith('.css')).join(','))
check('预缓存包含 192/512 图标', precache.includes('/icons/icon-192.png') && precache.includes('/icons/icon-512.png'))
check('预缓存不包含 sw.js 自身', !precache.includes('/sw.js'))
check(
  '预缓存不含任何接口/数据路径',
  !precache.some((url) => /^\/(rest|auth|storage|functions|realtime|api)\//.test(url) || url.endsWith('.json')),
  precache.join(' '),
)

// 边界守卫
check('写请求直接放行（不拦截非 GET）', /request\.method !== 'GET'\)\s*return/.test(sw))
check('认证请求直接放行', /request\.headers\.has\('authorization'\)\)\s*return/.test(sw))
check('跨域请求直接放行', /url\.origin !== self\.location\.origin\)\s*return/.test(sw))
check(
  '排除 Supabase 五类接口路径',
  ['/rest/v1', '/auth/v1', '/storage/v1', '/functions/v1', '/realtime/v1'].every((prefix) => sw.includes(`'${prefix}'`)),
)
check('排除路径判断基于前缀', /pathname\.startsWith\(prefix \+ '\/'\)/.test(sw))
check('离线导航回落到离线页', /if \(offline\) return offline/.test(sw) && /OFFLINE_URL = '\/offline\.html'/.test(sw))
check('安装阶段不自动 skipWaiting', (sw.match(/skipWaiting/g) ?? []).length === 1, String((sw.match(/skipWaiting/g) ?? []).length))
check('激活指令仅来自页面消息', /event\.data\.type === 'PRH_SKIP_WAITING'/.test(sw))
check('激活时清理旧版本缓存', /key\.startsWith\(CACHE_PREFIX\) && key !== STATIC_CACHE/.test(sw) && /caches\.delete\(key\)/.test(sw))
check('静态资源只缓存同源成功响应', /response\.ok && response\.type === 'basic' && !response\.redirected/.test(sw))
check('未出现任何 localStorage / token 处理', !/localStorage|sessionStorage|access_token|refresh_token/i.test(sw))

// ---- 严格白名单（3.2-B1） ----
check('存在构建产物白名单集合', /const PRECACHE_PATHS = new Set\(PRECACHE_URLS\)/.test(sw))
check('白名单判定拒绝查询参数', /if \(url\.search\) return false/.test(sw) && /PRECACHE_PATHS\.has\(url\.pathname\)/.test(sw))
check(
  '非白名单请求直接交给浏览器、不拦截',
  /if \(!isPrecachedAsset\(url\)\) return/.test(sw),
)
check(
  '缓存写入前必须经过白名单判定',
  sw.indexOf('if (!isPrecachedAsset(url)) return') < sw.indexOf('handleStatic(request, url.pathname)'),
)
check('静态处理按路径作为缓存键', /handleStatic\(request, pathname\)/.test(sw) && /cache\.match\(pathname, \{ ignoreVary: true \}\)/.test(sw))
check('缓存写入使用路径键而非原始请求', /cache\.put\(pathname, response\.clone\(\)\)/.test(sw) && !/cache\.put\(request,/.test(sw))

// 模板与产物一致
const template = readFileSync(resolve('scripts/pwa/sw-template.js'), 'utf8')
check('模板保留占位符', template.includes('__PRH_SW_VERSION__') && template.includes('__PRH_PRECACHE__'))

const { failed } = checker.summary()
process.exit(failed === 0 ? 0 : 1)