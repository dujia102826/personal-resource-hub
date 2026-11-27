// PWA 运行时验证（3.2-B）
// 覆盖：SW 注册与接管、静态资源缓存、Supabase/认证请求排除、离线页回落、
//       离线横幅、离线写操作拦截、版本更新（用户确认 + 忙碌保护 + 旧缓存清理）、安装能力检测。
//
// 说明：Service Worker 的 fetch 发生在独立的 worker 目标里，DevTools 的 offline 模拟只作用于页面目标，
//       因此「真实离线」通过停掉预览服务器来模拟，更接近断网事实。
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { connect, makeChecker, sleep } from './lib/cdp.mjs'

// 每次都从干净构建开始：避免上一轮被中断时残留的 dist/sw.js 影响「版本」断言
if (process.env.PWA_SKIP_BUILD !== '1') {
  console.log('· 重新构建 dist（保证 sw.js 与产物一致）…')
  const run = (args) => {
    try {
      execFileSync(process.execPath, args, { stdio: 'pipe', encoding: 'utf8' })
    } catch (error) {
      console.error(error.stdout ?? '')
      console.error(error.stderr ?? '')
      throw new Error(`构建步骤失败：${args.join(' ')}`)
    }
  }
  run(['node_modules/typescript/bin/tsc', '-b'])
  run(['node_modules/vite/bin/vite.js', 'build'])
}

const PORT = Number(process.env.PWA_PORT ?? 4199)
const ORIGIN = `http://localhost:${PORT}`
const dist = resolve('dist')
const checker = makeChecker()
const check = checker.check

let server = null

async function waitHttp(url, timeout = 25000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try {
      const response = await fetch(url)
      if (response.ok) return true
    } catch {
      // 服务器还没起来
    }
    await sleep(300)
  }
  throw new Error(`预览服务器未就绪：${url}`)
}

async function startServer() {
  if (server) return
  server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--host', 'localhost', '--port', String(PORT), '--strictPort'],
    { stdio: 'ignore', windowsHide: true },
  )
  await waitHttp(`${ORIGIN}/sw.js`)
}

async function stopServer() {
  if (!server) return
  server.kill()
  server = null
  await sleep(800)
}

const { send, evaluate, waitFor, navigate, close } = await connect()

await send('Runtime.enable')
await send('Page.enable')
await send('Network.enable')
await send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 1,
  mobile: true,
})

const setOffline = (offline) =>
  send('Network.emulateNetworkConditions', {
    offline,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  })

const clickText = (text) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.textContent.trim() === ${JSON.stringify(text)});
    if (!el) return false; el.click(); return true;
  })()`)

const clickTextStartsWith = (text) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.textContent.trim().startsWith(${JSON.stringify(text)}));
    if (!el) return false; el.click(); return true;
  })()`)

