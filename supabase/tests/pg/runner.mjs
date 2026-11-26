#!/usr/bin/env node
// PRH · 真实 PostgreSQL 安全测试入口
//
// 阶段 P0：只实现计划模式。
// 计划模式把分层、场景编号、证据等级与统计口径写到标准输出，然后正常退出：
//   - 没有任何网络或本地连接
//   - 没有读取环境变量、配置文件或凭据
//   - 没有启动子进程
//   - 没有执行任何语句
// 真实执行能力属于阶段 P2 之后的工作，必须先经过安全闸门（阶段 P1）批准。
//
// 编号约定（三套编号互不混用）：
//   阶段   P0, P1, P2 …  实施步骤
//   场景   S01 … S06     真实 PostgreSQL 测试场景
//   历史   T1 … T8       既有的真实 PG17 手工验证记录（无落盘脚本）
//
// 用法：
//   npm run test:pg -- --plan
//   npm run test:pg -- --help

const PLAN_ONLY = true

const USAGE = [
  'PRH 真实 PostgreSQL 安全测试入口（阶段 P0）',
  '',
  '用法：',
  '  npm run test:pg -- --plan     打印分层与场景计划（阶段 P0 唯一受支持的模式）',
  '  npm run test:pg -- --help     打印本帮助',
  '',
  '阶段 P0 不支持任何真实执行模式；未知参数会被拒绝（退出码 2）。',
].join('\n')

const LAYERS = [
  {
    id: 'L0',
    name: '纯逻辑测试',
    entry: 'npm run test:unit',
    environment: '无数据库（纯函数与前端逻辑）',
    grade: '仅对自身范围有效',
    status: 'READY',
  },
  {
    id: 'L1',
    name: 'PGlite 内存库测试',
    entry: 'npm run test:db / test:db:all',
    environment: 'PGlite 内存实例（会话恒为 superuser）',
    grade: '不能作为角色 / ACL / definer 的安全证据',
    status: 'READY',
  },
  {
    id: 'L2',
    name: '真实 PostgreSQL 测试',
    entry: 'npm run test:pg',
    environment: '真实 PostgreSQL 实例（尚未配置目标）',
    grade: '可实现的安全证据来源，通过后才成立',
    status: 'PLANNED / NOT IMPLEMENTED',
  },
  {
    id: 'L3',
    name: 'PostgreSQL 16 兼容性测试',
    entry: 'npm run test:pg -- --pg16',
    environment: '真实 PostgreSQL 16 实例（尚未配置目标）',
    grade: 'PG16 结论的唯一来源',
    status: 'PLANNED / NOT VERIFIED',
  },
  {
    id: 'L4',
    name: 'Supabase 真实环境测试',
    entry: '（无入口，需单独授权）',
    environment: '真实 Supabase 项目',
    grade: '生产验收的唯一来源',
    status: 'OUT OF SCOPE',
  },
]

