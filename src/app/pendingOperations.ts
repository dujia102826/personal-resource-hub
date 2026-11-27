/**
 * 用户写操作保护（3.2-B2）
 *
 * 目的：让「有没有未完成的用户操作」成为生产代码里真实存在的状态，而不是只靠弹窗推断。
 * - 并发计数：多个请求同时进行时，只有最后一个结束才清除标记。
 * - 标记：`document.documentElement.dataset.prhPending === '1'`（即 `data-prh-pending="1"`）。
 * - 清理：统一走 finally，异常/提前 return 都不会把标记留在页面上。
 * - PWA 更新流程（updateManager.isInteractionBusy）读取同一个标记，因此这里不需要反向依赖 SW 逻辑。
 */
const PENDING_FLAG = 'prhPending'

let activeCount = 0

function syncPendingFlag() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (activeCount > 0) {
    root.dataset[PENDING_FLAG] = '1'
    return
  }
  if (root.dataset[PENDING_FLAG] !== undefined) delete root.dataset[PENDING_FLAG]
}

/** 开始一个受保护的写操作，返回幂等的结束函数 */
export function beginPendingOperation(): () => void {
  activeCount += 1
  syncPendingFlag()

  let released = false
  return () => {
    if (released) return
    released = true
    activeCount = Math.max(0, activeCount - 1)
    syncPendingFlag()
  }
}

/** 包住一个异步写操作：无论成功、失败还是抛错，结束后都会清理标记 */
export async function trackPendingOperation<T>(task: () => Promise<T>): Promise<T> {
  const release = beginPendingOperation()
  try {
    return await task()
  } finally {
    release()
  }
}

/** 当前并发中的写操作数量（供测试与诊断使用） */
export function getPendingOperationCount(): number {
  return activeCount
}