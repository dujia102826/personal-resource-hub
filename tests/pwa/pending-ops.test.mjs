// pending 标记（3.2-B2）：直接跑生产模块 src/app/pendingOperations.ts，不做任何复制实现。
// 用假的 document 承载 dataset，验证「并发计数 / 最后一个请求结束才清标记 / 异常也清理 / 重复释放无副作用」。
import { makeChecker } from './lib/cdp.mjs'
import {
  beginPendingOperation,
  getPendingOperationCount,
  trackPendingOperation,
} from '../../src/app/pendingOperations.ts'

const checker = makeChecker()
const check = checker.check
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// 模拟浏览器 document.documentElement.dataset
const fakeRoot = { dataset: {} }
globalThis.document = { documentElement: fakeRoot }

const flag = () => fakeRoot.dataset.prhPending ?? null
const clearState = () => {
  delete fakeRoot.dataset.prhPending
}

// 1. 单个请求：开始置 1，结束清除
const release = beginPendingOperation()
check('请求开始后设置 data-prh-pending=1', flag() === '1' && getPendingOperationCount() === 1, `flag=${flag()}`)
release()
check('请求结束后清除标记', flag() === null && getPendingOperationCount() === 0, `flag=${flag()}`)

// 2. 并发：第一个结束不得提前清除
const releaseA = beginPendingOperation()
const releaseB = beginPendingOperation()
check('并发请求时计数为 2', getPendingOperationCount() === 2, `count=${getPendingOperationCount()}`)
releaseA()
check(
  '第一个请求结束不提前清除标记',
  flag() === '1' && getPendingOperationCount() === 1,
  `flag=${flag()} count=${getPendingOperationCount()}`,
)
releaseB()
check('最后一个请求结束才清除标记', flag() === null && getPendingOperationCount() === 0, `flag=${flag()}`)

// 3. 重复释放幂等，不会误清他人状态
const releaseX = beginPendingOperation()
const releaseY = beginPendingOperation()
releaseX()
releaseX()
check(
  '重复释放同一个操作不影响其他进行中的请求',
  flag() === '1' && getPendingOperationCount() === 1,
  `flag=${flag()} count=${getPendingOperationCount()}`,
)
releaseY()
check('剩余请求结束后标记清除', flag() === null && getPendingOperationCount() === 0, `flag=${flag()}`)

// 4. trackPendingOperation：成功路径
const successTrace = []
const successResult = await trackPendingOperation(async () => {
  successTrace.push({ phase: 'inside', flag: flag() })
  await sleep(30)
  return 'ok'
})
successTrace.push({ phase: 'after', flag: flag() })
check('trackPendingOperation 执行期间标记为 1', successTrace[0].flag === '1', JSON.stringify(successTrace[0]))
check('trackPendingOperation 结束后清除标记', successTrace[1].flag === null, JSON.stringify(successTrace[1]))
check('trackPendingOperation 返回原结果', successResult === 'ok', String(successResult))

// 5. 异常路径必须清理
let caught = null
try {
  await trackPendingOperation(async () => {
    await sleep(20)
    throw new Error('模拟写操作失败')
  })
} catch (error) {
  caught = error.message
}
check('异常被原样抛出', caught === '模拟写操作失败', String(caught))
check('异常情况下标记同样被清除', flag() === null && getPendingOperationCount() === 0, `flag=${flag()} count=${getPendingOperationCount()}`)

// 6. 失败不影响其他并发请求
clearState()
let failed = null
const parallelA = trackPendingOperation(async () => {
  await sleep(60)
  throw new Error('A 失败')
}).catch((error) => {
  failed = error.message
})
const parallelB = trackPendingOperation(async () => {
  await sleep(20)
})
await parallelB
check(
  '一个请求失败后，另一个进行中请求的标记仍保留',
  flag() === '1' && getPendingOperationCount() === 1,
  `flag=${flag()} count=${getPendingOperationCount()}`,
)
await parallelA
check('全部结束后标记清除（含失败请求）', flag() === null && getPendingOperationCount() === 0, `flag=${flag()}`)
check('并发中的失败被捕获', failed === 'A 失败', String(failed))

const { failed: failures } = checker.summary()
process.exit(failures === 0 ? 0 : 1)