// PRH PWA 图标生成：沿用 3.1 的临时「小海豹团子」图形，只做尺寸与 maskable 安全区适配
// 用法：node scripts/pwa/gen-icons.mjs（需要 Chrome 以 --remote-debugging-port=9222 运行）
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const CDP = process.env.VISUAL_CDP ?? 'http://127.0.0.1:9222'
const OUT = resolve('public/icons')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 与 public/favicon.svg 完全同源的临时图形（未重新设计品牌）
const SEAL = `
  <ellipse cx="32" cy="38" rx="17" ry="15.5" fill="#FFFFFF" />
  <ellipse cx="32" cy="27.5" rx="13" ry="11.5" fill="#FFFFFF" />
  <ellipse cx="15.8" cy="43.6" rx="3.4" ry="5.4" fill="#FFFFFF" transform="rotate(-18 15.8 43.6)" />
  <ellipse cx="48.2" cy="43.6" rx="3.4" ry="5.4" fill="#FFFFFF" transform="rotate(18 48.2 43.6)" />
  <ellipse cx="26" cy="27" rx="2.3" ry="2.7" fill="#202938" />
  <ellipse cx="38" cy="27" rx="2.3" ry="2.7" fill="#202938" />
  <ellipse cx="32" cy="33.4" rx="2.5" ry="1.8" fill="#202938" />
  <path d="M32 35.4v1.9M32 37.3c-.95 1.1-2.3 1.25-3.2.55M32 37.3c.95 1.1 2.3 1.25 3.2.55"
        fill="none" stroke="#202938" stroke-width="1.4" stroke-linecap="round" />
  <path d="M51.4 8.6l1.36 2.94 3.14 0.44-2.3 2.22 0.57 3.16-2.77-1.53-2.78 1.53 0.56-3.16-2.3-2.22 3.15-0.44L51.4 8.6Z" fill="#FBBF24" />
`

// any（普通图标）：圆角方形底，保留透明圆角
const iconSvg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <rect x="2" y="2" width="60" height="60" rx="17" fill="#5275E5" />
  <rect x="2" y="2" width="60" height="60" rx="17" fill="#3D5CC9" opacity="0.35" />
  ${SEAL}
</svg>`

// maskable：满幅底色 + 图形收进中心 78% 安全区
const maskableSvg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <rect x="0" y="0" width="64" height="64" fill="#3D5CC9" />
  <rect x="0" y="0" width="64" height="64" fill="#5275E5" opacity="0.28" />
  <g transform="translate(32 32) scale(0.78) translate(-32 -32)">${SEAL}</g>
</svg>`

const targets = [
  { file: 'icon-192.png', size: 192, svg: iconSvg },
  { file: 'icon-512.png', size: 512, svg: iconSvg },
  { file: 'icon-192-maskable.png', size: 192, svg: maskableSvg },
  { file: 'icon-512-maskable.png', size: 512, svg: maskableSvg },
  { file: 'apple-touch-icon.png', size: 180, svg: iconSvg },
  { file: 'favicon-32.png', size: 32, svg: iconSvg },
]

const list = await (await fetch(`${CDP}/json/list`)).json()
const page = list.find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let seq = 0
const pending = new Map()
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id)
    pending.delete(m.id)
    if (m.error) p.reject(new Error(JSON.stringify(m.error)))
    else p.resolve(m.result)
  }
}
const send = (method, params = {}) => {
  const id = ++seq
  return new Promise((resolveFn, reject) => {
    pending.set(id, { resolve: resolveFn, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

await send('Runtime.enable')
await send('Page.enable')
for (const target of targets) {
  await send('Emulation.setDeviceMetricsOverride', {
    width: target.size,
    height: target.size,
    deviceScaleFactor: 1,
    mobile: false,
  })
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(target.svg(target.size)).toString('base64')}`
  await send('Page.navigate', { url: dataUrl })
  await sleep(250)
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
    clip: { x: 0, y: 0, width: target.size, height: target.size, scale: 1 },
  })
  const buffer = Buffer.from(shot.data, 'base64')
  writeFileSync(join(OUT, target.file), buffer)
  console.log(`SAVED icons/${target.file}  ${target.size}x${target.size}  ${buffer.length} B`)
}
ws.close()