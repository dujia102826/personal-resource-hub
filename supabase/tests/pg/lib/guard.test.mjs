#!/usr/bin/env node
// PRH · 安全闸门单元测试（阶段 P1 · 第二轮修订）
//
// 纯函数测试：不连接数据库、不读文件、不起子进程、不依赖环境变量。
// 所有输入都由本文内部构造，可在任何机器上重复运行。
//
// 重要声明（不得省略）：本文件全绿只证明**判定逻辑正确**。
// `runner.mjs` 未引用 guard，P1 不具备真实执行能力，
// 因此不能表述为「runner 已受闸门保护」。
//
// 输出格式与既有套件一致：逐条 PASS / FAIL，末尾 `n/n checks passed`；
// 有任一 FAIL 时退出码为 1。

import {
  ACK_NAME,
  ACK_VALUE,
  ALLOWED_ARGS,
  ALLOWED_HOSTS,
  CLIENT_ENV_VARS,
  CREDENTIAL_ENV_VARS,
  DBNAME_PATTERN,
  DECISION_KEYS,
  EXECUTION_FLAG,
  EXIT_ALLOW,
  EXIT_REFUSE,
  FORBIDDEN_ENV_VARS,
  PLATFORM_ENV_VARS,
  PORT_MAX,
  PORT_MIN,
  PREFLIGHT_IS_AUTHORIZATION,
  REAL_EXECUTION_SUPPORTED,
  RESERVED_PORTS,
  TARGET_ENV_VARS,
  decideAck,
  decideArgs,
  decideEnvironment,
  decideExecution,
  decideExecutionArgs,
  decideMode,
  decidePreflight,
  decideTarget,
  describeDecision,
  parseExecutionArgs,
} from './guard.mjs'

let total = 0
let failed = 0

const report = (ok, name, detail) => {
  total += 1
  if (ok) {
    console.log('PASS  ' + name)
    return
  }
  failed += 1
  console.log('FAIL  ' + name + (detail ? ' — ' + detail : ''))
}

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)

