// pending 标记的浏览器级集成测试（3.2-B2）
// 夹具页面直接 import 生产模块 src/app/pendingOperations.ts 与 src/pwa/updateManager.ts，
// 用本地延迟 Promise / 失败 Promise 模拟写请求，不连接任何真实后端。
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { connect, makeChecker, sleep } from './lib/cdp.mjs'

const PORT = Number(process.env.PWA_HARNESS_PORT ?? 4196)
const ORIGIN = process.env.PRH_UI_HARNESS_ORIGIN ?? `http://127.0.0.1:${PORT}`
const HARNESS = `${ORIGIN}/tests/pwa/harness/pending-harness.html`

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

const server = process.env.PRH_UI_HARNESS_ORIGIN ? null : spawn(
  process.execPath,
  [REPO_ROOT + 'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { stdio: 'ignore', windowsHide: true, cwd: REPO_ROOT },
)

async function waitHttp(url, timeout = 30000) {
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
  throw new Error(`Vite 开发服务器未就绪：${url}`)
}

await waitHttp(HARNESS)

const checker = makeChecker()
const check = checker.check
const { send, evaluate, waitFor } = await connect()
await send('Runtime.enable')
await send('Page.enable')

await send('Page.navigate', { url: HARNESS })
await sleep(1200)
await waitFor(`window.__harnessReady === true`, 20000, 'harness ready')

// 1. 单个延迟请求：期间的标记与忙碌判定
const single = await evaluate(`window.__harness.single()`)
check(
  '延迟请求期间自动设置 data-prh-pending=1',
  single[0].flag === '1' && single[0].busy === true,
  JSON.stringify(single[0]),
)
check('请求进行中（外部观察点）标记仍为 1', single[2].flag === '1' && single[2].busy === true, JSON.stringify(single[2]))
check(
  '请求完成后自动清除标记并解除忙碌',
  single[3].flag === null && single[3].busy === false && single[3].count === 0,
  JSON.stringify(single[3]),
)

// 2. 并发请求：第一个结束不得提前清除
const concurrent = await evaluate(`window.__harness.concurrent()`)
check('两个并发请求时标记为 1、计数为 2', concurrent.at30.flag === '1' && concurrent.at30.count === 2, JSON.stringify(concurrent.at30))
check(
  '第一个请求结束后标记仍保留',
  concurrent.afterFast.flag === '1' && concurrent.afterFast.count === 1 && concurrent.afterFast.busy === true,
  JSON.stringify(concurrent.afterFast),
)
check(
  '最后一个请求结束后才清除标记',
  concurrent.afterSlow.flag === null && concurrent.afterSlow.count === 0 && concurrent.afterSlow.busy === false,
  JSON.stringify(concurrent.afterSlow),
)

// 3. 请求异常：finally 清理
const failing = await evaluate(`window.__harness.failing()`)
check('异常请求的错误被原样传播', failing.caught === '模拟写操作失败', String(failing.caught))
check(
  '异常请求结束后标记被清理',
  failing.flag === null && failing.count === 0 && failing.busy === false,
  JSON.stringify(failing),
)

// 4. 重复释放幂等
const idempotent = await evaluate(`window.__harness.idempotent()`)
check('两次并发开始时计数为 2', idempotent.both.count === 2 && idempotent.both.flag === '1', JSON.stringify(idempotent.both))
check(
  '重复释放同一操作不清除他人标记',
  idempotent.afterDoubleRelease.flag === '1' && idempotent.afterDoubleRelease.count === 1,
  JSON.stringify(idempotent.afterDoubleRelease),
)
check('全部结束后标记清除', idempotent.afterAll.flag === null && idempotent.afterAll.count === 0, JSON.stringify(idempotent.afterAll))

// 5. 现有弹窗判定继续生效
const dialogProbe = await evaluate(`window.__harness.dialogBusyProbe()`)
check('无弹窗时不算忙碌', dialogProbe.before === false)
check('打开弹窗即判定忙碌（原 Modal 检查保留）', dialogProbe.withDialog === true)
check('弹窗关闭后恢复空闲', dialogProbe.afterRemove === false)

// 6. 刷新闸门读取的就是这个标记（采样窗口完全落在请求进行中）
const gateCheck = await evaluate(`window.__harness.gate()`)
check(
  '更新闸门在请求期间持续判定为忙碌',
  gateCheck.busies.length >= 4 && gateCheck.busies.every((value) => value === true),
  JSON.stringify(gateCheck.busies),
)
check('请求结束后闸门恢复空闲', gateCheck.afterDone === false && gateCheck.flag === null, JSON.stringify(gateCheck))
const { failed } = checker.summary()
server?.kill()
process.exit(failed === 0 ? 0 : 1)

