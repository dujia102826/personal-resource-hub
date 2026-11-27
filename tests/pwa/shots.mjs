// PWA 证据截图：离线页、离线横幅、更新提示、安装入口、移动端与桌面端界面
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { connect, sleep } from './lib/cdp.mjs'

const PORT = Number(process.env.PWA_PORT ?? 4197)
const ORIGIN = `http://localhost:${PORT}`
const outDir = resolve('artifacts/pwa-shots')
mkdirSync(outDir, { recursive: true })

const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--host', 'localhost', '--port', String(PORT), '--strictPort'],
  { stdio: 'ignore', windowsHide: true },
)
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(`${ORIGIN}/sw.js`)).ok) break
  } catch {
    // 等待服务器
  }
  await sleep(300)
}

const { send, evaluate, waitFor, navigate, close } = await connect()
await send('Runtime.enable')
await send('Page.enable')
await send('Network.enable')

const setViewport = (width, height) =>
  send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })

const setTheme = async (theme) => {
  await evaluate(`window.localStorage.setItem('prh:theme:v1', ${JSON.stringify(theme)})`)
  await send('Page.reload')
  await sleep(900)
  const resolved = await evaluate(`document.documentElement.getAttribute('data-theme')`)
  if (resolved !== theme) throw new Error(`主题未生效：${resolved}`)
}

const setOffline = (offline) =>
  send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })

const setDarkMedia = (dark) =>
  send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }],
  })

const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  const file = join(outDir, `${name}.png`)
  writeFileSync(file, Buffer.from(data, 'base64'))
  const size = readFileSync(file).length
  console.log(`SHOT  ${name}.png  ${size} B`)
  return file
}

const clickText = (text) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.textContent.trim() === ${JSON.stringify(text)});
    if (!el) return false; el.click(); return true;
  })()`)

const clickByAria = (label) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.getAttribute('aria-label') === ${JSON.stringify(label)});
    if (!el) return false; el.click(); return true;
  })()`)

const enterDemo = async () => {
  if (await clickText('以演示模式浏览')) {
    await waitFor(`document.body.innerText.includes('欢迎回到 PRH')`, 10000, 'dashboard')
  }
  await sleep(300)
}

const results = []

// ---------- 1. 移动端 / 桌面端主界面 ----------
await setViewport(390, 844)
await navigate(`${ORIGIN}/`, 1400)
await evaluate(`(async () => {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((r) => r.unregister()));
  const keys = await caches.keys();
  await Promise.all(keys.map((k) => caches.delete(k)));
  return true;
})()`)
await setTheme('light')
await enterDemo()
results.push(await shot('pwa-app-390-light'))

await setViewport(1440, 900)
await sleep(600)
results.push(await shot('pwa-app-1440-light'))

// ---------- 2. 更新提示（移动端浅色 + 桌面端深色） ----------
const swFile = resolve('dist/sw.js')
const originalSw = readFileSync(swFile, 'utf8')
const bumped = originalSw.replace(/const SW_VERSION = '[0-9a-f]{12}'/, `const SW_VERSION = '${Date.now().toString(16).slice(-12)}'`)
writeFileSync(swFile, bumped, 'utf8')

await setViewport(390, 844)
await evaluate(`navigator.serviceWorker.getRegistration().then((r) => r.update())`)
await waitFor(`navigator.serviceWorker.getRegistration().then((r) => Boolean(r.waiting))`, 20000, 'waiting worker')
await waitFor(`Boolean(document.querySelector('[data-pwa-update]'))`, 10000, 'update toast')
results.push(await shot('pwa-update-390-light'))

// 忙碌态：打开表单，更新按钮禁用
await clickByAria('添加资源')
await waitFor(`Boolean(document.querySelector('[role=dialog]'))`, 5000, 'dialog')
await sleep(600)
results.push(await shot('pwa-update-blocked-390-light'))
await clickByAria('关闭弹窗')
await sleep(400)

await setViewport(1440, 900)
await setTheme('dark')
await waitFor(`Boolean(document.querySelector('[data-pwa-update]'))`, 10000, 'update toast dark')
await sleep(400)
results.push(await shot('pwa-update-1440-dark'))

// ---------- 3. 安装入口（设置 · 关于 PRH） ----------
await evaluate(`(() => {
  const event = new Event('beforeinstallprompt');
  event.prompt = () => Promise.resolve();
  event.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(event);
  return true;
})()`)
await setViewport(390, 844)
await setTheme('light')
await enterDemo()
await evaluate(`(() => {
  const el = [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.textContent.trim().startsWith('我的'));
  if (el) el.click();
  return true;
})()`)
await sleep(600)
await evaluate(`(() => {
  const el = [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.textContent.trim().startsWith('关于 PRH'));
  if (el) el.click();
  return true;
})()`)
await waitFor(`Boolean(document.querySelector('[data-pwa-install]'))`, 8000, 'install entry')
await sleep(400)
results.push(await shot('pwa-install-390-light'))

// ---------- 4. 离线横幅 ----------
await clickByAria('返回')
await sleep(500)
await setOffline(true)
await waitFor(`Boolean(document.querySelector('[data-pwa-offline]'))`, 8000, 'offline banner')
await sleep(300)
results.push(await shot('pwa-offline-banner-390-light'))
await setOffline(false)

// ---------- 5. 离线页（浅色 / 深色） ----------
server.kill()
await sleep(1200)
await send('Network.setCacheDisabled', { cacheDisabled: true })
await setDarkMedia(false)
await navigate(`${ORIGIN}/`, 1800)
await sleep(400)
results.push(await shot('pwa-offline-390-light'))
await setDarkMedia(true)
await send('Page.reload')
await sleep(1200)
results.push(await shot('pwa-offline-390-dark'))
await setDarkMedia(false)

writeFileSync(swFile, originalSw, 'utf8')
await evaluate(`(async () => {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((r) => r.unregister()));
  const keys = await caches.keys();
  await Promise.all(keys.map((k) => caches.delete(k)));
  return true;
})()`).catch(() => false)

console.log(`\n共生成 ${results.length} 张截图 → ${outDir}`)
close()
process.exit(0)