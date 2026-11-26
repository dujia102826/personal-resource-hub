#!/usr/bin/env node
// PRH · 安全闸门（阶段 P1）
//
// 本文件只包含纯函数。它没有任何 import / require：
//   - 不读 process.env（环境由调用方以普通对象传入）
//   - 不读文件、不读配置
//   - 不起子进程、不建立连接、不执行语句
//
// 阶段 P1 的血缘声明（必须与实现一起引用）：
//   1. 本文件仍是**纯判定层**：不读 process.env、不读文件、不起子进程、不建连接。
//   2. `REAL_EXECUTION_SUPPORTED` 现在为 true —— 含义是「仓库内**存在**真实执行入口
//      （S06 双会话）」，**不是**「任何环境下都能跑」：真实执行仍必须逐项通过
//      参数 / 环境 / 目标 / 确认标记四道闸门（见 decideExecution）。
//   3. `decidePreflight()` 的结论**仍然不是授权**：`PREFLIGHT_IS_AUTHORIZATION` 恒为 false。
//   4. `--plan` / `--help` 是计划模式与帮助模式，**绝不放行执行意图**：
//      把它们交给执行闸门会被明确拒绝（`MODE_NOT_EXECUTABLE`）。
//   5. 计划模式（`--plan`）仍然保持零连接 / 零子进程 / 零语句，这一点由 runner 的
//      `plan_only=1 connections=0 subprocesses=0 statements=0` 输出与 L0 断言共同锁定。
//
// 输入契约（异常安全）：
//   - 所有公开判定函数的输入约定为「普通对象 / 普通数组 + 原始值」。
//   - 即便如此，公开函数仍整体包在 try/catch 里：任何内部异常（含抛异常 getter、
//     抛异常 toString、Proxy 陷阱）都会被转成 `REFUSE · reason=INPUT_INVALID`。
//   - 因此这些函数**永不抛异常**，调用方无需 try/catch。
//
// 判定对象契约（键顺序固定，Object.freeze）：
//   { ok, code, reason, detail, exitCode, mode }

// ---- 退出码 ----

export const EXIT_ALLOW = 0
export const EXIT_REFUSE = 2

// ---- 阶段能力开关 ----
//
// true = 仓库内存在真实执行入口（S06 双会话）。它**不**表示「闸门已通过」，
// 也不表示「当前环境允许执行」；放行与否只看 decideExecution() 的逐项判定。

export const REAL_EXECUTION_SUPPORTED = true

// 预检查结果**不是**授权。P2 不得以 decidePreflight().ok 作为启动任何数据库
// 操作的依据；真实执行入口必须在 P2 另行设计，并对参数、环境、目标与授权条件
// 重新做完整检查。
export const PREFLIGHT_IS_AUTHORIZATION = false

// ---- 闸门 1：危险环境变量（libpq 官方清单 + 平台变量） ----
//
// 说明：本闸门是**环境隔离防护**——防止测试进程继承一个已经指向真实库 /
// 真实 Supabase / 隐式凭据来源的 shell。它**不是认证，也不是授权机制**：
// 清空这些变量不会让任何目标变得「被允许」，只是让环境不再自相矛盾。
//
// 分组依据 PostgreSQL 官方 libpq「Environment Variables」文档，覆盖目标版本
// PG16 与 PG17：仅收录会影响「连到哪里、以谁的身份、用什么凭据、会话如何
// 协商」的变量；纯本地化 / 时区类变量不收。
//
// 覆盖范围声明：本清单对齐 PG16 / PG17；**不宣称**覆盖未来版本新增的 PG* 变量。
// 升级到新的大版本时必须重新对照官方文档并同步本清单与测试总数断言。

// 连接目标类：决定主机、端口、库名、角色、服务配置、会话属性。
export const TARGET_ENV_VARS = [
  'PGHOST',
  'PGHOSTADDR',
  'PGPORT',
  'PGDATABASE',
  'PGUSER',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGOPTIONS',
  'PGAPPNAME',
  'PGCONNECT_TIMEOUT',
  'PGTARGETSESSIONATTRS',
  'PGLOADBALANCEHOSTS',
]

