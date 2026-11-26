import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url)
const { createRequestId } = await jiti.import(
  new URL('../../src/lib/requestId.ts', import.meta.url).pathname,
)
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const validUuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
check(
  'randomUUID 可用时直接使用',
  createRequestId({ randomUUID: () => validUuid }) === validUuid,
)

let bytes = null
const generated = createRequestId({
  randomUUID: () => {
    throw new Error('not supported')
  },
  getRandomValues: (target) => {
    bytes = target
    target.set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
    return target
  },
})
check(
  'getRandomValues 回退生成 UUIDv4',
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(generated),
  generated,
)
check('回退写入 16 字节', bytes?.length === 16)
check('回退使用版本 4', generated[14] === '4')
check('回退使用 RFC 变体位', ['8', '9', 'a', 'b'].includes(generated[19]))

let noApiMessage = ''
try {
  createRequestId({})
} catch (error) {
  noApiMessage = error.message
}
check('两种安全 API 都不可用时拒绝生成', noApiMessage.includes('安全随机数'), noApiMessage)

const throwingFallback = {
  randomUUID: () => '',
  getRandomValues: () => {
    throw new Error('blocked')
  },
}
let throwingMessage = ''
try {
  createRequestId(throwingFallback)
} catch (error) {
  throwingMessage = error.message
}
check('getRandomValues 抛错时拒绝生成', throwingMessage.includes('安全随机数'), throwingMessage)

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) process.exitCode = 1
