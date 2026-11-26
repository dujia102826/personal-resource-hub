import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url)
const { mapCreatedResourcePayload } = await jiti.import(
  new URL('../../src/lib/createdResource.ts', import.meta.url).pathname,
)
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const base = {
  id: '11111111-1111-4111-8111-111111111111',
  user_id: '22222222-2222-4222-8222-222222222222',
  type: 'article',
  title: 'Title',
  url: 'https://example.test',
  description: 'desc',
  note: 'note',
  is_favorite: false,
  category_id: null,
  created_at: '2026-11-22T00:00:00.000Z',
  updated_at: '2026-11-22T00:00:00.000Z',
  tags: ['React'],
}

const normal = mapCreatedResourcePayload(base)
check('正常响应映射成功', normal.id === base.id && normal.tags[0] === 'React')
check('正常响应不丢字段', normal.categoryId === null && normal.favorite === false)

const invalidCases = [
  ['缺失 id', { ...base, id: undefined }],
  ['缺失 title', { ...base, title: undefined }],
  ['缺失 user_id', { ...base, user_id: undefined }],
  ['缺失 updated_at', { ...base, updated_at: undefined }],
  ['非法 type', { ...base, type: 'unknown' }],
  ['tags 类型错误', { ...base, tags: 'React' }],
  ['tags 含非字符串', { ...base, tags: ['React', 1] }],
  ['category_id 类型错误', { ...base, category_id: 1 }],
  ['created_at 类型错误', { ...base, created_at: 1 }],
  ['is_favorite 类型错误', { ...base, is_favorite: 'false' }],
]
for (const [name, payload] of invalidCases) {
  let threw = false
  try {
    mapCreatedResourcePayload(payload)
  } catch {
    threw = true
  }
  check(`${name} 被拒绝`, threw)
}

for (const [name, payload] of [['null', null], ['空对象', {}], ['数组', []]]) {
  let threw = false
  try {
    mapCreatedResourcePayload(payload)
  } catch {
    threw = true
  }
  check(`${name} 响应被拒绝`, threw)
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) process.exitCode = 1