const SCENARIOS = [
  {
    id: 'S01',
    file: 'scenarios/01-first-apply.mjs',
    covers: 'T1 / T2',
    stage: 'P2',
    executor: 'prh_migrator（CREATEROLE · NOSUPERUSER · 真实登录）',
    goal: '0005 首次应用成功；采集隐式成员残留（admin=t / inherit=f / set=f）',
  },
  {
    id: 'S02',
    file: 'scenarios/02-escalation.mjs',
    covers: 'T3',
    stage: 'P3',
    executor: 'prh_migrator（非 superuser 会话）',
    goal: '残留 ADMIN → 自授 SET → 取得 writer 身份（期望复现提权）',
    status: 'SPEC ONLY（脚本已就位，PLAN ONLY，未执行）',
  },
  {
    id: 'S03',
    file: 'scenarios/03-cleanup.mjs',
    covers: 'T4 / T5',
    stage: 'P3',
    executor:
      'postgres（普通 REVOKE，期望因依赖失败 → 状态不变核对 → REVOKE CASCADE 清理）→ prh_migrator（收敛后提权尝试，期望被拒）',
    goal:
      'B1 检验原始 ADMIN 授权及其下游依赖（非 superuser 撤销权限）：必须 failed 于 dependent privileges exist；' +
      'B1 之后核对原始授权与自授记录仍在才允许 B2；CASCADE 后按来源逐项验证两种授权均已消失，并完成 A1–A6 收敛',
    deviation:
      'B1 身份修订（2026-11-25）：B1 由 postgres 执行，刻意绕开权限检查，只留依赖图一个变量；' +
      'B1 成功 / 其它错误 / 状态不符一律停止，不自动执行 B2。',
    status: 'SPEC ONLY（脚本已就位，PLAN ONLY，未执行）',
  },
  {
    id: 'S04',
    file: 'scenarios/04-rollback.mjs',
    covers: 'T6 / T6b',
    stage: 'P4',
    executor: 'prh_migrator（期望失败）→ postgres（期望成功）',
    goal:
      '非 superuser 回滚必须失败且事务完整回滚（失败步按前置状态记录，见 deviation）；' +
      'superuser 回滚全项还原',
    deviation:
      'A1 修订（2026-11-25）：失败步不再钉死为 R4(b)。本集群 prior_function_owner = prh_migrator = 执行者，' +
      'R4(b) 的 grant <prior owner> 变成自授，T6 里的 permission denied 不必然复现；cleanup 之后该尝试必然先死在 R4(a)' +
      '（缺 ADMIN）。场景必须记录实际 errcode 与步号，禁止套用历史步号。',
    status: 'SPEC ONLY（脚本已就位，PLAN ONLY，未执行）',
  },
  {
    id: 'S05',
    file: 'scenarios/05-replay.mjs',
    covers: 'T7-A / T7-B',
    stage: 'P5',
    executor: 'prh_migrator（期望被拒）→ postgres（期望成功）',
    goal:
      'cleanup 后重放：S2 拒绝非 superuser（缺 ADMIN → 42501）；superuser 重放成功、S9 通过、' +
      'reverted_at 归零且 prior_function_owner 不被覆盖、不产生新残留（补 S4/S9 真实环境复验）',
    status:
      'SPEC ONLY（脚本已就位，PLAN ONLY，未接入 runner 执行）；真实 PostgreSQL 正向重放已由人工 psql 批次完成' +
      '（L3，见 P5 报告）；S9 负向反证已由人工批次在真实 PG17 上执行并通过（L3）；L1 版本仍在（replay_accounting_negative.test.mjs）',
  },
  {
    id: 'S06',
    file: 'scenarios/06-dual-user.mjs',
    covers: 'T8',
    stage: 'P6',
    executor: 'authenticator → authenticated（双会话）',
    goal: '双用户隔离、跨用户写 0 行、归属字段与主体来源不可伪造、同一 request_id 幂等同 id',
    status:
      'SPEC ONLY（脚本已就位，PLAN ONLY，未执行）：authenticator 双会话、S06-01…S06-06 共 19 步 / 28 条断言；' +
      'L0 自洽性套件 dual_user_spec.test.mjs（72 项）已接入 npm run test:unit；真实双会话执行需 P6 单独授权',
  },
]

const STAGES = [
  { id: 'P0', scope: '测试入口与分层文档（本次）', scenarios: '—', status: 'THIS TURN' },
  { id: 'P1', scope: '安全闸门与负向用例（纯函数，无连接）', scenarios: '—', status: 'PLANNED' },
  { id: 'P2', scope: '一次性集群 + 平台基座 + 首次应用', scenarios: 'S01', status: 'PLANNED' },
  { id: 'P3', scope: '提权复现 + CASCADE 清理与收敛', scenarios: 'S02, S03', status: 'PLANNED' },
  {
    id: 'P4',
    scope: '回滚（非 superuser 失败 / superuser 还原）',
    scenarios: 'S04',
    status: '已人工执行（S04 PASS，不走 runner；脚本仍 SPEC ONLY）',
  },
  {
    id: 'P5',
    scope: '记账修复真实环境复验（cleanup 后重放）',
    scenarios: 'S05',
    status: '部分完成：真实 PG 正向重放 L3 已人工执行；S9 负向反证仅 L1',
  },
  {
    id: 'P6',
    scope: '双用户隔离',
    scenarios: 'S06',
    status: 'SPEC ONLY：脚本 + L0 自洽性套件已交付；真实双会话执行未授权',
  },
  { id: 'P7', scope: 'PostgreSQL 16 兼容性', scenarios: 'S01–S06（子集）', status: 'BLOCKED：缺 PG16 环境' },
  { id: 'P8', scope: 'verify_security.sql 更新与核对', scenarios: '—', status: 'PLANNED / NOT AUTHORIZED' },
  { id: 'P9', scope: 'CI 接入与自动化', scenarios: '—', status: 'PLANNED / NOT AUTHORIZED' },
]

