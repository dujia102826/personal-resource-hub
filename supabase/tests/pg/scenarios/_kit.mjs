#!/usr/bin/env node
// PRH · 场景脚本共用渲染层（纯函数，零 import）
//
// 定位：`supabase/tests/pg/scenarios/*.mjs` 的**唯一**共用件。
// 与 `lib/guard.mjs` 相同的纪律：
//   - 不读 process.env、不读文件、不连接数据库、不起子进程、不执行任何语句
//   - 只做三件事：渲染计划、渲染断言清单、把停止策略压成可引用的一行
//
// 边界声明（必须与实现一起引用）：
//   1. 本文件**没有**任何执行能力：`EXECUTION_SUPPORTED` 恒为 false。
//   2. 场景脚本里的 SQL 一律是 `sql` 字段里的**文本**，不是被调用的语句。
//      它们由未来阶段（另行授权）的执行器读取并交给 psql，本层永不执行。
//   3. 渲染结果只进标准输出，不落盘、不外发。

export const EXECUTION_SUPPORTED = false

// 停止策略：任何一条命中即停止，不重试、不绕过、不"顺手修复"。
export const STOP = Object.freeze({
  ON_ASSERT_FAIL: '任一断言 FAIL → 立即停止，保留完整日志与现场',
  ON_UNEXPECTED_ERROR: '出现未在预期内的错误码 → 立即停止，记录 errcode + message + 语句',
  ON_EXPECTED_FAILURE_MISSING: '预期失败但没有失败 → 立即停止（不得改写成"通过"）',
  ON_PRECONDITION_MISS: '前置条件不成立 → 立即停止（不得跳过前置继续跑）',
  NO_RETRY: '不自动重试、不重放、不降级断言',
  NO_REPAIR: '不执行任何补救性 GRANT / REVOKE / SET ROLE / 手工修改',
  NO_SUPERUSER_SUBSTITUTE: '不得用 superuser 代跑本该由非 superuser 执行的步骤',
})

const bar = (char) => char.repeat(78)
const pad = (label) => String(label).padEnd(14, ' ')

const line = (label, value) => console.log('  ' + pad(label) + ': ' + value)

export const section = (title) => {
  console.log('')
  console.log(title)
  console.log(bar('-'))
}

// 一条断言的渲染：id / 名称 / 期望 / 判定口径
export const printAssertions = (assertions) => {
  for (const item of assertions) {
    console.log('  [' + item.id + '] ' + item.name)
    line('期望', item.expect)
    if (item.evidence) {
      line('取证', item.evidence)
    }
    if (item.onFail) {
      line('失败处理', item.onFail)
    }
  }
}

// 一步的渲染：身份 / 语句 / 预期 / 断言 ids
export const printSteps = (steps) => {
  for (const step of steps) {
    console.log('  ' + step.id + '  ' + step.title + '    identity=' + step.identity)
    if (step.sql) {
      console.log('      sql: ' + step.sql.replace(/\s+/g, ' ').trim())
    }
    line('预期', step.expect)
    if (step.assertions && step.assertions.length > 0) {
      line('断言', step.assertions.join(', '))
    }
  }
}

// 场景整体渲染
export const printScenario = (spec) => {
  console.log(bar('='))
  console.log('PRH 场景计划 · ' + spec.id + ' · ' + spec.title + '（PLAN ONLY）')
  console.log(bar('='))
  line('mode', 'PLAN ONLY')
  line('stage', spec.stage)
  line('covers', spec.covers)
  line('execution', 'none（本文件不连接、不执行、不起子进程）')
  line('EXECUTION_SUPPORTED', String(EXECUTION_SUPPORTED))
  line('requiresApproval', spec.requiresApproval)

  section('执行身份')
  for (const identity of spec.identities) {
    console.log('  - ' + identity.id + '：' + identity.description)
  }

  section('前置条件（不成立即停止）')
  for (const pre of spec.preconditions) {
    console.log('  [' + pre.id + '] ' + pre.name)
    line('判定', pre.expect)
    line('取证', pre.evidence)
  }

  section('步骤与语句（SQL 仅为文本，由未来执行器驱动）')
  printSteps(spec.steps)

  section('断言清单')
  printAssertions(spec.assertions)

  section('禁止事项')
  for (const forbidden of spec.forbidden) {
    console.log('  - ' + forbidden)
  }

  section('停止策略')
  for (const key of Object.keys(STOP)) {
    console.log('  - ' + STOP[key])
  }
  if (spec.stopPolicy && spec.stopPolicy.length > 0) {
    for (const extra of spec.stopPolicy) {
      console.log('  - ' + extra)
    }
  }

  const counts = {
    preconditions: spec.preconditions.length,
    steps: spec.steps.length,
    assertions: spec.assertions.length,
    staticAssertionPoints: spec.assertions.length,
  }
  console.log('')
  console.log(
    'PLAN_RESULT: scenario=' +
      spec.id +
      ' plan_only=1 connections=0 subprocesses=0 statements=0' +
      ' preconditions=' +
      counts.preconditions +
      ' steps=' +
      counts.steps +
      ' static_assertion_points=' +
      counts.staticAssertionPoints,
  )
  console.log('EXIT: 0')
}

// 直接运行时的入口判定：只有文件名匹配才算"被当作脚本执行"，
// 被 import 时不打印任何东西（保持可测试性）。
export const runIfMain = (spec, filename) => {
  const invoked = process.argv[1] === undefined ? '' : String(process.argv[1])
  if (invoked.endsWith(filename)) {
    printScenario(spec)
  }
}