const check = (name, actual, expected) => {
  report(same(actual, expected), name, '期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual))
}

// 判定结果不是预期对象时用固定哨兵代替，避免断言本身抛异常。
const safe = (decision) =>
  decision === null || typeof decision !== 'object'
    ? { ok: 'INVALID', code: 'INVALID', reason: 'INVALID', exitCode: 'INVALID', mode: 'INVALID' }
    : decision

const checkRefuse = (name, decision, reason) => {
  const value = safe(decision)
  check(name, [value.ok, value.code, value.reason, value.exitCode], [false, 'REFUSE', reason, EXIT_REFUSE])
}

const checkAllow = (name, decision, mode) => {
  const value = safe(decision)
  check(name, [value.ok, value.code, value.reason, value.detail, value.exitCode, value.mode], [
    true,
    'ALLOW',
    null,
    null,
    EXIT_ALLOW,
    mode,
  ])
}

const validTarget = (overrides = {}) => ({
  host: '127.0.0.1',
  port: PORT_MIN,
  database: 'prh_pgtest_s01',
  user: 'prh_migrator',
  ...overrides,
})

const envWithAck = (extra = {}) => ({ [ACK_NAME]: ACK_VALUE, ...extra })

// ===========================================================================
// 0 · 阶段能力声明：执行能力存在 ≠ 已授权；预检查仍不是授权
// ===========================================================================

check('REAL_EXECUTION_SUPPORTED 为 true（执行器已入库）', REAL_EXECUTION_SUPPORTED, true)
check('PREFLIGHT_IS_AUTHORIZATION 恒为 false（预检查不等于授权）', PREFLIGHT_IS_AUTHORIZATION, false)
check(
  '前置检查通过时的 mode 恰为 preflight（不是 execution / run）',
  safe(decidePreflight({ env: envWithAck(), target: validTarget() })).mode,
  'preflight',
)
check(
  '前置检查 ok=true 仍不携带授权语义（授权开关恒 false，执行能力开关为 true）',
  [safe(decidePreflight({ env: envWithAck(), target: validTarget() })).code, PREFLIGHT_IS_AUTHORIZATION, REAL_EXECUTION_SUPPORTED],
  ['ALLOW', false, true],
)
check(
  '前置检查的子判定都不属于执行模式',
  [decideArgs(['--plan']), decideArgs(['--help']), decideEnvironment({}), decideTarget(validTarget()), decideAck(envWithAck()), decidePreflight({ env: envWithAck(), target: validTarget() })]
    .map((decision) => decision.mode)
    .filter((mode) => mode === 'execution' || mode === 'run' || mode === 'execute'),
  [],
)

// ===========================================================================
// 1 · 危险环境变量（42 个变量：37 libpq + 5 平台，逐个独立拒绝测试）
// ===========================================================================

for (const name of TARGET_ENV_VARS) {
  checkRefuse('环境含 ' + name + ' 时拒绝（连接目标类）', decideEnvironment({ [name]: 'x' }), 'ENV_FORBIDDEN_VAR')
}

for (const name of CREDENTIAL_ENV_VARS) {
  checkRefuse('环境含 ' + name + ' 时拒绝（凭据与传输安全类）', decideEnvironment({ [name]: 'x' }), 'ENV_FORBIDDEN_VAR')
}

for (const name of CLIENT_ENV_VARS) {
  checkRefuse('环境含 ' + name + ' 时拒绝（客户端配置目录类）', decideEnvironment({ [name]: 'x' }), 'ENV_FORBIDDEN_VAR')
}

for (const name of PLATFORM_ENV_VARS) {
  checkRefuse('环境含 ' + name + ' 时拒绝（平台连接串类）', decideEnvironment({ [name]: 'x' }), 'ENV_FORBIDDEN_VAR')
}

check(
  'libpq 关键连接变量全部纳入黑名单',
  [
    'PGHOST',
    'PGHOSTADDR',
    'PGPORT',
    'PGDATABASE',
    'PGUSER',
    'PGSERVICE',
    'PGSERVICEFILE',
    'PGOPTIONS',
    'PGSSLMODE',
    'PGREQUIREAUTH',
    'PGSSLCERTMODE',
    'PGSSLNEGOTIATION',
    'PGSYSCONFDIR',
    'PGLOCALEDIR',
  ].filter((name) => !FORBIDDEN_ENV_VARS.includes(name)),
  [],
)
checkRefuse('环境含 PGREQUIREAUTH 时拒绝（PG16/PG17 强认证变量）', decideEnvironment({ PGREQUIREAUTH: 'scram-sha-256' }), 'ENV_FORBIDDEN_VAR')
checkRefuse('环境含 PGSSLCERTMODE 时拒绝（PG16/PG17 证书模式）', decideEnvironment({ PGSSLCERTMODE: 'require' }), 'ENV_FORBIDDEN_VAR')
checkRefuse('环境含 PGSSLNEGOTIATION 时拒绝（PG17 协商方式）', decideEnvironment({ PGSSLNEGOTIATION: 'direct' }), 'ENV_FORBIDDEN_VAR')
check(
  '分组条数与总条数一致（12 / 22 / 3 / 5 = 42）',
  [TARGET_ENV_VARS.length, CREDENTIAL_ENV_VARS.length, CLIENT_ENV_VARS.length, PLATFORM_ENV_VARS.length, FORBIDDEN_ENV_VARS.length],
  [12, 22, 3, 5, 42],
)
check('黑名单条目无重复', new Set(FORBIDDEN_ENV_VARS).size, FORBIDDEN_ENV_VARS.length)
check('黑名单条目总数（PG16/PG17 覆盖范围）', FORBIDDEN_ENV_VARS.length, 42)
checkAllow('干净环境通过环境闸门', decideEnvironment({}), 'env')
checkAllow('干净环境即使没有 ACK 也通过环境闸门（ACK 是独立闸门）', decideEnvironment({ PATH: '/usr/bin' }), 'env')
checkRefuse('环境传入 null 时拒绝', decideEnvironment(null), 'ENV_NOT_OBJECT')
checkRefuse('环境传入字符串时拒绝', decideEnvironment('PGHOST=127.0.0.1'), 'ENV_NOT_OBJECT')

// ===========================================================================
// 2 · 主机
// ===========================================================================

checkRefuse('主机为 Supabase 域名时拒绝', decideTarget(validTarget({ host: 'db.example.supabase.co' })), 'HOST_NOT_ALLOWLISTED')
checkRefuse('主机为 localhost 时拒绝（受 hosts 解析影响）', decideTarget(validTarget({ host: 'localhost' })), 'HOST_NOT_ALLOWLISTED')
checkRefuse('主机为 0.0.0.0 时拒绝', decideTarget(validTarget({ host: '0.0.0.0' })), 'HOST_NOT_ALLOWLISTED')
checkRefuse('主机为内网 IP 时拒绝', decideTarget(validTarget({ host: '10.0.0.5' })), 'HOST_NOT_ALLOWLISTED')
checkRefuse('主机含上跳路径时拒绝', decideTarget(validTarget({ host: '/var/run/../etc/passwd' })), 'HOST_NOT_ALLOWLISTED')
checkRefuse('主机为 Windows 路径时拒绝', decideTarget(validTarget({ host: 'C:\\pg\\data' })), 'HOST_NOT_ALLOWLISTED')
checkAllow('主机 127.0.0.1 放行', decideTarget(validTarget()), 'target')
checkAllow('主机 ::1 放行', decideTarget(validTarget({ host: '::1' })), 'target')
checkAllow('绝对 socket 路径放行', decideTarget(validTarget({ host: '/var/run/postgresql' })), 'target')
check('允许的主机清单只有两个 loopback 字面量', ALLOWED_HOSTS.slice(), ['127.0.0.1', '::1'])

// ===========================================================================
// 3 · 端口
// ===========================================================================

checkRefuse('端口 5432 为保留端口，拒绝', decideTarget(validTarget({ port: 5432 })), 'PORT_RESERVED')
checkRefuse('端口 54322 为 Supabase 本地端口，拒绝', decideTarget(validTarget({ port: 54322 })), 'PORT_RESERVED')
checkRefuse('端口 55440 为既有 verify 集群，拒绝', decideTarget(validTarget({ port: 55440 })), 'PORT_RESERVED')
checkRefuse('端口 55433 为既有 spike 集群，拒绝', decideTarget(validTarget({ port: 55433 })), 'PORT_RESERVED')
check(
  '所有保留端口都必须被拒绝（6/6）',
  RESERVED_PORTS.filter((port) => decideTarget(validTarget({ port })).reason !== 'PORT_RESERVED'),
  [],
)
checkRefuse('端口低于专用区间时拒绝', decideTarget(validTarget({ port: 55000 })), 'PORT_OUT_OF_RANGE')
checkRefuse('端口高于专用区间时拒绝', decideTarget(validTarget({ port: 70000 })), 'PORT_OUT_OF_RANGE')
checkRefuse('端口为字符串时拒绝（不做隐式转换）', decideTarget(validTarget({ port: '55500' })), 'PORT_NOT_INTEGER')
checkRefuse('端口为小数时拒绝', decideTarget(validTarget({ port: 55500.5 })), 'PORT_NOT_INTEGER')
checkRefuse('端口为 NaN 时拒绝', decideTarget(validTarget({ port: Number.NaN })), 'PORT_NOT_INTEGER')
checkAllow('端口区间下界放行', decideTarget(validTarget({ port: PORT_MIN })), 'target')
checkAllow('端口区间上界放行', decideTarget(validTarget({ port: PORT_MAX })), 'target')
check('端口专用区间为 55500–55599', [PORT_MIN, PORT_MAX], [55500, 55599])

// ===========================================================================
// 4 · 数据库名
// ===========================================================================

checkRefuse('库名 postgres 拒绝', decideTarget(validTarget({ database: 'postgres' })), 'DBNAME_NOT_ALLOWED')
checkRefuse('库名为既有验证库时拒绝', decideTarget(validTarget({ database: 'prh_pg17_0005_verify' })), 'DBNAME_NOT_ALLOWED')
checkRefuse('库名大写拒绝', decideTarget(validTarget({ database: 'PRH_PGTEST_S01' })), 'DBNAME_NOT_ALLOWED')
checkRefuse('库名只有前缀没有后缀时拒绝', decideTarget(validTarget({ database: 'prh_pgtest_' })), 'DBNAME_NOT_ALLOWED')
checkRefuse('库名带分号时拒绝', decideTarget(validTarget({ database: 'prh_pgtest_s01;drop' })), 'DBNAME_NOT_ALLOWED')
checkRefuse('库名后缀超过 32 字符时拒绝', decideTarget(validTarget({ database: 'prh_pgtest_' + 'a'.repeat(33) })), 'DBNAME_NOT_ALLOWED')
checkAllow('库名后缀 32 字符时放行', decideTarget(validTarget({ database: 'prh_pgtest_' + 'a'.repeat(32) })), 'target')
checkAllow('库名带下划线时放行', decideTarget(validTarget({ database: 'prh_pgtest_s05_replay' })), 'target')
check('库名白名单正则与实现一致', DBNAME_PATTERN.source, '^prh_pgtest_[a-z0-9_]{1,32}$')

// ===========================================================================
// 5 · 目标完整性
// ===========================================================================

checkRefuse('缺少整个目标时拒绝', decideTarget(null), 'TARGET_MISSING')
checkRefuse('未传参时拒绝', decideTarget(), 'TARGET_MISSING')
checkRefuse('缺少主机字段时拒绝', decideTarget({ port: PORT_MIN, database: 'prh_pgtest_s01', user: 'u' }), 'TARGET_INCOMPLETE')
checkRefuse('缺少用户字段时拒绝', decideTarget({ host: '127.0.0.1', port: PORT_MIN, database: 'prh_pgtest_s01' }), 'TARGET_INCOMPLETE')
checkRefuse('用户名为空串时拒绝', decideTarget(validTarget({ user: '' })), 'TARGET_INCOMPLETE')
checkRefuse('用户名含空白时拒绝', decideTarget(validTarget({ user: 'prh migrator' })), 'USER_INVALID')
check('缺少主机时 detail 指名字段', safe(decideTarget({ port: PORT_MIN, database: 'prh_pgtest_s01', user: 'u' })).detail, 'host')
check('缺少用户时 detail 指名字段', safe(decideTarget({ host: '127.0.0.1', port: PORT_MIN, database: 'prh_pgtest_s01' })).detail, 'user')

// ===========================================================================
// 6 · 确认标记
// ===========================================================================

checkRefuse('缺少确认标记时拒绝', decideAck({}), 'ACK_MISSING')
checkRefuse('确认标记为大写时拒绝', decideAck({ [ACK_NAME]: 'YES' }), 'ACK_INVALID')
checkRefuse('确认标记为 true 时拒绝', decideAck({ [ACK_NAME]: 'true' }), 'ACK_INVALID')
checkRefuse('确认标记为 1 时拒绝', decideAck({ [ACK_NAME]: '1' }), 'ACK_INVALID')
checkRefuse('确认标记带尾空格时拒绝', decideAck({ [ACK_NAME]: 'yes ' }), 'ACK_INVALID')
checkRefuse('确认标记为空串时拒绝', decideAck({ [ACK_NAME]: '' }), 'ACK_INVALID')
checkAllow('确认标记精确为 yes 时放行', decideAck(envWithAck()), 'ack')
check('确认标记变量名固定', ACK_NAME, 'PRH_PGTEST_ACK')
check('确认标记取值固定', ACK_VALUE, 'yes')

// ===========================================================================
// 7 · 参数语法（含重复与共存规则）
// ===========================================================================

checkRefuse('无参数时拒绝', decideArgs([]), 'ARG_MISSING')
checkRefuse('参数为非数组时拒绝', decideArgs(null), 'ARG_MISSING')
checkRefuse('未知参数 --pg16 拒绝', decideArgs(['--pg16']), 'ARG_UNKNOWN')
checkRefuse('不存在的执行参数 --run 拒绝', decideArgs(['--run']), 'ARG_UNKNOWN')
checkRefuse('计划模式混入未知参数时拒绝', decideArgs(['--plan', '--pg16']), 'ARG_UNKNOWN')
checkRefuse('非字符串参数时拒绝', decideArgs([1]), 'ARG_UNKNOWN')
checkRefuse('重复 --plan 时拒绝', decideArgs(['--plan', '--plan']), 'ARG_DUPLICATE')
checkRefuse('重复 -h 时拒绝', decideArgs(['-h', '-h']), 'ARG_DUPLICATE')
checkRefuse('--help 与 -h 互为别名，同时出现按重复拒绝', decideArgs(['--help', '-h']), 'ARG_DUPLICATE')
checkAllow('--plan 放行计划模式', decideArgs(['--plan']), 'plan')
checkAllow('--help 放行帮助', decideArgs(['--help']), 'help')
checkAllow('-h 放行帮助', decideArgs(['-h']), 'help')
checkAllow('--plan 与 --help 共存时按帮助优先（帮助不执行任何动作）', decideArgs(['--plan', '--help']), 'help')
check('参数白名单固定为三项', ALLOWED_ARGS.slice(), ['--plan', '--help', '-h'])
checkAllow('decideMode 与 decideArgs 行为一致', decideMode(['--plan']), 'plan')

// ===========================================================================
// 8 · 前置检查：计划/帮助模式绝不放行执行意图
// ===========================================================================

checkRefuse('前置检查拒绝 --plan（计划模式不是执行模式）', decidePreflight({ argv: ['--plan'], env: envWithAck(), target: validTarget() }), 'MODE_NOT_EXECUTABLE')
checkRefuse('前置检查拒绝 --help', decidePreflight({ argv: ['--help'], env: envWithAck(), target: validTarget() }), 'MODE_NOT_EXECUTABLE')
checkRefuse('前置检查拒绝 -h', decidePreflight({ argv: ['-h'], env: envWithAck(), target: validTarget() }), 'MODE_NOT_EXECUTABLE')
checkRefuse('前置检查拒绝 --plan 与 --help 共存', decidePreflight({ argv: ['--plan', '--help'], env: envWithAck(), target: validTarget() }), 'MODE_NOT_EXECUTABLE')
checkRefuse('前置检查遇到空 argv 时报缺参', decidePreflight({ argv: [], env: envWithAck(), target: validTarget() }), 'ARG_MISSING')
checkRefuse('前置检查遇到未知参数时报未知', decidePreflight({ argv: ['--run'], env: envWithAck(), target: validTarget() }), 'ARG_UNKNOWN')
check('前置检查被拒时 detail 记录被拒模式', safe(decidePreflight({ argv: ['--plan'] })).detail, 'plan')
checkRefuse(
  '顺序：环境优先于目标与确认标记',
  decidePreflight({ argv: null, env: { PGHOST: 'db.example.supabase.co' }, target: null }),
  'ENV_FORBIDDEN_VAR',
)
checkRefuse('顺序：目标优先于确认标记', decidePreflight({ argv: null, env: {}, target: null }), 'TARGET_MISSING')
checkRefuse(
  '顺序：目标不完整优先于确认标记',
  decidePreflight({ argv: null, env: {}, target: { host: '127.0.0.1', port: PORT_MIN, database: 'prh_pgtest_s01' } }),
  'TARGET_INCOMPLETE',
)
checkRefuse('顺序：目标合规后检查确认标记', decidePreflight({ argv: null, env: {}, target: validTarget() }), 'ACK_MISSING')
checkAllow('前置检查全合规时只返回 preflight（不返回执行许可）', decidePreflight({ argv: null, env: envWithAck(), target: validTarget() }), 'preflight')
checkAllow('前置检查未提供 argv 时跳过参数闸门', decidePreflight({ env: envWithAck(), target: validTarget() }), 'preflight')

// ===========================================================================
// 9 · 契约：形状、不可变、确定性、日志格式
// ===========================================================================

check('放行对象键集合与顺序固定', Object.keys(decideArgs(['--plan'])).slice(), DECISION_KEYS.slice())
check('拒绝对象键集合同样固定', Object.keys(decideTarget(null)).slice(), DECISION_KEYS.slice())
check('判定对象被冻结（调用方无法篡改结论）', Object.isFrozen(decidePreflight({ argv: null, env: {}, target: null })), true)
check(
  '同一输入重复调用结果完全相同（无隐藏状态）',
  JSON.stringify(decideTarget(validTarget())),
  JSON.stringify(decideTarget(validTarget())),
)
check('describeDecision 对放行给出 mode', describeDecision(decideArgs(['--plan'])), 'ALLOW · mode=plan')
check(
  'describeDecision 对拒绝给出 reason 与 detail',
  describeDecision(decideTarget(validTarget({ port: 5432 }))),
  'REFUSE · mode=target · reason=PORT_RESERVED · detail=5432',
)
check('describeDecision 对非法输入给出固定值', describeDecision(undefined), 'INVALID_DECISION')

// ===========================================================================
// 10 · 异常输入契约：公开函数永不抛异常，统一转成 INPUT_INVALID
// ===========================================================================

checkRefuse(
  '抛异常的 getter 被捕获为 INPUT_INVALID',
  decideTarget({
    get host() {
      throw new Error('boom-getter')
    },
  }),
  'INPUT_INVALID',
)
checkRefuse(
  '抛异常的 toString 被捕获为 INPUT_INVALID',
  decideArgs([
    {
      toString() {
        throw new Error('boom-tostring')
      },
    },
  ]),
  'INPUT_INVALID',
)
checkRefuse(
  'Proxy 陷阱抛异常被捕获为 INPUT_INVALID',
  decideEnvironment(
    new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw new Error('boom-proxy')
        },
      },
    ),
  ),
  'INPUT_INVALID',
)
check(
  'describeDecision 内部异常也转成固定值',
  describeDecision({
    ok: false,
    mode: 'target',
    reason: 'X',
    detail: {
      toString() {
        throw new Error('boom-detail')
      },
    },
  }),
  'INPUT_INVALID',
)
// 敏感样例：模拟未来异常消息里可能夹带的连接串、口令与主机名。
const SENSITIVE_MESSAGE = 'connect failed: postgres://prh_migrator:S3cr3t-Pa55@10.0.0.5:5432/prh_prod'