// 凭据与传输安全类：口令、证书、TLS/GSS 协商参数。
export const CREDENTIAL_ENV_VARS = [
  'PGPASSWORD',
  'PGPASSFILE',
  'PGSSLMODE',
  'PGREQUIRESSL',
  'PGSSLCOMPRESSION',
  'PGSSLCERT',
  'PGSSLCERTMODE',
  'PGSSLKEY',
  'PGSSLROOTCERT',
  'PGSSLCRL',
  'PGSSLCRLDIR',
  'PGSSLSNI',
  'PGSSLMINPROTOCOLVERSION',
  'PGSSLMAXPROTOCOLVERSION',
  'PGSSLNEGOTIATION',
  'PGREQUIREPEER',
  'PGREQUIREAUTH',
  'PGGSSENCMODE',
  'PGKRBSRVNAME',
  'PGGSSLIB',
  'PGGSSDELEGATION',
  'PGCHANNELBINDING',
]

// 客户端配置目录类：可改变默认服务文件与本地化文件位置。
export const CLIENT_ENV_VARS = ['PGCLIENTENCODING', 'PGSYSCONFDIR', 'PGLOCALEDIR']

// 平台类：Supabase 与通用托管数据库连接串。
export const PLATFORM_ENV_VARS = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_DB_URL',
  'DATABASE_URL',
]

export const FORBIDDEN_ENV_VARS = [
  ...TARGET_ENV_VARS,
  ...CREDENTIAL_ENV_VARS,
  ...CLIENT_ENV_VARS,
  ...PLATFORM_ENV_VARS,
]

// ---- 闸门 2：主机 ----
// 只允许 loopback 字面量与绝对 socket 路径。
// 刻意不收录 'localhost'：它取决于 hosts 解析结果，无法被静态判定落点。

export const ALLOWED_HOSTS = ['127.0.0.1', '::1']
export const SOCKET_PATH_PREFIX = '/'

// ---- 闸门 3：端口 ----
// 本机既有集群与 Supabase 本地端口全部保留；测试集群只允许落在专用区间，
// 避免与 17/main(5432)、17/spike(55433)、17/spike9(55434)、17/verify(55440) 等冲突。

export const RESERVED_PORTS = [5432, 54320, 54322, 55433, 55434, 55440]
export const PORT_MIN = 55500
export const PORT_MAX = 55599

// ---- 闸门 4：数据库名 ----
// 必须带专用前缀，避免任何既有库被误当作一次性测试库。

export const DBNAME_PREFIX = 'prh_pgtest_'
export const DBNAME_PATTERN = /^prh_pgtest_[a-z0-9_]{1,32}$/

// ---- 闸门 5：确认标记 ----
// 必须精确等于 'yes'（大小写敏感、无空白），防止 CI 里误设 true / 1 / TRUE 就放行。
// 同样只是防手滑，不是授权。

export const ACK_NAME = 'PRH_PGTEST_ACK'
export const ACK_VALUE = 'yes'

// ---- 闸门 6：参数 ----
// 阶段 P1 只承认计划模式与帮助模式；**不存在真实执行参数**。

export const ALLOWED_ARGS = ['--plan', '--help', '-h']
export const HELP_ARGS = ['--help', '-h']

// 判定对象的键顺序（同时也是测试断言的顺序基准）。
export const DECISION_KEYS = ['ok', 'code', 'reason', 'detail', 'exitCode', 'mode']

const allow = (mode) =>
  Object.freeze({
    ok: true,
    code: 'ALLOW',
    reason: null,
    detail: null,
    exitCode: EXIT_ALLOW,
    mode,
  })

const refuse = (mode, reason, detail) =>
  Object.freeze({
    ok: false,
    code: 'REFUSE',
    reason,
    detail: detail === undefined ? null : detail,
    exitCode: EXIT_REFUSE,
    mode,
  })

// 异常安全外壳：把任何内部异常转成固定的 INPUT_INVALID。
//
// 刻意**不**把原始 error.message 放进 detail：异常消息可能携带连接串、用户名、
// 主机名、文件路径或凭据片段，一旦进入公开日志或报告就是二次泄露。对外只给
// 固定的 'redacted'，需要定位内部缺陷时依赖受控的错误分类与安全日志。
const guarded = (mode, decide) => {
  try {
    return decide()
  } catch {
    return refuse(mode, 'INPUT_INVALID', 'redacted')
  }
}

