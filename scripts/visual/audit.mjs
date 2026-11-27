// 真实应用的可访问性/响应式量化审计（CDP 驱动）
// 输出 JSON 证据文件，避免仅凭肉眼判断
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const CDP = process.env.VISUAL_CDP ?? 'http://127.0.0.1:9222'
const APP = process.env.VISUAL_APP ?? 'http://127.0.0.1:5174/'
const OUT = process.env.VISUAL_OUT
  ? resolve(process.env.VISUAL_OUT, 'audit.json')
  : resolve(process.cwd(), 'artifacts/visual/audit.json')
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

await send('Runtime.enable')
await send('Page.enable')

const AUDIT = `(() => {
  const parse = (c) => {
    const m = c.match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(',').map((v) => parseFloat(v));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const blend = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  });
  const ratio = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  };
  const bgOf = (el) => {
    let node = el;
    while (node && node !== document.documentElement) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c && c.a > 0.9) return c;
      node = node.parentElement;
    }
    const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
    return bodyBg ?? { r: 245, g: 247, b: 250, a: 1 };
  };

  const textFailures = [];
  const textSamples = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const t = walker.currentNode;
    const text = t.textContent.trim();
    if (!text) continue;
    const el = t.parentElement;
    if (!el || seen.has(el)) continue;
    if (['SCRIPT', 'STYLE', 'SVG', 'PATH'].includes(el.tagName)) continue;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (rect.width < 4 || rect.height < 4) continue;
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    if (parseFloat(style.opacity) < 0.5) continue;
    if (el.closest('[aria-hidden="true"]')) continue;
    // 仅统计纯文本宿主，避免把容器的大段文字重复计入
    if (el.querySelectorAll('*').length > 3 && text.length > 40) continue;
    seen.add(el);
    const fgRaw = parse(style.color);
    if (!fgRaw) continue;
    const bg = bgOf(el);
    const fg = fgRaw.a < 1 ? blend(fgRaw, bg) : fgRaw;
    const fontSize = parseFloat(style.fontSize);
    const weight = parseInt(style.fontWeight, 10) || 400;
    const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
    const min = large ? 3 : 4.5;
    const r = ratio(fg, bg);
    const item = {
      text: text.slice(0, 28),
      tag: el.tagName.toLowerCase(),
      fontSize,
      ratio: Math.round(r * 100) / 100,
      min,
    };
    textSamples.push(item);
    if (r < min) textFailures.push(item);
  }

  // 图标/非文本对比：统计可见 SVG 的颜色对比（粗筛）
  const iconFailures = [];
  for (const svg of document.querySelectorAll('svg')) {
    const rect = svg.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) continue;
    if (svg.closest('[aria-hidden="true"]') && svg.closest('div')?.closest('[aria-hidden="true"]')) continue;
    const style = getComputedStyle(svg);
    const strokeOwner = svg.querySelector('[stroke]');
    const color = parse(svg.getAttribute('color') || style.color || (strokeOwner ? getComputedStyle(strokeOwner).stroke : ''));
    if (!color || color.a < 0.3) continue;
    const bg = bgOf(svg);
    const fg = color.a < 1 ? blend(color, bg) : color;
    const r = ratio(fg, bg);
    if (r < 3) iconFailures.push({ ratio: Math.round(r * 100) / 100, cls: svg.getAttribute('class') || '' });
  }

  // 触摸目标尺寸（移动端）
  const smallTargets = [];
  for (const el of document.querySelectorAll('button, a[href], [role="radio"], [role="button"]')) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (el.closest('.sr-only')) continue;
    if (el.tagName === 'A' && el.closest('p')) continue;
    if (rect.width < 44 || rect.height < 44) {
      smallTargets.push({
        tag: el.tagName.toLowerCase(),
        label: (el.getAttribute('aria-label') || el.textContent.trim()).slice(0, 24),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      });
    }
  }

  const cs = getComputedStyle(document.documentElement);
  return {
    theme: document.documentElement.getAttribute('data-theme'),
    tokens: {
      bg: cs.getPropertyValue('--prh-bg').trim(),
      surface: cs.getPropertyValue('--prh-surface').trim(),
      fg: cs.getPropertyValue('--prh-fg').trim(),
      muted: cs.getPropertyValue('--prh-muted').trim(),
      primary: cs.getPropertyValue('--prh-primary').trim(),
      favorite: cs.getPropertyValue('--prh-favorite').trim(),
      danger: cs.getPropertyValue('--prh-danger').trim(),
      line: cs.getPropertyValue('--prh-line').trim(),
    },
    bodyBg: getComputedStyle(document.body).backgroundColor,
    textSamples: textSamples.length,
    textFailures,
    iconFailures,
    smallTargets,
    horizontalOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    mainBottomPadding: (() => {
      const main = document.querySelector('main');
      return main ? getComputedStyle(main).paddingBottom : null;
    })(),
    bottomNavHeight: (() => {
      const nav = document.querySelector('nav[aria-label="底部导航"]');
      if (!nav) return 0;
      const r = nav.getBoundingClientRect();
      return Math.round(r.height);
    })(),
    lastContentBottom: (() => {
      const main = document.querySelector('main');
      if (!main) return null;
      const kids = [...main.children];
      const last = kids[kids.length - 1];
      return last ? Math.round(last.getBoundingClientRect().bottom + window.scrollY) : null;
    })(),
  };
})()`

