// P8 自检：verify_security.sql 的断言逻辑本身是否可靠（不连数据库）
// 目的：让"断言脚本写错/漏写/越权写库"在 CI 里以非 0 退出暴露，而不是靠人眼看输出。
import { readFileSync } from 'node:fs'

const FILE = new URL('../verify_security.sql', import.meta.url)
const raw = readFileSync(FILE, 'utf8')

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

// ---------------------------------------------------------------------------
// 解析工具
// ---------------------------------------------------------------------------
const lines = raw.split(/\r?\n/)

// 去掉 SQL 单引号字符串（含 E'' 与双写转义），再去掉 `--` 行注释与 \meta 行
const stripLiterals = (text) =>
  text
    .replace(/E?'(?:[^']|'')*'/g, "''")
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('\\'))
    .map((line) => {
      const i = line.indexOf('--')
      return i >= 0 ? line.slice(0, i) : line
    })
    .join('\n')

const code = stripLiterals(raw)

// 断言头：形如 `-- VS-07 ...` 或 `-- VS-30a ...`（文档行 `--   VS-00…VS-45` 不算）
const headers = lines
  .map((line, idx) => {
    const m = line.match(/^\s*--\s*(VS-\d{2}[a-z]?)(?=[\s:])(.*)$/)
    return m && !m[2].includes('…') ? { id: m[1], rest: m[2].trim(), line: idx + 1 } : null
  })
  .filter(Boolean)

