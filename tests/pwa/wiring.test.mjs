// 生产接线校验（3.2-B2）：确认 pending 标记只来自统一保护机制，且真实写操作都接入了它。
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeChecker } from './lib/cdp.mjs'

const checker = makeChecker()
const check = checker.check

const workspace = readFileSync(resolve('src/app/Workspace.tsx'), 'utf8')
const tracker = readFileSync(resolve('src/app/pendingOperations.ts'), 'utf8')
const updateManager = readFileSync(resolve('src/pwa/updateManager.ts'), 'utf8')

const bodyOf = (name) => {
  const start = workspace.indexOf(`const ${name} = async`)
  if (start < 0) return ''
  const next = workspace.indexOf('const handle', start + 10)
  const end = next < 0 ? workspace.indexOf('let content', start) : next
  return workspace.slice(start, end < 0 ? undefined : end)
}

check('存在统一的写操作保护模块', tracker.includes('export function beginPendingOperation'))
check('保护模块使用并发计数', /activeCount \+= 1/.test(tracker) && /activeCount = Math\.max\(0, activeCount - 1\)/.test(tracker))
check('保护模块用 finally 清理', /finally \{\s*release\(\)/.test(tracker) || tracker.includes('} finally {'))
check('保护模块只在计数为 0 时清除标记', /if \(activeCount > 0\) \{[\s\S]*?delete root\.dataset\[PENDING_FLAG\]/.test(tracker))
check('保护模块释放是幂等的', /if \(released\) return/.test(tracker))

check('收藏更新接入统一保护', bodyOf('handleToggleFavorite').includes('trackPendingOperation(() => toggleFavorite(id))'))
check('退出登录接入统一保护', bodyOf('handleSignOut').includes('trackPendingOperation(() => signOut())'))
check('收藏仍保留在线检查', bodyOf('handleToggleFavorite').includes('ensureOnline()'))
check('退出登录仍保留错误提示', bodyOf('handleSignOut').includes('退出登录失败'))

check('更新流程读取同一标记', /dataset\.prhPending === '1'/.test(updateManager))
check(
  '生产代码没有手动写 pending 标记',
  workspace.includes('prhPending') === false && updateManager.indexOf('dataset.prhPending') >= 0 && !/dataset\.prhPending = /.test(updateManager),
)

const { failed } = checker.summary()
process.exit(failed === 0 ? 0 : 1)