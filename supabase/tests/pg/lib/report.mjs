#!/usr/bin/env node
// PRH · S06 报告渲染（脱敏）
//
// 职责：把一次执行的事实渲染成两份等价产物 —— `s06-report.md`（人读）与
// `s06-report.json`（机器读）。本文件不做任何判定、不连接数据库、不起子进程。
//
// 脱敏规则（硬性）：
//   1. 任何口令、token、连接串一律不得进入报告：渲染前统一过 scrub()
//   2. 绝对路径中的用户目录替换为 <WORKDIR>（避免把本机用户名带进仓库）
//   3. authenticator 口令在字段上只允许出现 `***`
//
// 报告必须自带 `out_of_scope`：不允许读者把 S06 的结论外推到 JWT / PostgREST /
// service_role API / 并发同 request_id / Supabase L4 这些未验证边界。

export const TRUST_BOUNDARY_NOTE =
  '本场景的 A/B 两条会话由执行器以 authenticator 登录并显式设置 request.jwt.claim.sub，' +
  '这是在**模拟可信层**（PostgREST / Supabase API 在验签后注入 claim），' +
  '**不构成**「伪造 JWT 被数据库拒绝」的证据；claim 的可信性由 API 层负责，本场景不覆盖。'

export const OUT_OF_SCOPE = [
  'JWT 签名伪造 / 验签失败路径（PostgREST / Supabase API 层）——未验证',
  'PostgREST 的 role 切换与 claims 注入顺序——未验证',
  'service_role 经 HTTP API 绕过 RLS 的路径——未验证',
  '并发同一 request_id 的两个事务（唯一索引 + ON CONFLICT 竞争）——未验证',
  'Supabase 托管 L4 行为——未验证',
]

export const LIFECYCLE = Object.freeze({
  PASS_CLEANED: 'PASS_CLEANED',
  PASS_TEARDOWN_FAILED: 'PASS_TEARDOWN_FAILED',
  HARD_STOP_RETAINED: 'HARD_STOP_RETAINED',
  FAIL_RETAINED: 'FAIL_RETAINED',
  INFRA_ABORTED_CLEANED: 'INFRA_ABORTED_CLEANED',
  INFRA_ABORTED_RETAINED: 'INFRA_ABORTED_RETAINED',
})

const scrub = (value) => {
  if (typeof value !== 'string') return value
  return value
    .replace(/[A-Za-z]:\\Users\\[^\\\s]+/g, '<WORKDIR>')
    .replace(/\/mnt\/c\/Users\/[^/\s]+/g, '<WORKDIR>')
    .replace(/(PGPASSWORD|password|passwd|token|secret)\s*[:=]\s*\S+/gi, '$1=***')
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/g, 'postgres://***')
}

const scrubDeep = (value) => {
  if (typeof value === 'string') return scrub(value)
  if (Array.isArray(value)) return value.map(scrubDeep)
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const [key, inner] of Object.entries(value)) {
      out[key] = scrubDeep(inner)
    }
    return out
  }
  return value
}

const cell = (value) => {
  const text = value === null || value === undefined ? '' : String(value)
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ')
}

const renderAssertions = (assertions) => {
  const head = '| # | 断言 | 名称 | 步 | 身份 | 判定 | 观测 |\n| --- | --- | --- | --- | --- | --- | --- |'
  const rows = assertions.map(
    (item, index) =>
      '| ' +
      String(index + 1) +
      ' | ' +
      cell(item.id) +
      ' | ' +
      cell(item.name) +
      ' | ' +
      cell(item.step) +
      ' | ' +
      cell(item.identity) +
      ' | ' +
      cell(item.result) +
      ' | ' +
      cell(item.observed) +
      ' |',
  )
  return [head, ...rows].join('\n')
}

