#!/usr/bin/env node
// PRH · 结构化断言与结果统计（阶段 P2）
//
// 定位：L2（真实 PostgreSQL）场景脚本共用的断言层。它只做三件事——记账、格式化、
//       定退出码；不连接数据库、不读文件、不读 process.env、不起子进程、不引入任何
//       第三方依赖（本文件零 import）。
//
// 统计口径（与 supabase/tests/README.md §3 一致，不得改动）：
//   执行断言数 assertions = PASS + FAIL        —— 只统计**实际到达**的断言
//   SKIP                                —— 单独计数，**不计入** assertions，**不算** PASS
//   异常 errors                         —— run() 捕获到的抛出，单独计数，且必然导致 exit=1
//   静态断言点                            —— 本文件不负责统计（由源码扫描得出）
//
// 三条硬性约束（写死在实现里，不靠调用方自觉）：
//   1. 未执行的断言不会以任何形式变成 PASS：只有 record(PASS) 才计入 pass。
//   2. 异常不被吞掉：run() 会把原始 error 对象留在 `suite.errors` 里，同时在记录上
//      记一条 FAIL；`summarize()` 里 errors>0 时 exitCode 必为 1；调用方还可以
//      `throwIfFailed()` 让原始栈继续往上抛。
//   3. 失败必须可读：每条记录都带断言名；FAIL 记录带原因（ok 的比较、equal 的期望/
//      实际、异常的类型与消息），SKIP 记录带**必填**原因，缺原因会被记成 FAIL。

// ---- 退出码 ----

export const EXIT_OK = 0
export const EXIT_FAIL = 1

// ---- 三种记录状态 ----

export const STATUS = Object.freeze({
  PASS: 'PASS',
  FAIL: 'FAIL',
  SKIP: 'SKIP',
})

// 断言辅助函数抛出的错误类型。带 code，便于 run() 与调用方区分"断言失败"和"真异常"。
export class AssertionFailure extends Error {
  constructor(message, options = {}) {
    super(message)
    this.name = 'AssertionFailure'
    this.code = options.code ?? 'ASSERTION_FAILED'
    if ('expected' in options) this.expected = options.expected
    if ('actual' in options) this.actual = options.actual
    if (options.assertion) this.assertion = options.assertion
  }
}

// ---- 值格式化（只在报告里用；异常安全，绝不因为格式化再抛一次） ----

const MAX_TEXT = 240

function truncate(text) {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text
}

function describe(value) {
  try {
    if (typeof value === 'string') return JSON.stringify(value)
    if (value === undefined) return 'undefined'
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      return String(value)
    }
    if (typeof value === 'bigint') return `${value}n`
    if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`
    if (typeof value === 'symbol') return value.toString()
    if (value instanceof Error) {
      return `${value.name}: ${value.message}`
    }
    if (value instanceof Date) return value.toISOString()
    const json = JSON.stringify(value)
    return json === undefined ? String(value) : truncate(json)
  } catch {
    try {
      return truncate(String(value))
    } catch {
      return '[无法描述的值]'
    }
  }
}

function describeError(error) {
  if (error instanceof Error) {
    const code = typeof error.code === 'string' && error.code !== '' ? ` [${error.code}]` : ''
    return `${error.name}${code}: ${error.message}`
  }
  return describe(error)
}

// 深比较用：键排序后的规范字符串。
//
// 循环引用的判定只依赖"当前祖先链"：进入节点时压栈、离开节点时出栈。因此
// **重复引用（diamond / 共享子对象）不会被误判成循环**——例如
//   const shared = [1, 2];  deepEqual([shared, shared], [shared, shared])  → 相等
//   const obj = { a: shared, b: shared }; deepEqual(obj, { a: [1,2], b: [1,2] }) → 相等
// 只有真正回到自身祖先（a = []; a.push(a)）才会输出 "[circular]" 标记；两侧同样的
// 环会得到同样的标记文本，即"同构的环视为相等"，这与结构化比较的直觉一致。
function canonical(value, seen = new Set()) {
  // 注意：这里必须用**不截断**的序列化，否则超长值会被 describe 的 MAX_TEXT 截成
  // 相同前缀而误判为相等。
  if (value === null || typeof value !== 'object') {
    return typeof value === 'string' ? JSON.stringify(value) : String(value)
  }
  if (seen.has(value)) return '"[circular]"'
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      return `[${value.map((item) => canonical(item, seen)).join(',')}]`
    }
    const keys = Object.keys(value).sort()
    const body = keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key], seen)}`).join(',')
    return `{${body}}`
  } finally {
    // 关键：数组分支过去没有出栈，导致"同一个数组出现在两个字段里"被当成循环引用，
    // 进而把等价结构判成不等。统一在 finally 里出栈，两条分支都不会漏。
    seen.delete(value)
  }
}