const sensitiveDecision = decideEnvironment(
  new Proxy(
    {},
    {
      getOwnPropertyDescriptor() {
        throw new Error(SENSITIVE_MESSAGE)
      },
    },
  ),
)

checkRefuse('异常路径稳定转为 INPUT_INVALID', sensitiveDecision, 'INPUT_INVALID')
check('异常被捕获时 detail 固定为 redacted（不公开原始消息）', safe(sensitiveDecision).detail, 'redacted')
check(
  '公开判定结果不含异常消息中的口令 / 主机 / 库名',
  ['S3cr3t-Pa55', '10.0.0.5', 'prh_prod', 'prh_migrator'].filter((needle) => JSON.stringify(sensitiveDecision).includes(needle)),
  [],
)
check(
  'describeDecision 的异常输出同样不含敏感片段',
  ['S3cr3t-Pa55', '10.0.0.5'].filter((needle) =>
    describeDecision({
      ok: false,
      mode: 'env',
      reason: 'X',
      detail: {
        toString() {
          throw new Error(SENSITIVE_MESSAGE)
        },
      },
    }).includes(needle),
  ),
  [],
)
check('原始值输入不抛异常并且被拒绝', [decideTarget(0).reason, decideTarget('x').reason, decideTarget(true).reason], [
  'TARGET_MISSING',
  'TARGET_MISSING',
  'TARGET_MISSING',
])