const KNOWN_GAPS = [
  '历史 T1–T8 的真实 PostgreSQL 证据尚未脚本化，也没有落盘日志；目前仅有会话记录。',
  '0005 的 S4 记账修复与 S9 自检闸门：PGlite 正向重放（rollback_0005.test.mjs）与负向反证' +
    '（replay_accounting_negative.test.mjs：把 UPSERT 改成 do nothing，断言 P0001 且零残留）均已实现，均属 **L1**；' +
    '真实 PostgreSQL 上的**正向**重放已在 17/prhverify 人工执行并通过（**L3**，见 P5 报告），' +
    '**负向**反证尚未在真实 PostgreSQL 执行（L3 待授权）。',
  'PostgreSQL 16 兼容性没有任何实例证据；既有真实结论全部来自 17.12。',
  'Supabase 真实环境的服务器版本、平台角色属性与 PostgREST schema cache 均未检查。',
  '场景 S02 / S03 / S04 / S05 目前只有 PLAN ONLY 脚本（supabase/tests/pg/scenarios/），脚本本身均未接入 runner 执行；' +
    '其中 S04 / S05 的等价步骤已在 17/prhverify 上由人工 psql 批次执行（S04 PASS、S05 正向 PASS），' +
    '但该执行不经过 runner，脚本仍是 SPEC ONLY。' +
    'S04 的失败步已按 A1 修订：本集群 prior_function_owner = prh_migrator = 执行者，' +
    'T6 的 "R4(b) permission denied" 不能原样套用。',
  'S06 需要**双会话**（authenticator ×2 + postgres），runner 目前没有会话原语：' +
    '它只有 --plan，不起连接也不起子进程。最小扩展方案见 scenarios/06-dual-user.mjs 的 runnerSupport 字段' +
    '（lib/session.mjs + lib/dual.mjs + 受 guard 约束的执行开关），**未实现**，--plan 输出保持不变。' +
    'S06 的 L0 自洽性由 dual_user_spec.test.mjs 守住（105 项），但它只证明 SPEC 与源码一致，不产生任何 L2 证据。' +
    '第二轮审查已把「客户端能否伪造 claim」移出 S06（改列 PostgREST/API 信任链路，未验证），S06-05 只保留归属字段伪造与 RPC 主体来源两条可验证路径。',
  'authenticator 是内部接入层凭据（能替任意用户声明 claim），口令不在仓库里，也不得下发给普通 APP 用户；' +
    '客户端能否伪造 JWT claim 属 PostgREST / Supabase API 信任链路测试，S06 不覆盖（见 scenarios/06-dual-user.mjs 的 trustBoundary / outOfScope）。' +
    'S06 的 L2 执行因此还依赖"已设置口令 + pg_hba 允许 127.0.0.1 口令认证"这两项环境事实，' +
    '本轮未检查（本轮禁止连接数据库）。',
]

const STATS_RULES = [
  '静态断言点 = 源码中 check()/expectFailure()/assert.* 的调用点数量，只用于规模参考。',
  '执行断言数 = 本次运行实际到达的断言数量（含循环与 helper 内部）。',
  'PASS / FAIL / SKIP 是执行断言的分项结果；SKIP 必须写明原因。',
  '禁止把静态断言点当作运行断言数量，也禁止只报"全绿"而不报四项分项。',
]

const bar = (char) => char.repeat(72)

const printLine = (label, value) => {
  console.log('  ' + label.padEnd(20, ' ') + ': ' + value)
}

const printNumbering = () => {
  console.log('')
  console.log('编号约定（三套编号互不混用）')
  console.log(bar('-'))
  console.log('  阶段 : P0, P1, P2 …            实施步骤')
  console.log('  场景 : S01 … S06               真实 PostgreSQL 测试场景')
  console.log('  历史 : T1 … T8                 既有真实 PG17 手工验证记录（无落盘脚本）')
  console.log('  引用示例：阶段 P2 · 场景 S01 · 覆盖历史 T1/T2')
}