function deepEqualValues(a, b) {
  try {
    return canonical(a) === canonical(b)
  } catch {
    return a === b
  }
}

// 失败原因的可读性补强：两个值只有尾部不同（常见于哈希、长 SQL、长路径）时，
// describe() 会被 240 字符的截断抹成"看起来一样"。这里用不截断的规范串定位首个
// 差异偏移，并只展示差异附近的一小段，保证失败原因真的能定位问题。
function differenceHint(expected, actual) {
  try {
    const left = canonical(actual)
    const right = canonical(expected)
    if (left === right) return ''
    const max = Math.min(left.length, right.length)
    let offset = 0
    while (offset < max && left[offset] === right[offset]) offset += 1
    const from = Math.max(0, offset - 12)
    const window = (text) =>
      `${from > 0 ? '…' : ''}${text.slice(from, offset + 28)}${offset + 28 < text.length ? '…' : ''}`
    return `（前 ${offset} 个字符相同，差异自偏移 ${offset} 起：期望 ${window(right)} / 实际 ${window(left)}）`
  } catch {
    return ''
  }
}

// ---- 汇总（纯函数，便于 runner 直接调用） ----

export function summarize(input) {
  const records = Array.isArray(input) ? input : (input?.records ?? [])
  let pass = 0
  let fail = 0
  let skip = 0
  const duplicates = []
  const seen = new Map()

  for (const record of records) {
    if (record.status === STATUS.PASS) pass += 1
    else if (record.status === STATUS.FAIL) fail += 1
    else if (record.status === STATUS.SKIP) skip += 1
    else fail += 1 // 未知状态一律按失败处理：不认识的记录不许变成 PASS

    const key = `${record.group ?? ''}\u0000${record.name}`
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    if (count === 2) duplicates.push(record.group ? `${record.group} / ${record.name}` : record.name)
  }

  const assertions = pass + fail
  const errors = Array.isArray(input) ? 0 : (input?.errors?.length ?? 0)
  const exitCode = fail > 0 || errors > 0 ? EXIT_FAIL : EXIT_OK
  const status = fail > 0 || errors > 0 ? STATUS.FAIL : assertions === 0 ? 'EMPTY' : 'PASS'

  return Object.freeze({
    stage: Array.isArray(input) ? '' : (input?.stage ?? ''),
    scenario: Array.isArray(input) ? '' : (input?.scenario ?? ''),
    suite: Array.isArray(input) ? '' : (input?.name ?? ''),
    assertions,
    pass,
    fail,
    skip,
    errors,
    duplicates: Object.freeze(duplicates),
    exitCode,
    status,
    ok: status === 'PASS',
  })
}

// 四要素一行：执行断言数 = PASS + FAIL；SKIP 与异常另行列出，绝不并入 PASS。
export function formatSummary(summary) {
  const head = [summary.stage, summary.scenario, summary.suite].filter(Boolean).join(' · ')
  const line =
    `执行断言 ${summary.assertions}（PASS ${summary.pass} + FAIL ${summary.fail}）` +
    ` · SKIP ${summary.skip} · 异常 ${summary.errors} · 状态 ${summary.status}` +
    ` · exit=${summary.exitCode}`
  return head ? `${head} · ${line}` : line
}