// 参数闸门内部实现：
//   1. 非数组或空数组 → ARG_MISSING
//   2. 白名单外或非字符串 → ARG_UNKNOWN
//   3. 同一标志重复出现（含 --help / -h 互为别名）→ ARG_DUPLICATE
//   4. 含帮助标志 → help（帮助优先，且帮助永不执行任何动作）
//   5. 否则 → plan
//
// detail 策略：只放固定字段标识，**不回显用户输入值**。未知参数与重复参数都可能是
// 带敏感信息的字符串（口令、连接串、内部代号），一旦进入日志就是二次泄露，因此
// 统一给 'argument'。
const decideArgsUnguarded = (argv) => {
  if (!Array.isArray(argv) || argv.length === 0) {
    return refuse('args', 'ARG_MISSING', null)
  }

  // 先对非字符串参数做一次字符串化：若其 toString / valueOf 抛异常，异常由外层
  // guarded() 收敛为 INPUT_INVALID（既有异常契约）。字符串化结果**只**用于白名单
  // 判定，**绝不写入 detail**——否则未知参数会把用户输入原样回显到日志里。
  const normalized = argv.map((arg) => (typeof arg === 'string' ? arg : String(arg)))

  const hasUnknown = argv.some(
    (arg, index) => typeof arg !== 'string' || !ALLOWED_ARGS.includes(normalized[index]),
  )
  if (hasUnknown) {
    return refuse('args', 'ARG_UNKNOWN', 'argument')
  }

  const hasRepeated = argv.some((arg, index) => argv.indexOf(arg) !== index)
  const helpCount = argv.filter((arg) => HELP_ARGS.includes(arg)).length
  if (hasRepeated) {
    return refuse('args', 'ARG_DUPLICATE', 'argument')
  }
  if (helpCount > 1) {
    return refuse('args', 'ARG_DUPLICATE', 'argument')
  }

  if (helpCount === 1) {
    return allow('help')
  }

  return allow('plan')
}

export const decideArgs = (argv) => guarded('args', () => decideArgsUnguarded(argv))

// 环境闸门：只看自有属性；调用方传 process.env 时自有属性即真实变量。
export const decideEnvironment = (env) =>
  guarded('env', () => {
    if (env === null || typeof env !== 'object') {
      return refuse('env', 'ENV_NOT_OBJECT', null)
    }

    for (const name of FORBIDDEN_ENV_VARS) {
      if (Object.prototype.hasOwnProperty.call(env, name)) {
        return refuse('env', 'ENV_FORBIDDEN_VAR', name)
      }
    }

    return allow('env')
  })

// 目标闸门：主机 → 端口 → 数据库名 → 用户名，顺序固定。
//
// detail 策略：主机名、库名、用户名都**不放原值**，只给固定字段标识
// （'host' / 'database' / 'user'）。这三者都可能夹带内部主机名、业务库名或
// 账号信息；端口拒绝保留数值 detail（纯数字、无敏感性，且便于排障）。
export const decideTarget = (target) =>
  guarded('target', () => {
    if (target === null || typeof target !== 'object') {
      return refuse('target', 'TARGET_MISSING', null)
    }

    const host = target.host
    if (typeof host !== 'string' || host.length === 0) {
      return refuse('target', 'TARGET_INCOMPLETE', 'host')
    }

    const isSocket = host.startsWith(SOCKET_PATH_PREFIX) && host.length > SOCKET_PATH_PREFIX.length
    if (isSocket && (host.includes('..') || host.includes('\\'))) {
      return refuse('target', 'HOST_NOT_ALLOWLISTED', 'host')
    }

    if (!isSocket && !ALLOWED_HOSTS.includes(host)) {
      return refuse('target', 'HOST_NOT_ALLOWLISTED', 'host')
    }

    if (typeof target.port !== 'number' || !Number.isInteger(target.port)) {
      return refuse('target', 'PORT_NOT_INTEGER', String(target.port))
    }

    if (RESERVED_PORTS.includes(target.port)) {
      return refuse('target', 'PORT_RESERVED', String(target.port))
    }

    if (target.port < PORT_MIN || target.port > PORT_MAX) {
      return refuse('target', 'PORT_OUT_OF_RANGE', String(target.port))
    }

    if (typeof target.database !== 'string' || !DBNAME_PATTERN.test(target.database)) {
      return refuse('target', 'DBNAME_NOT_ALLOWED', 'database')
    }

    if (typeof target.user !== 'string' || target.user.length === 0) {
      return refuse('target', 'TARGET_INCOMPLETE', 'user')
    }

    if (/\s/.test(target.user)) {
      return refuse('target', 'USER_INVALID', 'user')
    }

    return allow('target')
  })

