// 3.2-A 细节修正：只截 360/390 × 浅色/深色 的添加资源弹窗（视口截图，不含整页长图）
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const CDP = process.env.VISUAL_CDP ?? 'http://127.0.0.1:9222'
const APP = process.env.VISUAL_APP ?? 'http://127.0.0.1:5174/'
const OUT = resolve(process.env.VISUAL_OUT ?? 'artifacts/visual', 'screenshots')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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
  return new Promise((resolve_, reject) => {
    pending.set(id, { resolve: resolve_, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval error')
  return r.result.value
}
const waitFor = async (expr, timeout = 8000) => {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await evaluate(expr)) return true
    await sleep(120)
  }
  return false
}

await send('Runtime.enable')
await send('Page.enable')

const shots = []
for (const theme of ['light', 'dark']) {
  for (const vp of [
    { width: 360, height: 780 },
    { width: 390, height: 844 },
  ]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await send('Page.navigate', { url: APP })
    await sleep(900)
    await evaluate(`window.localStorage.setItem('prh:theme:v1', ${JSON.stringify(theme)})`)
    await send('Page.reload')
    await sleep(900)
    await evaluate(`(() => {
      const el = [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.textContent.trim() === '以演示模式浏览');
      if (el) el.click();
      return true;
    })()`)
    await waitFor(`document.body.innerText.includes('欢迎回到 PRH')`)
    await sleep(250)

    await evaluate(`(() => {
      const el = [...document.querySelectorAll('button[aria-label="添加资源"]')].find((b) => b.offsetParent !== null);
      if (!el) return false;
      el.click();
      return true;
    })()`)
    const opened = await waitFor(`Boolean(document.querySelector('[role=dialog]'))`, 5000)
    if (!opened) throw new Error(`弹窗未打开：${vp.width}/${theme}`)
    await sleep(400)

    const geometry = await evaluate(`(() => {
      const dialog = document.querySelector('[role=dialog]');
      const grid = document.querySelector('#add-resource-form > fieldset > div');
      const rect = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) };
      };
      return {
        dialog: { w: Math.round(dialog.getBoundingClientRect().width), radius: getComputedStyle(dialog).borderTopLeftRadius },
        grid: Math.round(grid.getBoundingClientRect().width),
        type: rect('#resource-type'),
        category: rect('#resource-category'),
        titleField: rect('#resource-title'),
        overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      };
    })()`)

    const shot = await send('Page.captureScreenshot', { format: 'png' })
    const name = `prh-${vp.width}-${theme}-modal`
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(shot.data, 'base64'))
    const resolvedTheme = await evaluate(`document.documentElement.getAttribute('data-theme')`)
    if (resolvedTheme !== theme) throw new Error(`主题未生效：${vp.width} 期望 ${theme} 实际 ${resolvedTheme}`)
    shots.push({ name, width: vp.width, theme, ...geometry })
    console.log(
      `SAVED ${name}.png  ${vp.width}x${vp.height}  titleField=${geometry.titleField.w}/${geometry.grid}  type=${geometry.type.w}@${geometry.type.top}  category=${geometry.category.w}@${geometry.category.top}  overflow=${geometry.overflow}  radius=${geometry.dialog.radius}`,
    )

    await evaluate(`(() => {
      const el = [...document.querySelectorAll('button[aria-label="关闭弹窗"]')].find((b) => b.offsetParent !== null);
      if (el) el.click();
      return true;
    })()`)
    await sleep(250)
  }
}

const bad = shots.filter((s) => s.overflow > 0)
writeFileSync(join(OUT, '..', 'modal-shots.json'), JSON.stringify({ shots, overflowCount: bad.length }, null, 2), 'utf8')
console.log(bad.length === 0 ? '\n4 张弹窗截图完成，无横向溢出' : '\n存在横向溢出：' + bad.map((b) => b.name).join(','))
ws.close()
process.exit(bad.length === 0 ? 0 : 1)