// ===========================================================================
// 11 · detail 不回显用户输入值（敏感标记负向断言）
// ===========================================================================
//
// 目的：拒绝结果的 detail 只放固定字段标识（'argument' / 'host' / 'database' /
// 'user' / 'ack'），或端口数值。用带明显标记的输入验证：拒绝原因不变，
// 但原始值不出现在判定对象与日志行里。

const LEAK = 'PRH_LEAK_MARK_9f3c'

// --- 11.1 参数 ---
const leakArg = decideArgs(['--' + LEAK])
checkRefuse('未知参数的拒绝原因不变', leakArg, 'ARG_UNKNOWN')
check('未知参数的 detail 是固定字段标识', safe(leakArg).detail, 'argument')
check('未知参数拒绝结果 JSON 不含原始输入值', JSON.stringify(leakArg).includes(LEAK), false)
check('未知参数 describeDecision 不含原始输入值', describeDecision(leakArg).includes(LEAK), false)
check('重复参数的 detail 是固定字段标识', safe(decideArgs(['--plan', '--plan'])).detail, 'argument')
check('--help 与 -h 重复的 detail 是固定字段标识', safe(decideArgs(['--help', '-h'])).detail, 'argument')
checkRefuse('重复 -h 仍按 ARG_DUPLICATE 拒绝', decideArgs(['-h', '-h']), 'ARG_DUPLICATE')