// 确认标记闸门：与 ACK_VALUE 精确比较。
// detail 只给 'ack'，不回显用户填错的值。
export const decideAck = (env) =>
  guarded('ack', () => {
    const present =
      env !== null && typeof env === 'object' && Object.prototype.hasOwnProperty.call(env, ACK_NAME)
    const value = present ? env[ACK_NAME] : undefined

    if (value === ACK_VALUE) {
      return allow('ack')
    }

    if (value === undefined) {
      return refuse('ack', 'ACK_MISSING', null)
    }

    return refuse('ack', 'ACK_INVALID', 'ack')
  })

// 阶段 P1 的 CLI 面：只有计划与帮助。
export const decideMode = (argv) => guarded('args', () => decideArgsUnguarded(argv))

// 前置检查（阶段 P2 的调用点；P1 只做单元测试）。
//
// 语义边界（务必与实现一致地引用）：
//   - ok=true / mode='preflight' **只**代表「预检查规则通过」。
//     它**不代表授权**，**不代表数据库连接许可**，**不代表可以执行迁移、回滚
//     或清理**。`PREFLIGHT_IS_AUTHORIZATION` 恒为 false。
//   - P2 接线时**不得**把 decidePreflight().ok 直接当作执行许可：真实执行入口
//     必须在 P2 重新设计，并独立完成参数、环境、目标与授权条件的完整检查。
//   - 传入 argv 时，只允许「没有 argv」这一种情形跳过参数闸门；
//     凡带 `--plan` / `--help` / `-h` 的调用都会被 MODE_NOT_EXECUTABLE 拒绝，
//     因为计划模式与帮助模式**不是执行模式**。
//   - 本函数**没有**「放行执行」的返回：最宽结果是 mode='preflight'。
//   - 顺序固定：参数 → 环境 → 目标 → 确认标记。
export const decidePreflight = (input) =>
  guarded('preflight', () => {
    const options = input === null || typeof input !== 'object' ? {} : input
    const { argv = null, env = {}, target = null } = options

    if (argv !== null) {
      const argsDecision = decideArgsUnguarded(argv)
      if (!argsDecision.ok) {
        return argsDecision
      }
      return refuse('preflight', 'MODE_NOT_EXECUTABLE', argsDecision.mode)
    }

    const envDecision = decideEnvironment(env)
    if (!envDecision.ok) {
      return envDecision
    }

    const targetDecision = decideTarget(target)
    if (!targetDecision.ok) {
      return targetDecision
    }

    const ackDecision = decideAck(env)
    if (!ackDecision.ok) {
      return ackDecision
    }

    return allow('preflight')
  })

// ---- 闸门 7：执行意图（S06 双会话） ----
//
// 与 `--plan` / `--help` 严格分离：执行意图必须显式 `--execute` 且带一个受支持的
// `--scenario=<ID>`；唯一允许的附加参数是 `--report-dir=<路径>`。其它任何参数一律拒绝。
// 本闸门只判定"参数形态 + 环境 + 目标 + 确认标记"，**不**做任何连接。

export const EXECUTION_FLAG = '--execute'
export const SCENARIO_PREFIX = '--scenario='
export const REPORT_DIR_PREFIX = '--report-dir='
export const EXECUTION_SCENARIOS = ['S06']

// 执行模式的取值型参数：每个最多一次、值不得为空。目标三元组（port / database）
// 仍要再过 decideTarget()，这里只做形态与重复性检查。
export const EXECUTION_OPTION_PREFIXES = [
  SCENARIO_PREFIX,
  REPORT_DIR_PREFIX,
  '--pg-major=',
  '--port=',
  '--database=',
  '--cluster=',
  '--data-dir=',
  '--marker=',
  '--run-id=',
  '--wsl-distro=',
]

