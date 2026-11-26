import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url)
const {
  PENDING_CREATE_TTL_MS,
  clearPendingCreate,
  loadPendingCreate,
  pendingCreateKey,
  savePendingCreate,
  PENDING_CREATE_VERSION,
} = await jiti.import(
  new URL('../../src/lib/pendingResourceCreate.ts', import.meta.url).pathname,
)

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

class MemoryStorage {
  map = new Map()
  throwing = false
  getItem(key) { if (this.throwing) throw new Error('denied'); return this.map.get(key) ?? null }
  setItem(key, value) { if (this.throwing) throw new Error('denied'); this.map.set(key, value) }
  removeItem(key) { if (this.throwing) throw new Error('denied'); this.map.delete(key) }
}

const payload = {
  title: 'Pending',
  url: 'https://example.test/pending',
  type: 'article',
  description: 'desc',
  categoryId: null,
  tags: ['React'],
  note: 'private note',
}
const baseDraft = {
  version: PENDING_CREATE_VERSION,
  userId: 'user-a',
  requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  payload,
  createdAt: Date.now(),
}

let storage = new MemoryStorage()
check('save/load 当前用户待确认请求', savePendingCreate(baseDraft, storage) && loadPendingCreate('user-a', storage).status === 'pending')
check('不同用户不会读取 A 的待确认请求', loadPendingCreate('user-b', storage).status === 'none')
check('key 包含用户隔离', pendingCreateKey('user-a') !== pendingCreateKey('user-b'))
check('clear 成功返回 true', clearPendingCreate('user-a', storage) === true)
check('clear 后无记录', loadPendingCreate('user-a', storage).status === 'none')

const corrupted = new MemoryStorage()
corrupted.setItem(pendingCreateKey('user-a'), '{not json')
check('JSON 损坏返回 corrupt', loadPendingCreate('user-a', corrupted).status === 'corrupt')
check('损坏记录不会被静默删除', corrupted.getItem(pendingCreateKey('user-a')) !== null)

const wrongVersion = new MemoryStorage()
wrongVersion.setItem(
  pendingCreateKey('user-a'),
  JSON.stringify({ ...baseDraft, version: 999 }),
)
check('版本不兼容返回 corrupt', loadPendingCreate('user-a', wrongVersion).status === 'corrupt')

const expired = new MemoryStorage()
expired.setItem(
  pendingCreateKey('user-a'),
  JSON.stringify({ ...baseDraft, createdAt: Date.now() - PENDING_CREATE_TTL_MS - 1 }),
)
const expiredResult = loadPendingCreate('user-a', expired)
check('过期记录返回 expired 并携带 draft', expiredResult.status === 'expired' && expiredResult.draft?.requestId === baseDraft.requestId)
check('过期记录不会被自动删除', expired.getItem(pendingCreateKey('user-a')) !== null)

const unavailable = new MemoryStorage()
unavailable.throwing = true
check('存储不可用 load 安全降级', loadPendingCreate('user-a', unavailable).status === 'unavailable')
check('存储不可用 save 返回 false', savePendingCreate(baseDraft, unavailable) === false)

const clearFailure = new MemoryStorage()
clearFailure.setItem(pendingCreateKey('user-a'), JSON.stringify(baseDraft))
const originalRemove = clearFailure.removeItem.bind(clearFailure)
clearFailure.removeItem = () => { throw new Error('remove denied') }
check('clear 失败返回 false', clearPendingCreate('user-a', clearFailure) === false)
check('clear 失败保留记录', clearFailure.getItem(pendingCreateKey('user-a')) !== null)
clearFailure.removeItem = originalRemove

const readbackMismatch = new MemoryStorage()
readbackMismatch.getItem = () => 'different'
check('save 读回校验失败返回 false', savePendingCreate(baseDraft, readbackMismatch) === false)

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) process.exitCode = 1
