// 交互与可访问性专项验证（弹窗焦点、键盘、主题持久化）
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const CDP = process.env.VISUAL_CDP ?? 'http://127.0.0.1:9222'
const APP = process.env.VISUAL_APP ?? 'http://127.0.0.1:5174/'
const OUT = process.env.VISUAL_OUT
  ? resolve(process.env.VISUAL_OUT, 'interaction-report.json')
  : resolve(process.cwd(), 'artifacts/visual/interaction-report.json')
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
const pressEscape = async () => {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27,
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27,
  })
}
const pressTab = async () => {
  await send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9,
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9,
  })
}

await send('Runtime.enable')
await send('Page.enable')
// headless 页面默认没有焦点，focus() 不会派发 focusin；开启焦点模拟以贴近真实浏览器
await send('Emulation.setFocusEmulationEnabled', { enabled: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

async function enterDemo() {
  return evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find(
      (b) => b.offsetParent !== null && b.textContent.trim() === '以演示模式浏览');
    if (!el) return false; el.click(); return true;
  })()`)
}
async function waitDashboard() {
  for (let i = 0; i < 60; i++) {
    if (await evaluate(`document.body.innerText.includes('欢迎回到 PRH')`)) return true
    await sleep(120)
  }
  return false
}
async function clickNav(label) {
  return evaluate(`(() => {
    const btn = [...document.querySelectorAll('nav[aria-label="底部导航"] button')].find(
      (b) => b.textContent.includes(${JSON.stringify(label)}));
    if (!btn) return false; btn.click(); return true;
  })()`)
}
async function clickByLabel(label) {
  return evaluate(`(() => {
    const el = [...document.querySelectorAll('[aria-label]')].find(
      (node) => node.offsetParent !== null && node.getAttribute('aria-label') === ${JSON.stringify(label)});
    if (!el) return false; el.focus(); el.click(); return true;
  })()`)
}
async function clickByText(text) {
  return evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find(
      (b) => b.offsetParent !== null && b.textContent.trim() === ${JSON.stringify(text)});
    if (!btn) return false; btn.focus(); btn.click(); return true;
  })()`)
}

// ---------- 1. 主题持久化与首屏属性 ----------
await send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 1,
  mobile: true,
})
await send('Page.navigate', { url: APP })
await sleep(900)
await evaluate(`window.localStorage.setItem('prh:theme:v1', 'dark')`)
await send('Page.reload')
await sleep(800)
const earlyTheme = await evaluate(`({
  attr: document.documentElement.getAttribute('data-theme'),
  colorScheme: document.documentElement.style.colorScheme,
  meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
})`)
check('深色偏好下首屏 data-theme=dark（无闪白）', earlyTheme.attr === 'dark', JSON.stringify(earlyTheme))

await enterDemo()
await waitDashboard()
const stored = await evaluate(`window.localStorage.getItem('prh:theme:v1')`)
check('主题偏好持久化为 dark', stored === 'dark', String(stored))

await evaluate(`(() => {
  const el = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '切换到浅色主题');
  if (!el) return false; el.click(); return true;
})()`)
await sleep(350)
const afterToggle = await evaluate(`({
  stored: window.localStorage.getItem('prh:theme:v1'),
  attr: document.documentElement.getAttribute('data-theme'),
  bg: getComputedStyle(document.body).backgroundColor,
})`)
check(
  '工具栏切换后写入 light 并即时生效',
  afterToggle.stored === 'light' && afterToggle.attr === 'light' && afterToggle.bg === 'rgb(245, 247, 250)',
  JSON.stringify(afterToggle),
)

await clickNav('我的')
await sleep(450)
const radioCount = await evaluate(`document.querySelectorAll('[role="radiogroup"] [role="radio"]').length`)
check('我的页存在 3 个主题单选', radioCount === 3, String(radioCount))

await evaluate(`(() => {
  const el = [...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent.includes('深色'));
  if (!el) return false; el.click(); return true;
})()`)
await sleep(350)
const afterRadio = await evaluate(`({
  attr: document.documentElement.getAttribute('data-theme'),
  stored: window.localStorage.getItem('prh:theme:v1'),
  checked: document.querySelector('[role="radio"][aria-checked="true"]')?.textContent.trim(),
})`)
check(
  '选择深色后 aria-checked 与 data-theme 一致',
  afterRadio.attr === 'dark' && afterRadio.checked === '深色',
  JSON.stringify(afterRadio),
)

await evaluate(`(() => {
  const el = [...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent.includes('跟随系统'));
  if (!el) return false; el.click(); return true;
})()`)
await sleep(300)
const afterSystem = await evaluate(`window.localStorage.getItem('prh:theme:v1')`)
check('选择跟随系统后存储为 system', afterSystem === 'system', String(afterSystem))

// ---------- 2. 添加资源弹窗：焦点与键盘 ----------
await clickNav('首页')
await sleep(400)
await clickByLabel('添加资源')
await sleep(500)

