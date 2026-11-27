// PRH 3.2 设计规范量化校验（CDP 驱动）：把「轻量、精致」落成可验证的数字
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const CDP = process.env.VISUAL_CDP ?? 'http://127.0.0.1:9222'
const APP = process.env.VISUAL_APP ?? 'http://127.0.0.1:5174/'
const OUT = resolve(process.env.VISUAL_OUT ?? 'artifacts/visual', 'design-spec.json')
mkdirSync(dirname(OUT), { recursive: true })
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

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

await send('Runtime.enable')
await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 1,
  mobile: true,
})
await send('Page.navigate', { url: APP })
await sleep(900)
// 固定从浅色起点开始，避免上一次运行残留的深色偏好污染令牌断言
await evaluate(`window.localStorage.setItem('prh:theme:v1', 'light')`)
await send('Page.reload')
await sleep(900)
await evaluate(`(() => { const el = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '以演示模式浏览'); if (el) el.click(); return true })()`)
await sleep(900)

const nav = (label) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll('nav[aria-label="底部导航"] button')].find((b) => b.textContent.includes(${JSON.stringify(label)}));
    if (!el) return false; el.click(); return true;
  })()`)

const home = await evaluate(`(() => {
  const cs = (el) => el ? getComputedStyle(el) : null;
  const h1 = document.querySelector('main h1');
  const main = document.querySelector('main');
  const strip = main.querySelector('.grid.grid-cols-4');
  const header = document.querySelector('header');
  return {
    titleSize: h1 ? parseFloat(cs(h1).fontSize) : null,
    mainPaddingX: main ? parseFloat(cs(main).paddingLeft) : null,
    stripRadius: strip ? cs(strip).borderTopLeftRadius : null,
    headerHeight: header ? Math.round(header.getBoundingClientRect().height) : null,
    bodySize: parseFloat(cs(document.body).fontSize),
    // 这段字符串是要注入浏览器执行的源码：正则里的空白类必须写成双反斜杠形式，
    // 否则模板字符串会把「反斜杠 + s」吃成普通字母 s，注入后只会压缩字母 s。lint 提示正确，不是误报。
    brandText: header?.innerText.replace(/\\s+/g, ' ').trim() ?? '',
    shadow: strip ? cs(strip).boxShadow : null,
  };
})()`)
check('页面标题 20–22px', home.titleSize >= 20 && home.titleSize <= 22, `${home.titleSize}px`)
check('页面左右内边距 16px', home.mainPaddingX === 16, `${home.mainPaddingX}px`)
check('统计条使用 12px 圆角', home.stripRadius === '12px', String(home.stripRadius))
check('手机顶栏高度 56px', home.headerHeight === 56, `${home.headerHeight}px`)
check('顶栏品牌为 PRH + 个人资源中心', home.brandText.includes('PRH') && home.brandText.includes('个人资源中心'), home.brandText)

await nav('资源')
await sleep(400)
const resources = await evaluate(`(() => {
  const row = document.querySelector('[data-resource-id]');
  const title = row?.querySelector('span span');
  const meta = row?.querySelectorAll('span span')[1];
  const cs = (el) => el ? getComputedStyle(el) : null;
  return {
    rowHeight: row ? Math.round(row.getBoundingClientRect().height) : null,
    titleSize: title ? parseFloat(cs(title).fontSize) : null,
    metaSize: meta ? parseFloat(cs(meta).fontSize) : null,
    containerRadius: row ? getComputedStyle(row.closest('ul')).borderTopLeftRadius : null,
    starSize: (() => {
      const btn = row?.querySelector('button[aria-pressed]');
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    })(),
  };
})()`)
check('资源标题 15–16px', resources.titleSize >= 15 && resources.titleSize <= 16, `${resources.titleSize}px`)
check('辅助文字 12–13px', resources.metaSize >= 12 && resources.metaSize <= 13, `${resources.metaSize}px`)
check('列表容器 12px 圆角', resources.containerRadius === '12px', String(resources.containerRadius))
check('列表行高 ≥ 52px', resources.rowHeight >= 52, `${resources.rowHeight}px`)
check('星标触控目标 ≥ 44px', resources.starSize && resources.starSize.w >= 44 && resources.starSize.h >= 44, JSON.stringify(resources.starSize))

const palette = await evaluate(`(() => {
  const cs = getComputedStyle(document.documentElement);
  const read = (name) => cs.getPropertyValue(name).trim();
  return {
    theme: document.documentElement.getAttribute('data-theme'),
    bg: read('--prh-bg'),
    surface: read('--prh-surface'),
    primary: read('--prh-primary'),
    radiusCard: read('--radius-card'),
    shadowCard: read('--prh-shadow-card'),
  };
})()`)
check('浅色底与科技蓝令牌保持 3.1 基线', palette.bg === '#f5f7fa' && palette.primary === '#3d5cc9', JSON.stringify(palette))
check('卡片圆角令牌 10–12px', parseFloat(palette.radiusCard) >= 10 && parseFloat(palette.radiusCard) <= 12, palette.radiusCard)
check('卡片阴影为极轻分层（alpha ≤ 0.06）', /0\.0[0-6]/.test(palette.shadowCard), palette.shadowCard)

await evaluate(`window.localStorage.setItem('prh:theme:v1', 'dark')`)
await send('Page.reload')
await sleep(900)
await evaluate(`(() => { const el = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '以演示模式浏览'); if (el) el.click(); return true })()`)
await sleep(700)
const dark = await evaluate(`(() => {
  const cs = getComputedStyle(document.documentElement);
  return { bg: cs.getPropertyValue('--prh-bg').trim(), accent: cs.getPropertyValue('--prh-accent').trim() };
})()`)
check('深色主题令牌一致', dark.bg === '#111827' && dark.accent === '#9bb0f7', JSON.stringify(dark))

const failed = results.filter((r) => !r.ok)
writeFileSync(OUT, JSON.stringify({ results, failedCount: failed.length }, null, 2), 'utf8')
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
console.log('写出设计规范证据:', OUT)
ws.close()
process.exit(failed.length === 0 ? 0 : 1)
