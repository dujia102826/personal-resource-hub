// 真实 React 应用的截图脚本（通过 Chrome CDP 驱动，不使用 HTML 原型）
// 输出：artifacts/visual/screenshots/*.png（可用 VISUAL_OUT 覆盖）
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const CDP = process.env.VISUAL_CDP ?? 'http://127.0.0.1:9222'
const APP = process.env.VISUAL_APP ?? 'http://127.0.0.1:5174/'
const OUT = process.env.VISUAL_OUT
  ? resolve(process.env.VISUAL_OUT)
  : resolve(process.cwd(), 'artifacts/visual/screenshots')
mkdirSync(OUT, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const list = await (await fetch(`${CDP}/json/list`)).json()
let page = list.find((t) => t.type === 'page')
if (!page) {
  await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })
  await sleep(400)
  page = (await (await fetch(`${CDP}/json/list`)).json()).find((t) => t.type === 'page')
}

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
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval error')
  return r.result.value
}

await send('Runtime.enable')
await send('Page.enable')

async function waitFor(check, timeout = 8000, label = 'condition') {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await evaluate(check)) return true
    await sleep(120)
  }
  throw new Error('timeout waiting for ' + label)
}

// 进入演示模式（AppRoot 的演示入口按钮）
async function enterDemo() {
  const clicked = await evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find(
      (b) => b.offsetParent !== null && b.textContent.trim() === '以演示模式浏览',
    );
    if (!el) return false;
    el.click();
    return true;
  })()`)
  if (!clicked) throw new Error('演示模式按钮未找到（可能已在演示模式）')
  await waitFor(
    `Boolean(document.querySelector('h1')) && document.body.innerText.includes('欢迎回到 PRH')`,
    10000,
    'dashboard',
  )
  await sleep(300)
}

async function setTheme(theme) {
  await evaluate(`window.localStorage.setItem('prh:theme:v1', ${JSON.stringify(theme)})`)
  await send('Page.reload', { ignoreCache: false })
  await sleep(900)
  await enterDemo()
  const resolved = await evaluate(`document.documentElement.getAttribute('data-theme')`)
  if (resolved !== theme) throw new Error(`主题未生效：期望 ${theme}，实际 ${resolved}`)
}

async function goPage(label) {
  const ok = await evaluate(`(() => {
    const label = ${JSON.stringify(label)};
    const el = [...document.querySelectorAll('nav[aria-label="底部导航"] button, nav[aria-label="主导航"] button')].find(
      (b) => b.offsetParent !== null && b.textContent.trim().startsWith(label),
    );
    if (!el) return false;
    el.click();
    return true;
  })()`)
  if (!ok) throw new Error('导航按钮未找到: ' + label)
  await sleep(450)
}

async function openAddDialog() {
  const ok = await evaluate(`(() => {
    const byLabel = [...document.querySelectorAll('button[aria-label="添加资源"]')].find(
      (b) => b.offsetParent !== null,
    );
    const byText = [...document.querySelectorAll('button')].find(
      (b) => b.offsetParent !== null && b.textContent.trim() === '添加资源',
    );
    const el = byLabel ?? byText;
    if (!el) return false;
    el.click();
    return true;
  })()`)
  if (!ok) throw new Error('添加资源入口未找到')
  await waitFor(`Boolean(document.querySelector('[role=dialog]'))`, 5000, 'add dialog')
  await sleep(350)
}

async function closeDialog() {
  await evaluate(`(() => {
    const el = [...document.querySelectorAll('button[aria-label="关闭弹窗"]')].find(
      (b) => b.offsetParent !== null,
    );
    if (el) el.click();
    return true;
  })()`)
  await sleep(350)
}

async function shoot(name, width, height) {
  const scrollHeight = await evaluate(
    'Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight))',
  )
  const fullHeight = Math.min(Math.max(scrollHeight, height), 2600)
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: fullHeight, scale: 1 },
  })
  const path = join(OUT, `${name}.png`)
  writeFileSync(path, Buffer.from(shot.data, 'base64'))
  const overhang = await evaluate(
    'Math.max(0, document.documentElement.scrollWidth - window.innerWidth)',
  )
  console.log(`SAVED ${name}.png  ${width}x${fullHeight}  horizontalOverflow=${overhang}`)
  return { path, overhang }
}

const viewports = [
  { name: '360', width: 360, height: 780, mobile: true },
  { name: '390', width: 390, height: 844, mobile: true },
  { name: '768', width: 768, height: 1024, mobile: true },
  { name: '1440', width: 1440, height: 900, mobile: false },
]

const PAGES = [
  { label: '首页', slug: '' },
  { label: '资源', slug: 'resources' },
  { label: '分类', slug: 'categories' },
  { label: '收藏', slug: 'favorites' },
  { label: '我的', slug: 'settings' },
]

const results = []

for (const theme of ['light', 'dark']) {
  await send('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 780,
    deviceScaleFactor: 1,
    mobile: true,
  })
  await send('Page.navigate', { url: APP })
  await sleep(1200)
  await setTheme(theme)

  for (const vp of viewports) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: 1,
      mobile: vp.mobile,
    })
    await sleep(400)

    // 五个主页面逐个截图（首页保持旧文件名，便于对照 3.1 截图）
    for (const page of PAGES) {
      await goPage(page.label)
      await sleep(250)
      const name = page.slug
        ? `prh-${vp.name}-${theme}-${page.slug}`
        : `prh-${vp.name}-${theme}`
      const r = await shoot(name, vp.width, vp.height)
      results.push({ name, ...r })
    }

    // 添加资源弹窗（压缩后的表单布局）
    await goPage('首页')
    await openAddDialog()
    const modal = await shoot(`prh-${vp.name}-${theme}-modal`, vp.width, vp.height)
    results.push({ name: `prh-${vp.name}-${theme}-modal`, ...modal })
    await closeDialog()
    await goPage('首页')
  }
}

console.log('\n--- summary ---')
for (const r of results) console.log(`${r.name}: overflow=${r.overhang}`)
const bad = results.filter((r) => r.overhang > 0)
console.log(bad.length === 0 ? 'ALL NO HORIZONTAL OVERFLOW' : 'OVERFLOW DETECTED: ' + bad.map((b) => b.name).join(','))
ws.close()