const printLayers = () => {
  console.log('')
  console.log('分层与入口')
  console.log(bar('-'))
  for (const layer of LAYERS) {
    console.log('  [' + layer.id + '] ' + layer.name + '    status=' + layer.status)
    printLine('入口', layer.entry)
    printLine('环境', layer.environment)
    printLine('证据级', layer.grade)
  }
}

const printStages = () => {
  console.log('')
  console.log('阶段计划（阶段编号与场景编号分开）')
  console.log(bar('-'))
  for (const stage of STAGES) {
    console.log(
      '  [' + stage.id + '] ' + stage.scope + '    scenarios=' + stage.scenarios + '    status=' + stage.status
    )
  }
}

const printScenarios = () => {
  console.log('')
  console.log('计划中的真实 PostgreSQL 场景')
  console.log(bar('-'))
  for (const scenario of SCENARIOS) {
    console.log(
      '  [' + scenario.id + '] ' + scenario.file + '    covers=' + scenario.covers + '    stage=' + scenario.stage
    )
    printLine('执行者', scenario.executor)
    printLine('目标', scenario.goal)
    if (scenario.deviation) {
      printLine('修订', scenario.deviation)
    }
    printLine('状态', scenario.status === undefined ? 'PLANNED / NOT IMPLEMENTED' : scenario.status)
  }
}

const printGaps = () => {
  console.log('')
  console.log('已知缺口（任何报告都必须与这些缺口一起引用）')
  console.log(bar('-'))
  KNOWN_GAPS.forEach((gap, index) => {
    console.log('  ' + (index + 1) + '. ' + gap)
  })
}

const printStatsRules = () => {
  console.log('')
  console.log('统计口径（后续报告必须四项分开）')
  console.log(bar('-'))
  STATS_RULES.forEach((rule) => {
    console.log('  - ' + rule)
  })
}

const printPlan = () => {
  console.log(bar('='))
  console.log('PRH 数据库测试 · 计划模式（PLAN ONLY）')
  console.log(bar('='))
  printLine('mode', 'PLAN ONLY')
  printLine('current_stage', 'P0（测试入口与分层文档，本次）')
  printLine('real_target', 'NOT CONFIGURED — 未定义任何主机 / 端口 / 角色 / 数据库名')
  printLine('connection', 'none')
  printLine('subprocesses', 'none')
  printLine('环境与凭据读取', 'none')
  printLine('语句执行', 'none')
  printLine('plan_only_flag', String(PLAN_ONLY))
  printNumbering()
  printLayers()
  printStages()
  printScenarios()
  printGaps()
  printStatsRules()
  console.log('')
  console.log('下一步（需要单独批准）')
  console.log(bar('-'))
  console.log('  阶段 P1 安全闸门与负向用例（纯函数，无连接）')
  console.log('  阶段 P2 一次性集群 + 平台基座 + 场景 S01')
  console.log('  阶段 P3–P6 场景 S02–S06（其中阶段 P5 完成记账修复的真实环境复验）')
  console.log('  阶段 P7 PostgreSQL 16 兼容性（缺 PG16 环境）')
  console.log('  阶段 P8–P9 仅列入规划，不代表已授权实施')
  console.log('')
  console.log(
    'PLAN_RESULT: plan_only=1 connections=0 subprocesses=0 statements=0 ' +
      'stages_planned=' +
      STAGES.length +
      ' scenarios_planned=' +
      SCENARIOS.length +
      ' scenarios_spec_only=' +
      SCENARIOS.filter((scenario) => scenario.status !== undefined).length +
      ' scenarios_implemented=0'
  )
  console.log('EXIT: 0')
}

const refuse = (message) => {
  console.error('Refusing: ' + message)
  console.error('')
  console.error(USAGE)
  process.exitCode = 2
}

const main = (argv) => {
  if (argv.length === 0) {
    refuse('阶段 P0 只支持计划模式；请显式传入 --plan。')
    return
  }

  const unknown = argv.filter((arg) => arg !== '--plan' && arg !== '--help' && arg !== '-h')
  if (unknown.length > 0) {
    refuse('不支持的参数：' + unknown.join(' ') + '（阶段 P0 没有真实执行能力）')
    return
  }

  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE)
    process.exitCode = 0
    return
  }

  printPlan()
  process.exitCode = 0
}

main(process.argv.slice(2))