export const parseExecutionArgs = (argv) => {
  const options = {}
  for (const arg of argv) {
    const prefix = EXECUTION_OPTION_PREFIXES.find((candidate) => typeof arg === 'string' && arg.startsWith(candidate))
    if (!prefix) continue
    options[prefix.slice(0, -1).replace(/^--/, '')] = arg.slice(prefix.length)
  }
  return options
}

export const decideExecutionArgs = (argv) =>
  guarded('execute', () => {
    if (!Array.isArray(argv) || argv.length === 0) {
      return refuse('execute', 'ARG_MISSING', null)
    }

    const execFlags = argv.filter((arg) => arg === EXECUTION_FLAG)
    if (execFlags.length === 0) {
      return refuse('execute', 'EXECUTE_FLAG_MISSING', null)
    }
    if (execFlags.length > 1) {
      return refuse('execute', 'EXECUTE_FLAG_DUPLICATE', null)
    }

    const seen = new Set()
    for (const arg of argv) {
      if (arg === EXECUTION_FLAG) continue
      if (typeof arg !== 'string') {
        return refuse('execute', 'ARG_UNKNOWN', 'argument')
      }
      const prefix = EXECUTION_OPTION_PREFIXES.find((candidate) => arg.startsWith(candidate))
      if (!prefix) {
        return refuse('execute', 'ARG_UNKNOWN', 'argument')
      }
      if (seen.has(prefix)) {
        return refuse('execute', 'ARG_DUPLICATE', 'argument')
      }
      seen.add(prefix)
      if (arg.slice(prefix.length).length === 0) {
        return refuse('execute', 'ARG_VALUE_EMPTY', 'argument')
      }
    }

    const options = parseExecutionArgs(argv)
    if (options.scenario === undefined) {
      return refuse('execute', 'SCENARIO_MISSING', null)
    }
    if (!EXECUTION_SCENARIOS.includes(options.scenario)) {
      return refuse('execute', 'SCENARIO_NOT_SUPPORTED', 'scenario')
    }
    if (options.port !== undefined && !/^[0-9]{4,5}$/.test(options.port)) {
      return refuse('execute', 'PORT_NOT_INTEGER', 'port')
    }
    if (options['pg-major'] !== undefined && !/^1[6-9]$/.test(options['pg-major'])) {
      return refuse('execute', 'PG_MAJOR_INVALID', 'pg-major')
    }

    return allow('execute')
  })

// 执行闸门：参数 → 环境 → 目标 → 确认标记（顺序固定，与 decidePreflight 同一套子判定）。
// ok=true / mode='execute' 只代表"四道闸门全部通过"，仍须调用方传入真实目标并自行承担执行。
export const decideExecution = (input) =>
  guarded('execute', () => {
    const options = input === null || typeof input !== 'object' ? {} : input
    const { argv = null, env = {}, target = null } = options

    if (argv === null) {
      return refuse('execute', 'ARG_MISSING', null)
    }

    const argsDecision = decideExecutionArgs(argv)
    if (!argsDecision.ok) {
      return argsDecision
    }

    const envDecision = decideEnvironment(env)
    if (!envDecision.ok) {
      return envDecision
    }

    const targetDecision = decideTarget(target)
    if (!targetDecision.ok) {
      return targetDecision
    }

    const ackDecision = decideAck(env)
    if (!ackDecision.ok) {
      return ackDecision
    }

    return allow('execute')
  })

// 把判定结果压成一行，供日志与后续报告使用（同样是纯函数）。
// 返回类型恒为字符串：内部异常一律收敛为 'INPUT_INVALID'，不返回判定对象。
export const describeDecision = (decision) => {
  try {
    if (decision === null || typeof decision !== 'object') {
      return 'INVALID_DECISION'
    }

    if (decision.ok === true) {
      return 'ALLOW · mode=' + decision.mode
    }

    const detail = decision.detail === null || decision.detail === undefined ? '' : ' · detail=' + String(decision.detail)
    return 'REFUSE · mode=' + decision.mode + ' · reason=' + String(decision.reason) + detail
  } catch {
    return 'INPUT_INVALID'
  }
}