// --- 11.2 主机 ---
const leakHost = LEAK + '.example.com'
const hostDecision = decideTarget(validTarget({ host: leakHost }))
checkRefuse('非法主机的拒绝原因不变', hostDecision, 'HOST_NOT_ALLOWLISTED')
check('非法主机的 detail 是固定字段标识', safe(hostDecision).detail, 'host')
check('非法主机拒绝结果 JSON 不含主机名', JSON.stringify(hostDecision).includes(LEAK), false)
check('非法主机 describeDecision 不含主机名', describeDecision(hostDecision).includes(LEAK), false)

const socketDecision = decideTarget(validTarget({ host: '/' + LEAK + '/../sock' }))
checkRefuse('含上跳的 socket 路径仍按 HOST_NOT_ALLOWLISTED 拒绝', socketDecision, 'HOST_NOT_ALLOWLISTED')
check('含上跳 socket 路径的 detail 是固定字段标识', safe(socketDecision).detail, 'host')
check('含上跳 socket 路径的拒绝结果 JSON 不含原始路径', JSON.stringify(socketDecision).includes(LEAK), false)

// --- 11.3 数据库名 ---
const leakDb = 'prh_pgtest_' + LEAK
const dbDecision = decideTarget(validTarget({ database: leakDb }))
checkRefuse('非法库名的拒绝原因不变', dbDecision, 'DBNAME_NOT_ALLOWED')
check('非法库名的 detail 是固定字段标识', safe(dbDecision).detail, 'database')
check('非法库名拒绝结果 JSON 不含库名', JSON.stringify(dbDecision).includes(LEAK), false)
check('非法库名 describeDecision 不含库名', describeDecision(dbDecision).includes(LEAK), false)

