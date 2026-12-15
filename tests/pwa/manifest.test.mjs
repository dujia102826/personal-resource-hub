// Manifest 与图标静态校验（3.2-B）
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { makeChecker } from './lib/cdp.mjs'

const dist = resolve('dist')
const checker = makeChecker()
const check = checker.check

function parseManifest() {
  return JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8'))
}

// 读 PNG 的 IHDR 尺寸，确认真实像素而不是只看文件名
function pngSize(file) {
  const buffer = readFileSync(file)
  const signature = buffer.subarray(0, 8).toString('hex')
  if (signature !== '89504e470d0a1a0a') return null
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

const manifest = parseManifest()

check('manifest 存在且为合法 JSON', Boolean(manifest.name), manifest.name)
check(
  '应用名称包含 PRH 与 Personal Resource Hub',
  manifest.name.includes('PRH') && manifest.name.includes('Personal Resource Hub'),
  manifest.name,
)
check('short_name 为 PRH', manifest.short_name === 'PRH', manifest.short_name)
check('display 为 standalone（独立窗口）', manifest.display === 'standalone', manifest.display)
check('start_url 与 scope 为根路径', manifest.start_url === '/' && manifest.scope === '/', `${manifest.start_url} / ${manifest.scope}`)
check('语言为 zh-CN', manifest.lang === 'zh-CN', manifest.lang)
check(
  '主题色与背景色为浅色基底',
  manifest.theme_color.toUpperCase() === '#F5F6FB' && manifest.background_color.toUpperCase() === '#F5F6FB',
  `${manifest.theme_color} / ${manifest.background_color}`,
)

const icons = manifest.icons ?? []
const bySize = (size, purpose) =>
  icons.filter((icon) => icon.sizes === size && (icon.purpose ?? 'any').includes(purpose))

for (const size of ['192x192', '512x512']) {
  const matches = bySize(size, 'any')
  check(`存在 ${size} 普通图标`, matches.length > 0, JSON.stringify(matches.map((i) => i.src)))
  for (const icon of matches) {
    const file = join(dist, icon.src)
    const dimension = existsSync(file) ? pngSize(file) : null
    const [w, h] = size.split('x').map(Number)
    check(
      `${icon.src} 实际像素为 ${size}`,
      Boolean(dimension) && dimension.width === w && dimension.height === h,
      JSON.stringify(dimension),
    )
  }
}

const maskables = icons.filter((icon) => (icon.purpose ?? '').includes('maskable'))
check('存在 maskable 图标（≥192）', maskables.length >= 1, JSON.stringify(maskables.map((i) => i.src)))
for (const icon of maskables) {
  const file = join(dist, icon.src)
  const dimension = existsSync(file) ? pngSize(file) : null
  check(
    `maskable ${icon.src} 为正方形且 ≥192`,
    Boolean(dimension) && dimension.width === dimension.height && dimension.width >= 192,
    JSON.stringify(dimension),
  )
}

const html = readFileSync(join(dist, 'index.html'), 'utf8')
check('index.html 关联 manifest', /rel="manifest"\s+href="\/manifest\.webmanifest"/.test(html))
check('index.html 提供 apple-touch-icon', /rel="apple-touch-icon"/.test(html))
check(
  'index.html 声明 mobile-web-app-capable',
  /name="mobile-web-app-capable"\s+content="yes"/.test(html),
)
check('index.html 保留 theme-color', /name="theme-color"/.test(html))

const offline = readFileSync(join(dist, 'offline.html'), 'utf8')
check('离线页存在且提示网络不可用', offline.includes('网络不可用'))
check('离线页说明不支持离线写操作', offline.includes('不支持离线创建、修改、删除'))
check('离线页区分「已打开页面」与「刷新/重开」', offline.includes('已经打开的页面') && offline.includes('刷新或重新打开'))
check('离线页声明自身只是基础提示页', offline.includes('不是完整的离线应用'))
check('离线页说明不会自动同步', offline.includes('也不会自动同步'))
check('离线页自带重新加载入口', offline.includes('location.reload()'))
check('离线页列出安全区适配', offline.includes('env(safe-area-inset-bottom)'))

const { failed } = checker.summary()
process.exit(failed === 0 ? 0 : 1)