// ---- 套件 ----

export function createSuite(options = {}) {
  const stage = typeof options.stage === 'string' ? options.stage : ''
  const scenario = typeof options.scenario === 'string' ? options.scenario : ''
  const name = typeof options.name === 'string' ? options.name : 'suite'

  const records = []
  const errors = []
  const lines = []
  let seq = 0

  const header = [stage, scenario, name].filter(Boolean).join(' · ')
  if (header) lines.push(header)

  function record(status, group, assertionName, detail) {
    const safeName =
      typeof assertionName === 'string' && assertionName.trim() !== ''
        ? assertionName
        : '（未命名断言 · 调用方必须提供断言名）'
    const safeDetail = detail === undefined || detail === null ? '' : String(detail)
    const entry = Object.freeze({
      seq: ++seq,
      group: group || '',
      name: safeName,
      status,
      detail: safeDetail,
    })
    records.push(entry)

    const tag = group ? `[${group}] ` : ''
    const tail = safeDetail ? ` — ${safeDetail}` : ''
    if (status === STATUS.PASS) lines.push(`${STATUS.PASS}  ${seq}  ${tag}${safeName}${tail}`)
    else if (status === STATUS.SKIP) lines.push(`${STATUS.SKIP}  ${seq}  ${tag}${safeName} — ${safeDetail}`)
    else lines.push(`${STATUS.FAIL}  ${seq}  ${tag}${safeName}${tail}`)
    return entry
  }

  function makeAdder(group) {
    const pass = (assertionName, detail) => record(STATUS.PASS, group, assertionName, detail)

    const fail = (assertionName, detail) => record(STATUS.FAIL, group, assertionName, detail)

    // SKIP 必须带原因（README §3：SKIP 必须写明原因）。缺原因按 FAIL 记账，
    // 这样"因为没写原因而被降级"不会被误读成"跳过所以没问题是绿的"。
    const skip = (assertionName, reason) => {
      const text = typeof reason === 'string' ? reason.trim() : ''
      if (text === '') {
        return record(STATUS.FAIL, group, assertionName, 'SKIP 缺少原因（SKIP 必须写明原因）')
      }
      return record(STATUS.SKIP, group, assertionName, text)
    }

    const ok = (assertionName, condition, detail) =>
      condition ? pass(assertionName, detail) : fail(assertionName, detail ?? '条件为假')

    const equal = (assertionName, actual, expected, detail) => {
      if (Object.is(actual, expected)) return pass(assertionName, detail)
      const reason = `期望 ${describe(expected)}，实际 ${describe(actual)}${differenceHint(expected, actual)}`
      return fail(assertionName, detail ? `${reason} — ${detail}` : reason)
    }

    const notEqual = (assertionName, actual, unexpected, detail) => {
      if (!Object.is(actual, unexpected)) return pass(assertionName, detail)
      const reason = `期望不等于 ${describe(unexpected)}，实际相等`
      return fail(assertionName, detail ? `${reason} — ${detail}` : reason)
    }

    const deepEqual = (assertionName, actual, expected, detail) => {
      if (deepEqualValues(actual, expected)) return pass(assertionName, detail)
      const reason = `期望 ${describe(expected)}，实际 ${describe(actual)}${differenceHint(expected, actual)}`
      return fail(assertionName, detail ? `${reason} — ${detail}` : reason)
    }

    const match = (assertionName, value, pattern, detail) => {
      const text = typeof value === 'string' ? value : describe(value)
      if (pattern instanceof RegExp && pattern.test(text)) return pass(assertionName, detail)
      const reason = `期望匹配 ${String(pattern)}，实际 ${truncate(text)}`
      return fail(assertionName, detail ? `${reason} — ${detail}` : reason)
    }

    // 显式失败：给"这一条本来就该失败"的场景用（例如检测到不该出现的对象）。
    const mustFail = (assertionName, detail) => fail(assertionName, detail ?? '显式失败')

    // run：捕获抛出并记账。这不是"吞掉"——原始 error 保存在 errors 里，summary 的
    // errors 计数必然把 exit 推到 1，且 detail 写明类型与消息。
    // options.allowEmpty=true 允许执行块内不产生断言（纯准备步骤）；默认要求至少一条，
    // 否则记 FAIL，防止"空跑被当成通过"。
    const run = async (assertionName, body, runOptions = {}) => {
      const allowEmpty = runOptions.allowEmpty === true
      const rethrow = runOptions.rethrow === true
      const before = records.length
      try {
        const value = await body()
        if (!allowEmpty && records.length === before) {
          fail(assertionName, '执行块内没有产生任何断言（如为纯准备步骤请显式传 allowEmpty: true）')
        }
        return value
      } catch (error) {
        errors.push(Object.freeze({ group: group || '', name: assertionName, error }))
        record(STATUS.FAIL, group, assertionName, `抛出异常：${describeError(error)}`)
        if (rethrow) throw error
        return undefined
      }
    }

    const section = (title) => {
      const text = typeof title === 'string' && title.trim() !== '' ? title.trim() : '（未命名小节）'
      lines.push(`-- ${group ? `[${group}] ` : ''}${text} --`)
      return text
    }

    return Object.freeze({
      name: group || '',
      pass,
      fail,
      skip,
      ok,
      equal,
      notEqual,
      deepEqual,
      match,
      mustFail,
      run,
      section,
    })
  }

  const root = makeAdder('')

  const summarizeCurrent = () => summarize({ stage, scenario, name, records, errors })

  return Object.freeze({
    ...root,
    stage,
    scenario,
    suite: name,
    // 子分组：共享同一份账本，只多一个 group 标签，避免各分组各算一套总数。
    group(groupName) {
      const label = typeof groupName === 'string' ? groupName.trim() : ''
      return makeAdder(label)
    },
    get records() {
      return Object.freeze([...records])
    },
    get errors() {
      return Object.freeze([...errors])
    },
    count(groupName) {
      const target = typeof groupName === 'string' ? groupName : null
      const subset = target === null ? records : records.filter((item) => item.group === target)
      return summarize(subset)
    },
    summary() {
      return summarizeCurrent()
    },
    report() {
      const summary = summarizeCurrent()
      const out = [...lines]
      out.push('')
      out.push(`总量 ${summary.assertions} 条执行断言：PASS ${summary.pass} / FAIL ${summary.fail}`)
      out.push(`SKIP ${summary.skip} 条（未执行，不计入执行断言数）· 异常 ${summary.errors} 条`)
      if (summary.duplicates.length > 0) {
        out.push(`重复断言名 ${summary.duplicates.length} 个：${summary.duplicates.join('；')}`)
      }
      if (summary.status === 'EMPTY') {
        out.push('警告：本次没有执行任何断言（EMPTY 不是通过）')
      }
      out.push(formatSummary(summary))
      return Object.freeze({
        lines: Object.freeze(out),
        text: out.join('\n'),
        summary,
      })
    },
    toJSON() {
      const summary = summarizeCurrent()
      return {
        stage,
        scenario,
        suite: name,
        records: records.map((item) => ({ ...item })),
        errors: errors.map((item) => ({
          group: item.group,
          name: item.name,
          type: item.error instanceof Error ? item.error.name : typeof item.error,
          code: item.error instanceof Error ? (item.error.code ?? null) : null,
          message: item.error instanceof Error ? item.error.message : describe(item.error),
          stack: item.error instanceof Error ? (item.error.stack ?? null) : null,
        })),
        summary: { ...summary },
      }
    },
    // 让原始异常继续往上抛（保留栈），用于"套件内部出错即中止"的运行模式。
    throwIfFailed() {
      if (errors.length > 0) throw errors[0].error
      const summary = summarizeCurrent()
      if (summary.fail > 0) {
        throw new AssertionFailure(`${summary.fail} 条断言失败`, { code: 'SUITE_FAILED' })
      }
      return summary
    },
  })
}

export default createSuite