// ---------------------------------------------------------------------------
// 1. 文件与失败语义
// ---------------------------------------------------------------------------
check('脚本文件存在且非空', raw.length > 2000, `${raw.length} 字符`)
check('显式开启 ON_ERROR_STOP（失败必须让 psql 非 0 退出）', /^\\set ON_ERROR_STOP on$/m.test(raw))
check(
  '失败路径使用 raise exception 中止',
  /raise\s+exception/i.test(code) && /array_to_string\(v_fail/.test(code),
)
check(
  '汇总处断言“有失败即抛异常”，并打印断言总数',
  /array_length\(v_fail,\s*1\)\s+is\s+not\s+null/.test(code) &&
    /raise\s+notice\s+'verify_security: %/.test(raw),
)
check('失败信息携带断言编号与实测值', /v_fail\s*:=\s*v_fail\s*\|\|\s*format\('VS-/.test(raw))

// ---------------------------------------------------------------------------
// 2. 断言清单完整性（每条都有 目的/预期/失败含义）
// ---------------------------------------------------------------------------
const MAX_ID = 45
const baseIds = [...new Set(headers.map((h) => h.id.slice(0, 5)))]
const seen = new Set(baseIds)
const missing = []
for (let i = 0; i <= MAX_ID; i += 1) {
  const id = `VS-${String(i).padStart(2, '0')}`
  if (!seen.has(id)) missing.push(id)
}
check(
  `断言编号 00–${MAX_ID} 连续无缺口`,
  missing.length === 0,
  missing.length ? `缺 ${missing.join(',')}` : `${headers.length} 个断言头 / ${baseIds.length} 个编号`,
)

const dup = headers.map((h) => h.id).filter((id, i, arr) => arr.indexOf(id) !== i)
check('断言编号无重复', dup.length === 0, dup.join(','))

const metaGaps = []
for (let i = 0; i < headers.length; i += 1) {
  const start = headers[i].line
  const end = i + 1 < headers.length ? headers[i + 1].line : Math.min(lines.length, start + 40)
  const block = lines.slice(start - 1, end).join('\n')
  for (const field of ['目的', '预期', '失败含义']) {
    if (!block.includes(field)) metaGaps.push(`${headers[i].id}:${field}`)
  }
}
check(
  '每条断言都标注了 目的/预期/失败含义',
  metaGaps.length === 0,
  metaGaps.slice(0, 6).join(', ') + (metaGaps.length > 6 ? ` …共 ${metaGaps.length} 处` : ''),
)

// 计数必须与断言数量匹配：v_checks := v_checks + 1 的出现次数
const incrementCount = (code.match(/v_checks\s*:=\s*v_checks\s*\+\s*1/g) ?? []).length
check(
  '通过的断言数与 v_checks 自增次数一致（防止“写了断言但没计数”）',
  incrementCount === 48,
  `v_checks 自增 ${incrementCount} 次 / 期望 48（VS-00 门 + 01–29 + 30a/30b + 31–34 + 35a/35b + 36–45）`,
)

// ---------------------------------------------------------------------------
// 3. 只读性（脚本自身不得写库）
// ---------------------------------------------------------------------------
const forbidden = ['insert', 'update', 'delete', 'alter', 'create', 'drop', 'truncate',
  'grant', 'revoke', 'copy', 'vacuum', 'analyze', 'reindex', 'lock', 'comment', 'refresh']
const hits = []
// 按语句切分，检查每条语句的首个关键字
for (const stmt of code.split(';')) {
  const s = stmt.replace(/\/\*[\s\S]*?\*\//g, ' ').trim()
  if (!s) continue
  const first = s.match(/^[A-Za-z]+/)?.[0]?.toLowerCase() ?? ''
  if (first && forbidden.includes(first)) hits.push(`${first}: ${s.slice(0, 40).replace(/\s+/g, ' ')}`)
}
check(
  '不含任何 DDL/DML 语句（逐语句首关键字核对）',
  hits.length === 0,
  hits.slice(0, 3).join(' | '),
)
check('若存在“写”类关键字，仅出现在注释中（字面量已剥离后检查）', !/\b(grant|revoke)\b/i.test(code))
check(
  '唯一的事务/会话控制是 ON_ERROR_STOP 与 pager/footer',
  (raw.match(/^\\[a-z]+/gm) ?? []).every((m) => /^\\(set|pset)$/.test(m)),
  (raw.match(/^\\[a-z]+/gm) ?? []).join(' '),
)

// ---------------------------------------------------------------------------
// 4. 覆盖范围（P8 要求的安全边界逐项出现在断言里）
// ---------------------------------------------------------------------------
const coverage = [
  ['RLS 启用', /relrowsecurity/],
  ['FORCE RLS 实况', /relforcerowsecurity/],
  ['策略总数', /count\(\*\).*pg_policies/s],
  ['策略角色组成', /'prh_resource_writer'::name = any \(roles\)/],
  ['anon 无表权限', /has_table_privilege\('anon'/],
  ['schema CREATE 权限', /has_schema_privilege\(/],
  ['列级 ACL 精确集合', /information_schema\.column_privileges/],
  ['受保护列逐列核对', /has_column_privilege\('authenticated', 'public\.resources', 'request_id'/],
  ['SECURITY DEFINER / INVOKER', /prosecdef/],
  ['函数 owner', /pg_get_userbyid\(proowner\)/],
  ['search_path 锁定', /search_path/],
  ['migration_state RLS', /prh_internal\.migration_state'::regclass/],
  ['migration_state 授权', /prh_internal\.migration_state', 'SELECT'/],
  ['writer 属性', /rolbypassrls/],
  ['writer 列级 INSERT 边界', /grantee = 'prh_resource_writer' and privilege_type = 'INSERT'/],
  ['跨角色提权路径', /pg_has_role\('authenticator', 'prh_resource_writer', 'SET'\)/],
  ['触发器守护', /pg_trigger/],
  ['唯一索引（幂等前提）', /i\.indisunique/],
  ['auth.uid() 身份来源', /request\.jwt\.claim\.sub/],
  ['PT409 契约标记', /PT409/],
]
const uncovered = coverage.filter(([, re]) => !re.test(raw) && !re.test(code)).map(([name]) => name)
check(
  '覆盖 P8 要求的全部安全边界（20 项）',
  uncovered.length === 0,
  uncovered.length ? `缺 ${uncovered.join(',')}` : `${coverage.length} 项齐备`,
)

// ---------------------------------------------------------------------------
// 5. 不得把未验证内容写成已验证
// ---------------------------------------------------------------------------
const notVerifiedIdx = raw.indexOf('未验证（本脚本不覆盖，禁止据此判 PASS）')
check('文件末尾有“未验证”段落且声明禁止据此判 PASS', notVerifiedIdx > 0)
const tail = notVerifiedIdx > 0 ? raw.slice(notVerifiedIdx) : ''
for (const item of ['JWT', 'PostgREST', 'service_role', '并发', 'Supabase L4', '06-dual-user.mjs']) {
  check(`未验证段已声明：${item}`, tail.includes(item))
}
const passLines = raw
  .split(/\r?\n/)
  .filter((line) => /PASS/.test(line) && !line.trimStart().startsWith('--'))
const badClaims = passLines.filter((line) => /jwt|postgrest|service_role|并发/i.test(line))
check(
  '任何 PASS 输出都不涉及 JWT/PostgREST/service_role/并发',
  badClaims.length === 0,
  badClaims.join(' | '),
)

// ---------------------------------------------------------------------------
// 6. 不得含凭据
// ---------------------------------------------------------------------------
const secretPatterns = [
  [/eyJ[A-Za-z0-9_-]{10,}/, 'JWT 字面量'],
  [/postgres(ql)?:\/\//i, '连接串'],
  [/password\s*=/i, '口令赋值'],
  [/PGPASSWORD/, 'PGPASSWORD'],
  [/sk_[A-Za-z0-9]{10,}/, 'API key'],
]
const secretHits = secretPatterns.filter(([re]) => re.test(raw)).map(([, name]) => name)
check('不含口令/连接串/JWT/API key 字面量', secretHits.length === 0, secretHits.join(','))

// ---------------------------------------------------------------------------
// 7. 结构：单一 DO 块、带前置门、给出运行示例
// ---------------------------------------------------------------------------
check('只用单个 do $vs$ 块承载全部断言', (code.match(/do\s+\$vs\$/g) ?? []).length === 1)
check('有前置门 VS-00（对象缺失时立刻失败，避免 42P01 伪失败）', /raise exception 'VS-00/.test(raw))
check(
  '注释给出可直接复制的 psql 运行命令',
  /psql -X -v ON_ERROR_STOP=1 -h 127\.0\.0\.1 -p 55416/.test(raw),
)
check(
  '声明证据等级为 L3 且限定范围（目录/ACL/策略/函数属性）',
  /L3（真实 PostgreSQL）/.test(raw) && /目录\s*\/\s*ACL\s*\/\s*策略\s*\/\s*函数属性/.test(raw),
)

// ---------------------------------------------------------------------------
// 7. 检测器变异探针（证明上面的检查不是空转）
// ---------------------------------------------------------------------------
const probeForbidden = (sql) =>
  sql
    .replace(/E?'(?:[^']|'')*'/g, "''")
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((s) => forbidden.includes(s.match(/^[A-Za-z]+/)?.[0]?.toLowerCase() ?? ''))

check('变异探针：注入 insert 会被只读检测捕获', probeForbidden('insert into public.tags(name) values (1)'))
check('变异探针：注入 grant 会被只读检测捕获', probeForbidden('grant select on public.tags to anon'))
check('变异探针：纯 select 不会被误报', !probeForbidden('select 1 from pg_class'))

const headerProbe = (line) => {
  const m = line.match(/^\s*--\s*(VS-\d{2}[a-z]?)(?=[\s:])(.*)$/)
  return Boolean(m && !m[2].includes('…'))
}
check('变异探针：真实断言头被识别', headerProbe('  -- VS-07 策略总数'))
check('变异探针：文档行 --   VS-00…VS-45 不被误认为断言头', !headerProbe('--   VS-00…VS-45 连续递增'))

const hasSecret = (text) => secretPatterns.some(([re]) => re.test(text))
check('变异探针：PGPASSWORD 会被凭据检测捕获', hasSecret('PGPASSWORD=abc'))
check('变异探针：明文连接串会被凭据检测捕获', hasSecret('postgresql://u:p@h/db'))

check(
  '变异探针：去掉“未验证”段后，尾部声明检查会失败（该检查有效）',
  notVerifiedIdx > 0 && !raw.slice(0, notVerifiedIdx).includes('06-dual-user.mjs'),
)

// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) process.exitCode = 1