// --- 11.4 用户名 ---
const leakUser = LEAK + ' migrator'
const userDecision = decideTarget(validTarget({ user: leakUser }))
checkRefuse('含空白的用户名仍按 USER_INVALID 拒绝', userDecision, 'USER_INVALID')
check('非法用户名的 detail 是固定字段标识', safe(userDecision).detail, 'user')
check('非法用户名拒绝结果 JSON 不含用户名', JSON.stringify(userDecision).includes(LEAK), false)
check('非法用户名 describeDecision 不含用户名', describeDecision(userDecision).includes(LEAK), false)

// --- 11.5 确认标记 ---
const ackDecision = decideAck({ [ACK_NAME]: 'yes-' + LEAK })
checkRefuse('错误 ACK 的拒绝原因不变', ackDecision, 'ACK_INVALID')
check('错误 ACK 的 detail 是固定字段标识', safe(ackDecision).detail, 'ack')
check('错误 ACK 拒绝结果 JSON 不含原始值', JSON.stringify(ackDecision).includes(LEAK), false)
check('错误 ACK describeDecision 不含原始值', describeDecision(ackDecision).includes(LEAK), false)

// --- 11.6 端口保持数值 detail（本轮不扩大修改范围）---
check('端口保留表拒绝仍保留数值 detail', safe(decideTarget(validTarget({ port: 5432 }))).detail, '5432')
check('端口越界拒绝仍保留数值 detail', safe(decideTarget(validTarget({ port: 70000 }))).detail, '70000')

