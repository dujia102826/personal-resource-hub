import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url)
const { isDefinitiveResourceCreateError } = await jiti.import(
  new URL('../../src/services/errors.ts', import.meta.url).pathname,
)
const results = []

const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const cases = [
  ['22023', true],
  ['42501', true],
  ['23503', true],
  ['23505', true],
  ['23514', true],
  ['PT409', true],
  ['PGRST000', false],
  ['PGRST301', false],
  ['PGRST202', false],
  [undefined, false],
  ['', false],
  ['XX000', false],
]

for (const [code, expected] of cases) {
  check(
    `错误 code ${String(code)} => ${expected ? '确定失败' : '结果不确定'}`,
    isDefinitiveResourceCreateError({ code }) === expected,
  )
}

check('无 code 对象视为不确定', isDefinitiveResourceCreateError({ message: 'network' }) === false)
check('null 视为不确定', isDefinitiveResourceCreateError(null) === false)
check('Error 无 code 视为不确定', isDefinitiveResourceCreateError(new Error('timeout')) === false)

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) process.exitCode = 1
