#!/usr/bin/env node
// PRH · S06 会话原语（L2 执行层）
//
// 定位：`pg/lib/dual.mjs` 之下、`psql` 之上的一层薄封装。它只做四件事：
//   1. 以**指定身份**起一条 psql 进程（每个身份一个进程，绝不共享会话 / GUC）
//   2. 把一段 SQL 文本经 stdin 送进去，收集 {exitCode, stdout, stderr}
//   3. 从 stderr 里抽出 SQLSTATE（依赖 `-v VERBOSITY=verbose`）
//   4. 提供**只读**的实例 / 库身份核验原语（G1/G2/G3 与拆集群前的归属复核）
//
// 纪律（与 guard.mjs / _kit.mjs 同一套）：
//   - 本文件不读凭据：口令只经 PGPASSFILE（0600，Linux 侧 /tmp）传递，永不进 argv / 环境明文 / 日志
//   - 本文件不决定"能不能跑"：是否允许真实执行由 guard.decideExecution() 判定，调用方必须先过闸门
//   - 预期失败必须单独提交、单独收集：本层不复用事务，避免 25P02 污染后续步骤
//
// 跨平台说明：本仓库的 psql 位于 WSL 发行版内（Windows 侧无 psql），
// 因此所有 psql 调用都经 `wsl.exe -d <distro> --exec <cmd...>` 转发；
// 参数以 argv 数组传递（不经 shell 拼接），SQL 一律走 stdin。

import { spawn } from 'node:child_process'

export const DEFAULT_DISTRO = 'PRH-PGTEST'

// 统一的 psql 调用参数：
//   -X            不读 psqlrc（避免本机配置改变行为）
//   -A -t -F '|'  非对齐元组，便于逐行解析
//   --no-psqlrc 同 -X（保留显式）
//   -v ON_ERROR_STOP=1        任一语句失败即停止并返回退出码 3（与 CI 负向对照同一口径）
//   -v VERBOSITY=verbose      错误行输出 SQLSTATE（形如 `ERROR:  42501: ...`）
//   -f -                      从 stdin 读 SQL
// 刻意**不加** `-q`：命令标签（`UPDATE 0` / `DELETE 1`）是 R3a/R3b/R7a 的判定依据。
export const PSQL_ARGS = Object.freeze([
  '-X',
  '-A',
  '-t',
  '-F',
  '\t',
  '-v',
  'ON_ERROR_STOP=1',
  '-v',
  'VERBOSITY=verbose',
  '-f',
  '-',
])

// 只读核验用的固定查询：全部走 `current_setting`，**不用** inet_server_port()。
// 原因：socket 连接下 inet_server_port() 返回 NULL，用它会把正常实例判成失败。
export const IDENTITY_SQL = [
  "select 'port=' || current_setting('port')",
  "select 'data_directory=' || current_setting('data_directory')",
  "select 'server_version=' || current_setting('server_version')",
  "select 'server_version_num=' || current_setting('server_version_num')",
  "select 'cluster_name=' || coalesce(current_setting('cluster_name', true), '')",
  "select 'database=' || current_database()",
  "select 'session_user=' || session_user",
  "select 'current_user=' || current_user",
].join(';\n') + ';'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// 起一个进程并收集输出；超时则强杀并标记 timedOut。
export const runProcess = (command, args, options = {}) =>
  new Promise((resolve) => {
    const { stdinText = null, timeoutMs = 120000, env = process.env } = options
    let child
    try {
      child = spawn(command, args, { env, windowsHide: true })
    } catch {
      resolve({ command, args, code: null, stdout: '', stderr: 'SPAWN_FAILED', timedOut: false })
      return
    }

    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill('SIGKILL')
      } catch {
        /* 忽略：进程可能已退出 */
      }
    }, timeoutMs)

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', () => {
      stderr += '\nSPAWN_ERROR'
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ command, args, code, stdout, stderr, timedOut })
    })

    if (stdinText === null) {
      child.stdin.end()
    } else {
      child.stdin.end(stdinText)
    }
  })

// 经 WSL 执行一条命令（argv 形式，不经 shell）。
export const wslExec = (distro, argv, options = {}) =>
  runProcess('wsl.exe', ['-d', distro, '--exec', ...argv], options)

// 以 `sudo -n -u postgres` 执行（socket / peer），用于 O 身份与实例管理动作。
export const wslSudo = (distro, argv, options = {}) =>
  wslExec(distro, ['sudo', '-n', '-u', 'postgres', ...argv], options)

// 从 psql stderr 抽 SQLSTATE；verbose 模式下形如 `ERROR:  42501: permission denied ...`
export const parseErrcode = (stderr) => {
  if (typeof stderr !== 'string') return null
  const match = stderr.match(/ERROR:\s+([0-9A-Z]{5}):/)
  return match ? match[1] : null
}

// 抽出 psql 的 ERROR / DETAIL 行，供报告引用（不落全文日志以外的敏感内容）。
export const parseErrorLines = (stderr) => {
  if (typeof stderr !== 'string') return []
  return stderr
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^(ERROR|DETAIL|HINT|CONTEXT):/.test(line))
    .slice(0, 6)
}