async function enterDemo() {
  return evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find(
      (b) => b.offsetParent !== null && b.textContent.trim() === '以演示模式浏览',
    );
    if (!el) return false;
    el.click();
    return true;
  })()`)
}
async function waitDashboard() {
  for (let i = 0; i < 60; i++) {
    if (await evaluate(`document.body.innerText.includes('欢迎回到 PRH')`)) return
    await sleep(120)
  }
  throw new Error('dashboard not reached')
}

const report = { app: APP, capturedAt: new Date().toISOString(), runs: [] }

// 3.2：不仅审计首页，五个主页面都要过一遍对比度/触控目标/横向溢出
const PAGES = [
  { label: '首页', heading: '欢迎回到 PRH', title: null },
  { label: '资源', heading: null, title: '资源' },
  { label: '分类', heading: null, title: '分类与标签' },
  { label: '收藏', heading: null, title: '收藏' },
  { label: '我的', heading: null, title: '我的' },
]

async function switchPage(page) {
  return evaluate(`(async () => {
    const label = ${JSON.stringify(page.label)};
    const bottom = [...document.querySelectorAll('nav[aria-label="底部导航"] button')].find(
      (b) => b.textContent.includes(label),
    );
    const side = [...document.querySelectorAll('nav[aria-label="主导航"] button')].find(
      (b) => b.textContent.trim() === label,
    );
    const target = bottom ?? side;
    if (!target) return false;
    target.click();
    await new Promise((r) => setTimeout(r, 320));
    const h1 = document.querySelector('main h1');
    return h1 ? h1.textContent.trim() : null;
  })()`)
}

async function auditPages(vpName, theme) {
  for (const page of PAGES) {
    const heading = await switchPage(page)
    await sleep(220)
    const data = await evaluate(AUDIT)
    report.runs.push({ viewport: vpName, theme, page: page.label, heading, ...data })
    console.log(
      `AUDIT ${vpName}/${theme}/${page.label}: textSamples=${data.textSamples} textFailures=${data.textFailures.length} iconFailures=${data.iconFailures.length} smallTargets=${data.smallTargets.length} overflow=${data.horizontalOverflow}`,
    )
  }
}

for (const theme of ['light', 'dark']) {
  for (const vp of [
    { name: '360', width: 360, height: 780, mobile: true },
    { name: '768', width: 768, height: 1024, mobile: true },
    { name: '1440', width: 1440, height: 900, mobile: false },
  ]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: 1,
      mobile: vp.mobile,
    })
    await send('Page.navigate', { url: APP })
    await sleep(900)
    await evaluate(`window.localStorage.setItem('prh:theme:v1', ${JSON.stringify(theme)})`)
    await send('Page.reload')
    await sleep(900)
    await enterDemo()
    await waitDashboard()
    await sleep(350)
    // 首页由 auditPages 的首项统一审计，这里不再重复采集，
    // 保证组合唯一：5 页面 × 3 视口 × 2 主题 = 30 组。
    await auditPages(vp.name, theme)
  }
}

const expectedRuns = 5 * 3 * 2
if (report.runs.length !== expectedRuns) {
  throw new Error(`审计组合数量异常：期望 ${expectedRuns} 组，实际 ${report.runs.length} 组`)
}
const expectedKeys = new Set()
for (const run of report.runs) {
  const key = `${run.viewport}/${run.theme}/${run.page}`
  if (expectedKeys.has(key)) throw new Error(`出现重复审计组合：${key}`)
  expectedKeys.add(key)
}

writeFileSync(OUT, JSON.stringify(report, null, 2), 'utf8')
console.log(`\n审计组合：${report.runs.length} 组（5 页面 × 3 视口 × 2 主题）`)
console.log('写出审计文件:', OUT)
for (const run of report.runs) {
  if (run.textFailures.length) {
    console.log(`\n[${run.viewport}/${run.theme}] 文本对比度不足：`)
    for (const f of run.textFailures.slice(0, 12)) {
      console.log(`  ${f.ratio} < ${f.min}  ${f.fontSize}px  <${f.tag}> ${f.text}`)
    }
  }
  if (run.smallTargets.length) {
    console.log(`\n[${run.viewport}/${run.theme}] 触摸目标 < 44px：`)
    for (const t of run.smallTargets.slice(0, 15)) {
      console.log(`  ${t.w}x${t.h} <${t.tag}> ${t.label}`)
    }
  }
  if (run.iconFailures.length) {
    console.log(`\n[${run.viewport}/${run.theme}] 图标对比度 < 3：`)
    for (const f of run.iconFailures.slice(0, 10)) console.log(`  ${f.ratio}  ${f.cls}`)
  }
}
ws.close()