export const renderMarkdown = (report) => {
  const lines = []
  const push = (...items) => lines.push(...items)

  push('# S06 双用户隔离 · 执行报告（' + report.environment + '）', '')
  push('> 本报告由仓库内执行器生成；`tested_commit_sha` 是被测提交，与生成报告的提交可能不同。', '')

  push('## 1. 绑定信息', '')
  push('| 项 | 值 |', '| --- | --- |')
  push('| tested_commit_sha | `' + report.tested_commit_sha + '` |')
  push('| 检出目录 | `' + report.clean_checkout.path + '` |')
  push('| 检出 HEAD | `' + report.clean_checkout.head + '` |')
  push('| 检出洁净 | ' + (report.clean_checkout.porcelain_empty ? '是（porcelain 为空）' : '否（本轮为未提交的本地补丁）') + ' |')
  push('| 本地补丁 SHA-256 | `' + (report.clean_checkout.patch?.sha256 ?? 'n/a') + '`（' + String(report.clean_checkout.patch?.present ?? '-') + '/' + String(report.clean_checkout.patch?.files ?? '-') + ' 个文件） |')
  push('| 数据库版本 | ' + report.db_version.server_version + '（server_version_num=' + report.db_version.server_version_num + '） |')
  push('| 集群 | ' + report.cluster.name + ' · 端口 ' + report.cluster.port + ' · 数据目录 `' + report.cluster.data_directory + '` |')
  push('| 数据库 | `' + report.database + '` |')
  push('| RUNID 标记 | `' + report.cluster.marker + '` = `' + report.cluster.run_id + '` |')
  push('| 执行时间 | ' + report.started_at + ' → ' + report.finished_at + ' |')
  push('')

  push('## 2. 闸门（G1 实例身份 / G2 库身份 / G3 写入前复核）', '')
  push('| 闸门 | 结果 | 端口(current_setting) | 数据目录 | server_version_num | 大版本匹配 | 库名 |')
  push('| --- | --- | --- | --- | --- | --- | --- |')
  for (const gate of report.gates) {
    push(
      '| ' +
        gate.id +
        ' | ' +
        gate.result +
        ' | ' +
        cell(gate.port) +
        ' | ' +
        cell(gate.data_directory) +
        ' | ' +
        cell(gate.server_version_num) +
        ' | ' +
        cell(gate.major_matches) +
        ' | ' +
        cell(gate.database) +
        ' |',
    )
  }
  push('')
  push('> 端口核验一律使用 `current_setting(\'port\')::int`；socket 连接下 `inet_server_port()` 为 NULL，不参与判定。', '')

  push('## 3. 环境自证（不计入 S06 成绩）', '')
  push('| 项 | 结果 |', '| --- | --- |')
  push('| bootstrap pre | ' + report.env_selfcheck.bootstrap_pre + ' |')
  push('| 迁移 0001–0005 | ' + report.env_selfcheck.migrations + ' |')
  push('| bootstrap post-0005（§6.4 mid） | ' + report.env_selfcheck.bootstrap_post + ' |')
  push('| verify_security.sql（48 条） | ' + report.env_selfcheck.verify_security + ' |')
  push('')

  push('## 4. 28 条断言', '')
  push(renderAssertions(report.assertions), '')
  push(
    '**计数**：total=' +
      report.counts.total +
      ' passed=' +
      report.counts.passed +
      ' failed=' +
      report.counts.failed +
      ' skipped=' +
      report.counts.skipped +
      '（通过判据：28 PASS / 0 FAIL / 0 SKIP）',
    '',
  )

  push('## 5. 清理与残留核查', '')
  push('| 项 | 前缀残留 | 全局计数 | 基线 |', '| --- | --- | --- | --- |')
  for (const row of report.residue.rows) {
    push('| ' + row.table + ' | ' + row.prefix + ' | ' + row.global + ' | ' + row.baseline + ' |')
  }
  push('')
  push('0005 状态复核：' + report.state_after.summary, '')

  push('## 6. 身份路径自证', '')
  push('| 会话 | session_user | current_user | auth.uid() |', '| --- | --- | --- | --- |')
  for (const proof of report.session_proof) {
    push('| ' + proof.session + ' | ' + proof.session_user + ' | ' + proof.current_user + ' | ' + proof.uid + ' |')
  }
  push('')

  push('## 7. 收尾', '')
  push('| 项 | 值 |', '| --- | --- |')
  push('| lifecycle_ending | **' + report.lifecycle_ending + '** |')
  push('| 归属复核（五项） | ' + report.teardown.identity_verified + ' |')
  push('| pg_dropcluster | ' + report.teardown.drop_result + ' |')
  push('| 拆除后 pg_lsclusters | ' + report.teardown.cluster_after + ' |')
  push('')

  push('## 8. 边界声明', '')
  push('- ' + TRUST_BOUNDARY_NOTE)
  push('- 未验证项（不得据本报告判 PASS）：')
  for (const item of OUT_OF_SCOPE) {
    push('  - ' + item)
  }
  push('')

  return lines.join('\n')
}

export const buildReport = (input) => scrubDeep(input)

export const renderJson = (report) => JSON.stringify(report, null, 2) + '\n'