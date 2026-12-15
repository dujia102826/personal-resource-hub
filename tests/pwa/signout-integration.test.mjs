// 退出登录的真实 UI 集成测试（3.2-B2.1）
// 夹具 tests/pwa/harness/signout-harness.tsx 挂载真实 Workspace，注入模拟的认证与数据上下文：
// 不连接 Supabase、不使用真实账号，signOut 是一个可控延迟的本地 Promise。
// 这里点击的是真实按钮 [aria-label="退出登录"]，标记由生产代码 trackPendingOperation 设置。
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { connect, makeChecker, sleep } from './lib/cdp.mjs'

const PORT = Number(process.env.PWA_SIGNOUT_PORT ?? 4197)
const HARNESS = `${process.env.PRH_UI_HARNESS_ORIGIN ?? `http://127.0.0.1:${PORT}`}/tests/pwa/harness/signout-harness.html`

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

const server = process.env.PRH_UI_HARNESS_ORIGIN ? null : spawn(
  process.execPath,
  [REPO_ROOT + 'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { stdio: 'ignore', windowsHide: true, cwd: REPO_ROOT },
)

async function waitHttp(url, timeout = 40000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // 服务器尚未起来
    }
    await sleep(300)
  }
  throw new Error(`Vite 开发服务器未就绪：${url}`)
}

try {
  await waitHttp(HARNESS)

  const checker = makeChecker()
  const check = checker.check
  const { send, evaluate, waitFor } = await connect()
  await send('Runtime.enable')
  await send('Page.enable')
  // 桌面视口：侧边栏的退出登录入口在 lg 断点以上可见
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('Page.navigate', { url: HARNESS })
  await sleep(1500)

  await waitFor(`window.__harnessReady === true`, 20000, 'harness ready')
  await evaluate(`[...document.querySelectorAll('nav[aria-label="主导航"] button')].find(button => button.innerText.trim() === '我的').click()`)
  await waitFor(`!!document.querySelector('[aria-label="退出登录"]')`, 20000, '退出登录按钮挂载')
  check('真实 Workspace 挂载后渲染出退出登录入口', true)
  check('退出登录入口只存在于我的页面', await evaluate(`document.querySelectorAll('[aria-label="退出登录"]').length === 1`))

  // 1. 延迟成功路径：开始置位、进行中闸门阻塞、结束清除、无虚假成功提示
  const delayed = await evaluate(`(async () => {
    const root = document.documentElement;
    const button = document.querySelector('[aria-label="退出登录"]');
    const transitions = [];
    const read = () => root.dataset.prhPending ?? null;
    const observer = new MutationObserver((records) => {
      for (const record of records) transitions.push(read());
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-prh-pending'] });
    window.__harness.setMode('ok', 400);
    const before = read();
    button.click();
    const busies = [];
    for (let i = 0; i < 5; i += 1) {
      busies.push(window.__harness.busy());
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    const duringFlag = read();
    await new Promise((resolve) => setTimeout(resolve, 400));
    observer.disconnect();
    const toasts = [...document.querySelectorAll('[role="alert"],[role="status"]')].map((node) => node.innerText.trim());
    return { before, transitions, busies, duringFlag, after: read(), calls: window.__harness.state.calls, toasts };
  })()`)

  check('点击前没有 pending 标记', delayed.before === null, String(delayed.before))
  check('真实点击退出登录后自动设置 data-prh-pending=1', delayed.transitions.includes('1'), JSON.stringify(delayed.transitions))
  check('请求进行中标记保持为 1', delayed.duringFlag === '1', String(delayed.duringFlag))
  check(
    '请求未完成时更新刷新闸门持续判定为忙碌',
    delayed.busies.length === 5 && delayed.busies.every((value) => value === true),
    JSON.stringify(delayed.busies),
  )
  check('请求完成后自动清除标记', delayed.after === null, String(delayed.after))
  check('signOut 只被调用一次', delayed.calls === 1, String(delayed.calls))
  check('延迟成功期间不出现任何成功提示', delayed.toasts.length === 0, JSON.stringify(delayed.toasts))

  // 2. 失败路径：异常也要清理标记，且只提示错误
  const failed = await evaluate(`(async () => {
    const root = document.documentElement;
    const button = document.querySelector('[aria-label="退出登录"]');
    window.__harness.setMode('reject', 200);
    const before = root.dataset.prhPending ?? null;
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 120));
    const duringFlag = root.dataset.prhPending ?? null;
    const duringBusy = window.__harness.busy();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const alerts = [...document.querySelectorAll('[role="alert"]')].map((node) => node.innerText.trim());
    const statuses = [...document.querySelectorAll('[role="status"]')].map((node) => node.innerText.trim());
    return { before, duringFlag, duringBusy, after: root.dataset.prhPending ?? null, alerts, statuses };
  })()`)

  check('失败场景点击前没有 pending 标记', failed.before === null, String(failed.before))
  check('失败请求进行中标记为 1 且闸门阻塞', failed.duringFlag === '1' && failed.duringBusy === true, JSON.stringify(failed))
  check('请求异常后标记同样被清除', failed.after === null, String(failed.after))
  check('失败时提示退出登录错误', failed.alerts.some((text) => text.includes('退出登录失败')), JSON.stringify(failed.alerts))
  check('失败时不产生成功提示', failed.statuses.length === 0, JSON.stringify(failed.statuses))

  const { failed: failures } = checker.summary()
  process.exit(failures === 0 ? 0 : 1)
} finally {
  server?.kill()
}