const clickByAria = (label) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.getAttribute('aria-label') === ${JSON.stringify(label)});
    if (!el) return false; el.click(); return true;
  })()`)

const enterDemo = async () => {
  const clicked = await clickText('以演示模式浏览')
  if (clicked) await waitFor(`document.body.innerText.includes('欢迎回到 PRH')`, 10000, 'dashboard')
  await sleep(300)
}

const cacheSnapshot = () =>
  evaluate(`(async () => {
    const keys = await caches.keys();
    const name = keys.find((k) => k.startsWith('prh-static-'));
    if (!name) return { keys, name: null, entries: [] };
    const cache = await caches.open(name);
    const entries = (await cache.keys()).map((r) => new URL(r.url).pathname);
    return { keys, name, entries };
  })()`)

await startServer()

// 每次运行前清理浏览器里残留的 SW 与缓存，避免上一轮实验影响本轮结果
const resetPwaState = () =>
  evaluate(`(async () => {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
    return true;
  })()`)

// ---------- A. 注册与接管 ----------
await navigate(`${ORIGIN}/`, 1400)
await resetPwaState()
await send('Page.reload')
await sleep(1400)
await enterDemo()
check('Service Worker 注册成功', (await evaluate(`navigator.serviceWorker.ready.then((r) => Boolean(r.active))`)) === true)
await send('Page.reload')
await sleep(1600)
check('Service Worker 已接管页面', (await evaluate(`Boolean(navigator.serviceWorker.controller)`)) === true)

// ---------- B. 静态资源缓存 ----------
const cache1 = await cacheSnapshot()
check('缓存使用版本化命名 prh-static-<hash>', /^prh-static-[0-9a-f]{12}$/.test(cache1.name ?? ''), cache1.name ?? '')
check('缓存包含 index.html', cache1.entries.includes('/index.html'))
check('缓存包含离线页', cache1.entries.includes('/offline.html'))
check('缓存包含 manifest', cache1.entries.includes('/manifest.webmanifest'))
check('缓存包含打包 JS', cache1.entries.some((p) => /^\/assets\/.*\.js$/.test(p)))
check('缓存包含打包 CSS', cache1.entries.some((p) => /^\/assets\/.*\.css$/.test(p)))
check('缓存包含 192/512 图标', cache1.entries.includes('/icons/icon-192.png') && cache1.entries.includes('/icons/icon-512.png'))
check('缓存不含 sw.js 自身', !cache1.entries.includes('/sw.js'))

// ---------- C. Supabase 请求排除 ----------
const restGet = await evaluate(`fetch('/rest/v1/resources?select=*').then((r) => r.status).catch(() => 'network-error')`)
const restPost = await evaluate(`fetch('/rest/v1/resources', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status).catch(() => 'network-error')`)
const authGet = await evaluate(`fetch('/auth/v1/token?grant_type=password').then((r) => r.status).catch(() => 'network-error')`)
const cache2 = await cacheSnapshot()
check(
  'REST / Auth 请求未被缓存',
  !cache2.entries.some((p) => p.startsWith('/rest/') || p.startsWith('/auth/')),
  `GET=${restGet} POST=${restPost} AUTH=${authGet}`,
)

const probeName = `probe-auth-${Date.now()}.txt`
writeFileSync(join(dist, probeName), 'probe\n', 'utf8')
const probeWithAuth = await evaluate(`fetch('/${probeName}', { headers: { Authorization: 'Bearer test-token' } }).then((r) => r.status).catch(() => 'network-error')`)
const cacheAfterAuth = await cacheSnapshot()
check('带 Authorization 的 GET 不写入缓存', !cacheAfterAuth.entries.includes(`/${probeName}`), `status=${probeWithAuth}`)
const probePlain = await evaluate(`fetch('/${probeName}').then((r) => r.status).catch(() => 'network-error')`)
await sleep(400)
const cacheAfterPlain = await cacheSnapshot()
check('普通同源静态 GET 正常缓存', cacheAfterPlain.entries.includes(`/${probeName}`), `status=${probePlain}`)

// ---------- D. 真实断网 → 离线页 ----------
await send('Network.setCacheDisabled', { cacheDisabled: true })
await stopServer()
await navigate(`${ORIGIN}/`, 1800)
const offlineDoc = await evaluate(`({
  title: document.title,
  text: document.body.innerText,
  hasRetry: Boolean([...document.querySelectorAll('button')].find((b) => b.textContent.includes('重新加载'))),
  standaloneHint: Boolean(document.querySelector('.warn')),
})`)
check('服务器不可达时导航回落到离线页', offlineDoc.text.includes('网络不可用'), offlineDoc.title)
check('离线页提示不可写操作', offlineDoc.text.includes('不能新建、修改或删除'))
check('离线页提供重新加载按钮', offlineDoc.hasRetry === true)
const assetPath = cache1.entries.find((p) => /^\/assets\/.*\.js$/.test(p))
const assetProbe = await evaluate(`(async () => {
  const path = ${JSON.stringify(assetPath)} || '/assets/unknown.js';
  const absolute = new URL(path, location.origin).href;
  const name = (await caches.keys()).find((k) => k.startsWith('prh-static-'));
  const cache = await caches.open(name);
  const entries = (await cache.keys()).map((r) => new URL(r.url).pathname);
  const matchRel = await caches.match(path).then((r) => Boolean(r)).catch((e) => 'err');
  const matchAbs = await caches.match(absolute).then((r) => Boolean(r)).catch((e) => 'err');
  const matchDirect = await cache.match(absolute).then((r) => Boolean(r)).catch((e) => 'err');
  const viaFetch = await fetch(path).then((r) => r.status).catch((e) => 'err:' + e.message);
  const offlineFetch = await fetch('/offline.html').then((r) => r.status).catch((e) => 'err');
  return { path, name, entryCount: entries.length, hasAsset: entries.includes(path), matchRel, matchAbs, matchDirect, viaFetch, offlineFetch };
})()`)
check(
  '断网时静态资源仍由 Service Worker 缓存提供',
  assetProbe.viaFetch === 200,
  JSON.stringify(assetProbe),
)

// ---------- E. 离线横幅 + 写操作拦截 ----------
await startServer()
await send('Network.setCacheDisabled', { cacheDisabled: false })
await navigate(`${ORIGIN}/`, 1400)
await enterDemo()
await setOffline(true)
await waitFor(`Boolean(document.querySelector('[data-pwa-offline]'))`, 8000, 'offline banner')
check('断网时展示离线横幅', true, await evaluate(`document.querySelector('[data-pwa-offline]').textContent.trim().slice(0, 30)`))

await clickByAria('添加资源')
await waitFor(`Boolean(document.querySelector('[role=dialog]'))`, 5000, 'dialog')
await evaluate(`(() => {
  const setValue = (selector, value) => {
    const el = document.querySelector(selector);
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  setValue('#resource-title', '离线测试资源');
  setValue('#resource-url', 'https://example.com/offline-test');
  return true;
})()`)
await evaluate(`document.querySelector('button[type=submit][form=add-resource-form]').click()`)
await sleep(800)
const offlineSubmit = await evaluate(`(() => {
  const dialog = document.querySelector('[role=dialog]');
  return {
    dialogOpen: Boolean(dialog),
    text: dialog ? dialog.innerText : '',
    successToast: document.body.innerText.includes('已添加「离线测试资源」'),
  };
})()`)
check('离线提交被拦截且弹窗保持打开', offlineSubmit.dialogOpen === true)
check('离线提交给出网络不可用提示', offlineSubmit.text.includes('网络不可用'))
check('离线提交没有虚假的成功提示', offlineSubmit.successToast === false)
await clickByAria('关闭弹窗')
await setOffline(false)
await sleep(500)

// ---------- F. 版本更新流程 ----------
const oldCacheName = cache1.name
const swFile = join(dist, 'sw.js')
const swBackup = join(dist, 'sw.original.js')
const originalSw = readFileSync(swFile, 'utf8')
writeFileSync(swBackup, originalSw, 'utf8')
const restoreSw = () => {
  try {
    writeFileSync(swFile, originalSw, 'utf8')
  } catch {
    // 忽略还原失败
  }
  try {
    unlinkSync(swBackup)
  } catch {
    // 忽略清理失败
  }
}
process.on('exit', restoreSw)
const newVersion = `${Date.now().toString(16).slice(-12)}`
writeFileSync(swFile, originalSw.replace(/const SW_VERSION = '[0-9a-f]{12}'/, `const SW_VERSION = '${newVersion}'`), 'utf8')

await evaluate(`navigator.serviceWorker.getRegistration().then((r) => r.update())`)
await waitFor(`navigator.serviceWorker.getRegistration().then((r) => Boolean(r.waiting))`, 20000, 'waiting worker')
check('检测到新版本并进入等待态', true)
await waitFor(`Boolean(document.querySelector('[data-pwa-update]'))`, 10000, 'update toast')
check('页面展示新版本提示', true, await evaluate(`document.querySelector('[data-pwa-update]').innerText.slice(0, 30)`))
await clickByAria('添加资源')
await waitFor(`Boolean(document.querySelector('[role=dialog]'))`, 5000, 'dialog for busy guard')
await sleep(600)
const busyState = await evaluate(`(() => {
  const toast = document.querySelector('[data-pwa-update]');
  const button = [...toast.querySelectorAll('button')].find((b) => b.textContent.includes('立即更新'));
  return { blockedHint: Boolean(toast.querySelector('[data-pwa-update-blocked]')), disabled: button.disabled };
})()`)
check('有未完成表单时更新按钮禁用', busyState.disabled === true, JSON.stringify(busyState))
check('并给出「先完成当前操作」说明', busyState.blockedHint === true)

await clickByAria('关闭弹窗')
await sleep(800)
const freeState = await evaluate(`(() => {
  const toast = document.querySelector('[data-pwa-update]');
  const button = [...toast.querySelectorAll('button')].find((b) => b.textContent.includes('立即更新'));
  return { disabled: button.disabled };
})()`)
check('关闭表单后更新按钮恢复可用', freeState.disabled === false)

await clickTextStartsWith('立即更新')
await sleep(4000)
const afterUpdate = await cacheSnapshot()
check('更新后由新版本接管页面', (await evaluate(`Boolean(navigator.serviceWorker.controller)`)) === true)
check('旧版本缓存已清理', !afterUpdate.keys.includes(oldCacheName), afterUpdate.keys.join(','))
check('新版本缓存已建立', afterUpdate.keys.includes(`prh-static-${newVersion}`), afterUpdate.keys.join(','))

restoreSw()
await sleep(500)
await enterDemo()
check('更新后应用仍可正常打开', (await evaluate(`document.body.innerText.includes('欢迎回到 PRH')`)) === true)

// ---------- G. 安装能力检测 ----------
await evaluate(`(() => {
  const event = new Event('beforeinstallprompt');
  event.prompt = () => Promise.resolve();
  event.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(event);
  return true;
})()`)
await sleep(400)
await clickTextStartsWith('我的')
await sleep(600)
const openedAbout = await clickTextStartsWith('关于 PRH')
await waitFor(`Boolean(document.querySelector('[data-pwa-install]'))`, 6000, 'install entry')
const installState = await evaluate(`(() => {
  const button = document.querySelector('[data-pwa-install]');
  return { disabled: button.disabled, label: button.textContent.trim() };
})()`)
check('可安装时展示「安装到桌面」入口', openedAbout === true && installState.label.includes('安装到桌面'), JSON.stringify(installState))
check('安装按钮可用', installState.disabled === false)

const { failed } = checker.summary()
try {
  unlinkSync(join(dist, probeName))
} catch {
  // 忽略清理失败
}
close()
await stopServer()
process.exit(failed === 0 ? 0 : 1)