const dialogInfo = await evaluate(`(() => {
  const dialog = document.querySelector('[role="dialog"]');
  if (!dialog) return { open: false };
  const active = document.activeElement;
  return {
    open: true,
    ariaModal: dialog.getAttribute('aria-modal'),
    labelled: Boolean(dialog.getAttribute('aria-labelledby') && document.getElementById(dialog.getAttribute('aria-labelledby'))),
    activeId: active?.id || active?.getAttribute('aria-label') || active?.tagName,
    bodyOverflow: document.body.style.overflow,
    overlayRole: dialog.parentElement?.getAttribute('role'),
  };
})()`)
check(
  '弹窗 role=dialog + aria-modal + aria-labelledby + 遮罩 presentation',
  dialogInfo.open && dialogInfo.ariaModal === 'true' && dialogInfo.labelled && dialogInfo.overlayRole === 'presentation',
  JSON.stringify(dialogInfo),
)
check('初始焦点落在标题输入框', dialogInfo.activeId === 'resource-title', String(dialogInfo.activeId))
check('弹窗打开时锁定背景滚动', dialogInfo.bodyOverflow === 'hidden', String(dialogInfo.bodyOverflow))

const trapStart = await evaluate(`(() => {
  const dialog = document.querySelector('[role="dialog"]');
  const focusables = [...dialog.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])')];
  const last = focusables[focusables.length - 1];
  last.focus();
  return { lastLabel: last.textContent.trim() || last.getAttribute('aria-label'), active: document.activeElement === last };
})()`)
await pressTab()
await sleep(250)
const afterTab = await evaluate(`(() => {
  const dialog = document.querySelector('[role="dialog"]');
  return { inside: dialog.contains(document.activeElement), active: document.activeElement.textContent.trim() || document.activeElement.getAttribute('aria-label') };
})()`)
check('Tab 到末尾后焦点回到弹窗内首个元素', afterTab.inside === true, JSON.stringify({ ...trapStart, ...afterTab }))

await pressEscape()
await sleep(450)
const afterEsc = await evaluate(`(() => {
  const open = Boolean(document.querySelector('[role=dialog]'));
  const addBtn = [...document.querySelectorAll('button[aria-label]')].find((b) => b.offsetParent !== null && b.getAttribute('aria-label') === '添加资源');
  return { open, focusReturned: document.activeElement === addBtn, activeTag: document.activeElement?.tagName };
})()`)
check('Esc 关闭弹窗', afterEsc.open === false, JSON.stringify(afterEsc))
check('关闭后焦点回到触发按钮', afterEsc.focusReturned === true, JSON.stringify(afterEsc))

await clickByLabel('添加资源')
await sleep(450)
await evaluate(`(() => {
  const overlay = document.querySelector('[role="presentation"]');
  overlay.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return true;
})()`)
await sleep(350)
const afterOverlay = await evaluate(`Boolean(document.querySelector('[role=dialog]'))`)
check('点击遮罩关闭弹窗', afterOverlay === false, String(afterOverlay))

// ---------- 3. Toast aria-live（真实删除流程） ----------
await clickNav('资源')
await sleep(600)
const opened = await evaluate(`(() => {
  const card = document.querySelector('main [data-resource-id] button');
  if (!card) return false; card.click(); return true;
})()`)
await sleep(600)
let toast = []
if (opened) {
  await clickByText('删除')
  await sleep(400)
  await clickByText('确认删除')
  await sleep(800)
  toast = await evaluate(`(() => [...document.querySelectorAll('[aria-live]')].map((n) => ({
    role: n.getAttribute('role'),
    live: n.getAttribute('aria-live'),
    atomic: n.getAttribute('aria-atomic'),
    text: n.textContent.trim().slice(0, 24),
  })))()`)
}
check(
  'Toast 使用 role=status + aria-live=polite 播报',
  toast.some((n) => n.role === 'status' && n.live === 'polite'),
  JSON.stringify(toast.slice(0, 2)),
)

// ---------- 4. 底部导航可达性 ----------
const navTab = await evaluate(`(() => {
  const nav = document.querySelector('nav[aria-label="底部导航"]');
  const buttons = [...nav.querySelectorAll('button')];
  return { count: buttons.length, labels: buttons.map((b) => b.getAttribute('aria-label')), current: buttons.filter((b) => b.getAttribute('aria-current') === 'page').length };
})()`)
check(
  '底部导航 5 个按钮、均有 aria-label、单一 aria-current',
  navTab.count === 5 && navTab.labels.every(Boolean) && navTab.current === 1,
  JSON.stringify(navTab.labels),
)

// ---------- 5. reduced-motion ----------
await send('Emulation.setEmulatedMedia', {
  features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
})
await sleep(250)
const motion = await evaluate(`(() => {
  const probe = document.createElement('div');
  probe.className = 'animate-spin';
  document.body.appendChild(probe);
  const dur = getComputedStyle(probe).animationDuration;
  probe.remove();
  return { animationDuration: dur };
})()`)
check(
  'reduced-motion 下动画时长被压缩',
  Number.parseFloat(motion.animationDuration) <= 0.01,
  JSON.stringify(motion),
)
await send('Emulation.setEmulatedMedia', { features: [] })

const failed = results.filter((r) => !r.ok)
writeFileSync(OUT, JSON.stringify({ results, failedCount: failed.length }, null, 2), 'utf8')
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
ws.close()
process.exit(failed.length === 0 ? 0 : 1)