// --- 11.7 汇总：六类拒绝结果都不携带敏感标记 ---
check(
  '六类拒绝结果的 JSON 中都不出现敏感标记',
  [leakArg, hostDecision, socketDecision, dbDecision, userDecision, ackDecision].filter((decision) =>
    JSON.stringify(decision).includes(LEAK),
  ),
  [],
)
check(
  '六类拒绝结果的日志行中都不出现敏感标记',
  [leakArg, hostDecision, socketDecision, dbDecision, userDecision, ackDecision].filter((decision) =>
    describeDecision(decision).includes(LEAK),
  ),
  [],
)

// --- 12. 执行闸门（阶段 P10：S06 双会话执行入口）---
// 这一节只测"形态判定 + 四道子闸门的串联顺序"，不建立任何连接。
const execBase = [
  EXECUTION_FLAG,
  '--scenario=S06',
  '--pg-major=16',
  '--port=' + String(PORT_MIN),
  '--database=prh_pgtest_s06',
  '--cluster=prhs06',
  '--data-dir=/var/lib/postgresql/16/prhs06',
  '--marker=/var/lib/postgresql/16/prhs06/PRH_S06_run1',
  '--run-id=run1',
  '--report-dir=/tmp/s06-report',
]

const execTarget = (overrides = {}) =>
  validTarget({ port: PORT_MIN, database: 'prh_pgtest_s06', user: 'authenticator', ...overrides })