// 命令标签形态（psql 在非 quiet 模式下会打印）：只用于剔除，不参与取值。
const TAG_PATTERNS = [
  /^(SET|RESET|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|DO|DISCARD|CHECKPOINT)$/,
  /^(INSERT|UPDATE|DELETE|SELECT|COPY|FETCH|MOVE) \d+( \d+)?$/,
  /^(CREATE|ALTER|DROP|GRANT|REVOKE|TRUNCATE|COMMENT|VACUUM|ANALYZE|REINDEX|CLUSTER) [A-Z ]+$/,
]

export const isCommandTag = (line) => TAG_PATTERNS.some((pattern) => pattern.test(line))

// 解析非对齐输出：按制表符切分；空行与命令标签丢弃。
export const parseRows = (stdout) => {
  if (typeof stdout !== 'string') return []
  return stdout
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
    .filter((line) => !isCommandTag(line.trim()))
    .map((line) => line.split('\t'))
}

// 命令标签（UPDATE 0 / DELETE 1 / INSERT 0 1 / SET / ROLLBACK …）
export const parseTags = (stdout) => {
  if (typeof stdout !== 'string') return []
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^(INSERT|UPDATE|DELETE|SELECT|SET|RESET|CREATE|ALTER|DROP|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|DO|TRUNCATE)\b/.test(line))
}

// 一个会话 = 一条独立 psql 进程 + 固定的连接参数。
// 注意：**不**在同一会话里切换身份；身份切换只发生在本会话内部且仅一次（A/B 各自）。
export const createSession = (config) => {
  const {
    id,
    distro = DEFAULT_DISTRO,
    mode,
    port,
    database,
    user,
    passfile = null,
    timeoutMs = 120000,
  } = config

  if (mode !== 'socket' && mode !== 'tcp') {
    throw new Error('session mode 必须是 socket 或 tcp')
  }

  const statements = []

  const buildInvocation = (psqlArgs) => {
    const envPairs = ['PGPORT=' + String(port), 'PGDATABASE=' + database, 'PGAPPNAME=prh-s06-' + id]
    if (mode === 'tcp') {
      envPairs.push('PGHOST=127.0.0.1', 'PGUSER=' + user, 'PGPASSFILE=' + String(passfile))
    } else {
      envPairs.push('PGUSER=' + user)
    }
    const psql = ['env', ...envPairs, 'psql', ...psqlArgs]
    const argv = mode === 'socket' ? ['sudo', '-n', '-u', 'postgres', ...psql] : psql
    return { argv }
  }

  const run = async (label, sql, opts = {}) => {
    const {
      extraPsqlArgs = [],
      singleTransaction = false,
      timeoutMs: perCallTimeout = timeoutMs,
    } = opts
    const psqlArgs = singleTransaction
      ? ['-1', ...PSQL_ARGS, ...extraPsqlArgs]
      : [...PSQL_ARGS, ...extraPsqlArgs]
    const { argv } = buildInvocation(psqlArgs)
    const started = Date.now()
    const result = await wslExec(distro, argv, { stdinText: sql, timeoutMs: perCallTimeout })
    const record = {
      session: id,
      mode,
      label,
      sql,
      exitCode: result.code,
      timedOut: result.timedOut === true,
      errcode: parseErrcode(result.stderr),
      errors: parseErrorLines(result.stderr),
      rows: parseRows(result.stdout),
      tags: parseTags(result.stdout),
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: Date.now() - started,
    }
    statements.push(record)
    return record
  }

  return { id, mode, port, database, user, run, statements }
}

// 只读身份核验：返回结构化结果，供 G1/G2/G3 与拆集群前复核共用。
export const verifyIdentity = async (options) => {
  const { session } = options
  const record = await session.run('identity', IDENTITY_SQL)
  const facts = {}
  for (const row of record.rows) {
    const [key, ...rest] = row
    if (typeof key === 'string' && key.includes('=')) {
      const [k, v] = key.split('=')
      facts[k] = v === undefined ? '' : v
    } else if (rest.length > 0) {
      facts[key] = rest.join('|')
    }
  }
  return { record, facts }
}

// 标记文件读取（本轮创建的 RUNID 标记）；不存在返回 null。
export const readMarker = async (distro, markerPath) => {
  const result = await wslSudo(distro, ['cat', markerPath], { timeoutMs: 20000 })
  if (result.code !== 0) return null
  return result.stdout.trim()
}

// 大版本口径：server_version_num / 10000（160016 → 16，170012 → 17）。
export const majorOf = (serverVersionNum) => {
  const num = Number.parseInt(String(serverVersionNum), 10)
  if (!Number.isInteger(num) || num <= 0) return null
  return Math.floor(num / 10000)
}

export const waitForPort = async (distro, port, attempts = 30) => {
  for (let i = 0; i < attempts; i += 1) {
    const result = await wslSudo(distro, ['pg_isready', '-p', String(port), '-q'])
    if (result.code === 0) return true
    await sleep(1000)
  }
  return false
}