checkRefuse('执行模式：空参数按 ARG_MISSING 拒绝', decideExecutionArgs([]), 'ARG_MISSING')
checkRefuse('执行模式：只给 --plan 不构成执行意图', decideExecutionArgs(['--plan']), 'EXECUTE_FLAG_MISSING')
checkRefuse('执行模式：缺 --scenario 按 SCENARIO_MISSING 拒绝', decideExecutionArgs([EXECUTION_FLAG]), 'SCENARIO_MISSING')
checkRefuse(
  '执行模式：未支持场景按 SCENARIO_NOT_SUPPORTED 拒绝',
  decideExecutionArgs([EXECUTION_FLAG, '--scenario=S07']),
  'SCENARIO_NOT_SUPPORTED',
)
checkRefuse(
  '执行模式：非整数端口按 PORT_NOT_INTEGER 拒绝',
  decideExecutionArgs([EXECUTION_FLAG, '--scenario=S06', '--port=abc']),
  'PORT_NOT_INTEGER',
)
checkRefuse(
  '执行模式：非法大版本按 PG_MAJOR_INVALID 拒绝',
  decideExecutionArgs([EXECUTION_FLAG, '--scenario=S06', '--pg-major=15']),
  'PG_MAJOR_INVALID',
)
checkRefuse(
  '执行模式：未知参数按 ARG_UNKNOWN 拒绝',
  decideExecutionArgs([EXECUTION_FLAG, '--scenario=S06', '--force']),
  'ARG_UNKNOWN',
)
checkRefuse(
  '执行模式：空取值按 ARG_VALUE_EMPTY 拒绝',
  decideExecutionArgs([EXECUTION_FLAG, '--scenario=S06', '--report-dir=']),
  'ARG_VALUE_EMPTY',
)
checkRefuse(
  '执行模式：重复参数按 ARG_DUPLICATE 拒绝',
  decideExecutionArgs([EXECUTION_FLAG, '--scenario=S06', '--scenario=S06']),
  'ARG_DUPLICATE',
)
checkRefuse(
  '执行模式：重复 --execute 按 EXECUTE_FLAG_DUPLICATE 拒绝',
  decideExecutionArgs([EXECUTION_FLAG, EXECUTION_FLAG, '--scenario=S06']),
  'EXECUTE_FLAG_DUPLICATE',
)
checkAllow(
  '执行模式：完整参数 + 合法环境 + 合法目标 + ACK 时放行到 execute',
  decideExecution({ argv: execBase, env: envWithAck(), target: execTarget() }),
  'execute',
)
checkRefuse(
  '执行模式：缺 ACK 仍拒绝（执行能力存在不等于已授权）',
  decideExecution({ argv: execBase, env: {}, target: execTarget() }),
  'ACK_MISSING',
)
checkRefuse(
  '执行模式：环境含 PGPASSWORD 仍拒绝',
  decideExecution({ argv: execBase, env: envWithAck({ PGPASSWORD: 'x' }), target: execTarget() }),
  'ENV_FORBIDDEN_VAR',
)
checkRefuse(
  '执行模式：目标主机非 loopback 仍拒绝',
  decideExecution({ argv: execBase, env: envWithAck(), target: execTarget({ host: '10.0.0.1' }) }),
  'HOST_NOT_ALLOWLISTED',
)
checkRefuse(
  '执行模式：端口越出 55500–55599 仍拒绝',
  decideExecution({ argv: execBase, env: envWithAck(), target: execTarget({ port: 55416 }) }),
  'PORT_OUT_OF_RANGE',
)
checkRefuse(
  '执行模式：库名缺 prh_pgtest_ 前缀仍拒绝',
  decideExecution({ argv: execBase, env: envWithAck(), target: execTarget({ database: 'prh_s06' }) }),
  'DBNAME_NOT_ALLOWED',
)
checkRefuse('执行模式：argv 为 null 按 ARG_MISSING 拒绝', decideExecution({ env: envWithAck(), target: execTarget() }), 'ARG_MISSING')
check(
  '执行模式：判定结果的键集合与既有决策一致（不新增授权字段）',
  Object.keys(safe(decideExecution({ argv: execBase, env: envWithAck(), target: execTarget() }))),
  DECISION_KEYS,
)
check(
  '执行模式：parseExecutionArgs 取出全部取值参数',
  [
    parseExecutionArgs(execBase)['run-id'],
    parseExecutionArgs(execBase)['pg-major'],
    parseExecutionArgs(execBase).cluster,
    parseExecutionArgs(execBase).database,
  ],
  ['run1', '16', 'prhs06', 'prh_pgtest_s06'],
)
check('执行模式的 describeDecision 不含口令形态文本', describeDecision(decideExecution({ argv: execBase, env: envWithAck(), target: execTarget() })).includes('***'), false)

console.log('')
console.log(total - failed + '/' + total + ' checks passed')

if (failed > 0) {
  process.exitCode = 1
}
