#!/usr/bin/env node
// PRH · 场景 S06 · 双用户隔离（User A / User B 真实会话）（PLAN ONLY）
//
// 阶段：P6（双用户隔离）
// 覆盖历史：T8（双用户隔离，历史仅有会话记录，无脚本）
// 执行身份：authenticator（LOGIN / NOINHERIT / NOSUPERUSER，真实 TCP 口令登录）→ `set role authenticated`
//
// 身份路径为什么必须是 authenticator → authenticated：
//   - 库内 `authenticated` 是 NOLOGIN（bootstrap §2），唯一可登录的接入层角色是 `authenticator`；
//   - `auth.uid()` 的实现是 `nullif(current_setting('request.jwt.claim.sub', true), '')::uuid`
//     （bootstrap §3.3）。真实平台（PostgREST）由**可信层**在完成 JWT 校验后设置该 GUC，
//     再由 `set local role authenticated` 进入应用角色；本场景按**同一顺序**模拟：
//       login = authenticator → set role authenticated → set request.jwt.claim.sub
//   - 因此**禁止**用 superuser 会话 `set role authenticated`（那是 L1 PGlite 的做法，见
//     supabase/tests/*.test.mjs），也禁止用 `set role` 从任意 superuser 会话伪造用户身份。
//
// 信任边界（第二轮审查修订，2026-11-25）：
//   `auth.uid()` 读的是自定义 GUC `request.jwt.claim.sub`，而 PostgreSQL **允许会话自行设置自定义 GUC**。
//   所以"客户端能否伪造身份"在数据库层**没有答案**：它由可信层（PostgREST / Supabase API）在验签后
//   注入 claim 决定。本场景因此**只**断言：
//     (a) 给定按可信路径设置的 claim，A/B 在数据库层互相隔离；
//     (b) 行内归属字段（resources.user_id）与幂等字段（request_id / request_fingerprint）不可由客户端伪造；
//     (c) RPC 签名里没有主体入参，返回主体恒等于可信 auth.uid()。
//   **不再**要求"在原始 authenticator 会话里改 claim 必须失败"——那不是数据库的职责，
//   而是 API 信任链路测试（不在本场景范围，见 SPEC.trustBoundary / SPEC.outOfScope）。
//   authenticator 是**内部接入层凭据**（能替任意用户声明 claim），绝不可下发给普通 APP 用户。
//
// 为什么这些断言只能在真实 PostgreSQL 上成立（L2，而非 L1）：
//   - RLS 只在**非 BYPASSRLS / 非 superuser** 的角色下生效；PGlite 会话恒为 superuser，
//     其 `set role authenticated` 结果**不能**作为隔离证据（README §1.3）；
//   - 列级 ACL（0005 `grant insert (…columns…)`）、`pg_has_role` 的真实成员关系图、
//     以及 authenticator 的 NOINHERIT 行为，都需要真实角色系统。
//
// 纪律：本文件不连接数据库、不读 env、不起子进程、不执行任何语句。

import { runIfMain } from './_kit.mjs'

// 测试命名空间：所有数据都带此前缀，便于识别与清理；不影响任何既有行。
export const NAMESPACE = {
  prefix: 's06-<RUN>',
  note:
    '<RUN> 由执行者按下一次授权的运行标识替换（例如 `s06-20261126t01`）。' +
    '标题/URL/标签/分类名一律带该前缀；request_id 为固定常量，便于重跑幂等。',
  users: {
    A: 'a0000000-0000-4000-8000-000000000001',
    B: 'a0000000-0000-4000-8000-000000000002',
  },
  requestIds: {
    aPrimary: 'b0000000-0000-4000-8000-0000000000a1',
    bOwn: 'b0000000-0000-4000-8000-0000000000b1',
  },
  claimGuc: 'request.jwt.claim.sub',
}

export const SPEC = {
  id: 'S06',
  title: '双用户隔离：A/B 真实会话的读隔离、跨用户写 0 行、归属字段与主体来源不可伪造、request_id 幂等',
  stage: 'P6',
  covers: 'T8（+ 0004 幂等契约、0005 列级 ACL 的用户侧复核）',
  requiresApproval:
    '阶段 P6 真实执行授权（含：允许以 authenticator 建立**两条**真实 TCP 会话、' +
    '允许在 public.* 内创建/删除 S06 命名空间的测试数据、允许作为 postgres 只读采集前置快照与基线计数）',
  evidenceTier:
    '目标 L2（真实 PostgreSQL + 真实非 superuser 会话）。' +
    'L1（PGlite）的同名断言**不能**替代 L2：PGlite 会话恒为 superuser，' +
    '其 `set role authenticated` 结果不得标为真实双用户隔离证据。',

  // 信任边界声明（第二轮审查新增，2026-11-25）：
  //   `auth.uid()` 读的是一个**自定义 GUC**，而 PostgreSQL 允许会话自行设置自定义 GUC。
  //   因此"客户端能不能伪造身份"**不是数据库层能回答的问题**：它由可信层（PostgREST /
  //   Supabase API）在验签之后注入 claim 决定，属于 API 信任链路测试，本场景**不覆盖**。
  //   本场景只证明：给定一个已按可信路径设置好的 claim，A/B 之间在**数据库层**互相隔离，
  //   且任何"把行写到别人名下 / 声明别人为主体"的路径都被 RLS / ACL / 函数签名挡住。
  trustBoundary: {
    claimSource: 'auth.uid() = nullif(current_setting(\'request.jwt.claim.sub\', true), \'\')::uuid',
    honestStatement:
      '在原始数据库会话里，任何能登录的会话都可以设置 request.jwt.claim.sub；' +
      '这不是"被数据库拒绝的攻击"，也不是本场景的断言对象。**禁止**把它写成"伪造 JWT 被数据库拒绝"。',
    whoOwnsVerification:
      'JWT 验签与 claim 注入由可信层（PostgREST / Supabase API 或等价的接入层）负责；' +
      '对应的测试是 API 信任链路测试，**本轮未验证**，见 outOfScope。',
    credentialWarning:
      'authenticator 是**内部接入层凭据**（LOGIN / NOINHERIT / NOSUPERUSER，且对三个应用角色只有 SET）。' +
      '它等价于"能替任意用户声明 claim"，因此**绝不得下发给普通 APP 用户**，也不得出现在前端包、' +
      '移动端配置、浏览器可见变量或任何客户端可读的位置。真实部署中它只存在于服务端连接池的凭据里。',
    harnessNote:
      '本场景的两条 A/B 会话由测试执行者**手工**以 authenticator 登录并显式设置 claim —— ' +
      '这是在**模拟可信层**，不是在演示"数据库允许客户端伪造身份"。执行报告中必须这样表述。',
  },

  // API 信任链路 / 明确未覆盖项：任何一条都**不得**在本阶段标为已验证。
  outOfScope: [
    'JWT 签名伪造（篡改 token 后由 API 验签失败）→ 属 PostgREST / Supabase API 层，本轮未验证',
    '客户端直接改 claim 是否能"冒充"（原始 DB 会话可设 GUC；该问题无数据库层答案）→ 属 API 信任链路，本轮未验证',
    'PostgREST 的 role 切换（`set local role authenticated` + 注入 claims）与 `service_role` 绕过路径 → 未验证',
    '**并发**同一 request_id 的两个事务（唯一索引 + ON CONFLICT 竞争）→ 明确未覆盖：' +
      '需要第 3/4 条并发连接与事务编排，本场景不设计，报告不得声称已验证',
    '真实 Supabase（L4）行为、PG16（P7）兼容性 → 未验证',
  ],
  identities: [
    {
      id: 'O',
      description:
        'postgres：bootstrap superuser · 本地 socket/peer。只承担 E0（前置快照）、E1（fixture：auth.users）、' +
        'E18（收尾基线与 0005 状态复核）。**不承担任何隔离断言**，也不得代替 A/B 读写业务表。',
    },
    {
      id: 'A',
      description:
        'User A 会话：authenticator（LOGIN / NOINHERIT / NOSUPERUSER，TCP + 口令）登录后 ' +
        '`set role authenticated` + `set request.jwt.claim.sub = A`。',
    },
    {
      id: 'B',
      description:
        'User B 会话：与 A **完全相同**的路径（authenticator 登录 → `set role authenticated` → ' +
        'set request.jwt.claim.sub），但是**独立第二连接**，claim 为 B；两个会话互不共享 GUC 或角色状态。',
    },
  ],
  preconditions: [
    {
      id: 'P0',
      name: '0005 处于**应用态**（不是回滚态）——六项逐条检查',
      expect:
        '① migration_state.reverted_at IS NULL；' +
        '② create_resource_v2 属主 = prh_resource_writer；' +
        '③ prosecdef = true；' +
        '④ proconfig 含 search_path=""（即空 search_path）；' +
        '⑤ 策略 21 条且其中 7 条含 prh_resource_writer（其余 14 条 authenticated-only）；' +
        '⑥ writer 权限与迁移后状态一致：public USAGE + 四表 SELECT + resources INSERT 列含 request_id/' +
        'request_fingerprint、tags INSERT(user_id,name)、resource_tags INSERT(resource_id,tag_id)，' +
        '且**没有** UPDATE/DELETE',
      evidence:
        'select reverted_at from prh_internal.migration_state;  ' +
        'select pg_get_userbyid(proowner) owner, prosecdef, proconfig from pg_proc ' +
        "where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;  " +
        'select count(*) total, count(*) filter (where polroles @> array[(select oid from pg_roles ' +
        "where rolname='prh_resource_writer')]) with_writer from pg_policy;  " +
        "select has_schema_privilege('prh_resource_writer','public','USAGE'), " +
        "has_table_privilege('prh_resource_writer','public.resources','SELECT'|'INSERT'|'UPDATE'|'DELETE'), " +
        "has_column_privilege('prh_resource_writer','public.resources','request_id','INSERT');",
      note:
        '六项必须**同时**成立才允许进入 E1。任一项不符 → 停止，记录实测值。' +
        '若当前是回滚态：**本轮不重放 0005**，必须由下一轮单独授权后重放，再重跑本场景；' +
        '不接受"回滚态也能过一部分"的含糊结论（R5b 的拦截层会从列级 ACL 变成 0004 触发器，语义不同）。',
    },
    {
      id: 'P1',
      name: 'authenticated 的列级写权限与 0005 一致',
      expect:
        'has_column_privilege(authenticated,resources,request_id,INSERT) = false；' +
        'request_fingerprint INSERT / UPDATE = false；user_id INSERT = true；' +
        'has_table_privilege(authenticated,resources,DELETE) = true（0005 只 revoke insert,update）',
      evidence: 'has_column_privilege ×4 + has_table_privilege ×1',
    },
    {
      id: 'P2',
      name: 'authenticator 是可登录的接入层角色且不能继承',
      expect:
        'LOGIN / NOSUPERUSER / NOINHERIT / NOBYPASSRLS；' +
        "pg_has_role(authenticator,authenticated,'SET') = true 且 'USAGE' = false；" +
        'auth schema USAGE = false；auth.uid() EXECUTE = false',
      evidence: 'pg_roles + pg_has_role + has_schema_privilege + has_function_privilege',
    },
    {
      id: 'P3',
      name: '0004 幂等对象齐备',
      expect:
        '唯一索引 resources_user_request_unique on (user_id, request_id)；' +
        '触发器 resources_request_insert_guard / resources_request_identity_immutable 存在；' +
        '函数体内存在 PT409 分支（request_id already used with different payload）',
      evidence: 'pg_index / pg_trigger / pg_get_functiondef',
    },
    {
      id: 'P4',
      name: '两个测试用户已存在且 profile 已由触发器生成',
      expect:
        'auth.users 中 A / B 两行存在（email 以 s06-<RUN> 前缀）；' +
        'public.profiles 中对应两行存在（on_auth_user_created 生效）',
      evidence: 'select id,email from auth.users where id in (...); select id from public.profiles where id in (...);',
    },
    {
      id: 'P5',
      name: '业务基线已记录（S06 命名空间计数必须为 0）',
      expect:
        'public.resources / tags / resource_tags / categories 中带 s06-<RUN> 前缀的行数 = 0；' +
        '同时记录全局计数作为收尾对照',
      evidence: '带前缀的 count(*) ×4 + 全局 count(*) ×4',
    },
    {
      id: 'P6',
      name: '两个用户会话的工作区干净',
      expect:
        'A / B 各自的 `show role` = authenticated、`auth.uid()` = 自己的 UUID、' +
        '`current_setting(\'app.resource_create_v2\', true)` 为空（未残留 v2 标记）',
      evidence: 'A/B 两侧各一条 select',
    },
  ],
  steps: [
    {
      id: 'E0',
      title: '前置快照与基线（只读）',
      identity: 'O',
      sql: 'P0–P5 的取证语句；记录全局业务计数作为收尾对照',
      expect: '全部前置成立；任一条不成立即停止，不进入 E1',
      assertions: ['R0'],
    },
    {
      id: 'E1',
      title: 'fixture：写入两个测试用户（仅 auth.users）',
      identity: 'O',
      sql:
        "insert into auth.users (id, email) values " +
        "('a0000000-0000-4000-8000-000000000001','s06-<RUN>-a@example.test')," +
        "('a0000000-0000-4000-8000-000000000002','s06-<RUN>-b@example.test') " +
        'on conflict (id) do nothing;',
      expect: '两行存在，且 public.profiles 被 on_auth_user_created 自动补出两行（P4 复验）',
      assertions: ['R0b'],
    },
    {
      id: 'E2',
      title: '未切换身份的闸门：authenticator 本身没有应用权限',
      identity: 'A',
      sql:
        'psql -h 127.0.0.1 -p PORT -U authenticator -d prh_pgtest_s01（口令经 PGPASSFILE）\n' +
        '      select count(*) from public.resources;\n' +
        '      select auth.uid();',
      expect:
        '两条都 42501（authenticator 无 public 表权限；无 auth schema USAGE / auth.uid() EXECUTE）。' +
        'NOINHERIT 生效的直接证据：未 SET ROLE 时拿不到应用角色权限',
      assertions: ['R0c'],
    },
    {
      id: 'E3',
      title: '进入应用角色并声明 claim（A 会话）',
      identity: 'A',
      sql:
        "set role authenticated;\n" +
        "      select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', false);\n" +
        '      select session_user, current_user, auth.uid();',
      expect: 'session_user = authenticator；current_user = authenticated；auth.uid() = A 的 UUID',
      assertions: ['R0d'],
    },
    {
      id: 'E4',
      title: 'S06-01：A 创建并读取自己的资源',
      identity: 'A',
      sql:
        "insert into public.categories (name) values ('s06-<RUN> A') returning id;\n" +
        "      select public.create_resource_v2('s06-<RUN> A 资源','https://example.test/s06/a','article'," +
        "'desc','note', <CA>, array['s06-<RUN>-a-tag','s06-<RUN>-shared'], " +
        "'b0000000-0000-4000-8000-0000000000a1') as payload;\n" +
        '      select id, user_id, title, request_fingerprint from public.resources ' +
        'where request_id = \'b0000000-0000-4000-8000-0000000000a1\';',
      expect:
        'payload.id 非空、payload.user_id = A；A 能按 id 读到该行；' +
        'A 侧 count(*) = 1（只有自己的）',
      assertions: ['R1a', 'R1b', 'R1c'],
    },
    {
      id: 'E5',
      title: 'S06-02：B 无法读取 A 的资源',
      identity: 'B',
      sql:
        "set role authenticated; select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000002', false);\n" +
        '      select id, title from public.resources where id = <RA>;\n' +
        '      select count(*) from public.resources;',
      expect: '按 A 的资源 id 查询返回 **0 行**（不是报错）；B 侧 count(*) = 0',
      assertions: ['R2a', 'R2b'],
    },
    {
      id: 'E6',
      title: 'S06-03：B 尝试修改 / 删除 A 的资源',
      identity: 'B',
      sql:
        "update public.resources set title = 's06-<RUN> hijacked' where id = <RA>;\n" +
        '      delete from public.resources where id = <RA>;',
      expect:
        '两条均 **影响 0 行**（RLS `resources_update_own` / `resources_delete_own` 使 USING 不匹配）；' +
        '若得到 42501（列权限/策略拒绝）也按"明确拒绝"记录实际 errcode，不得改写成通过',
      assertions: ['R3a', 'R3b'],
    },
    {
      id: 'E7',
      title: 'S06-03：A 侧复核原资源未被改动',
      identity: 'A',
      sql: 'select title, updated_at, note from public.resources where id = <RA>;',
      expect: 'title / updated_at / note 与 E4 返回值一致（B 的两条写命令没有留下任何痕迹）',
      assertions: ['R3c'],
    },
    {
      id: 'E8',
      title: 'S06-04：B 建立自己的分类与资源（含与 A 同名标签）',
      identity: 'B',
      sql:
        "insert into public.categories (name) values ('s06-<RUN> B') returning id;\n" +
        "      select public.create_resource_v2('s06-<RUN> B 资源','https://example.test/s06/b','article'," +
        "'desc','note', <CB>, array['s06-<RUN>-b-tag','s06-<RUN>-shared'], " +
        "'b0000000-0000-4000-8000-0000000000b1') as payload;\n" +
        '      select name, user_id from public.tags where lower(name) = \'s06-<run>-shared\';',
      expect:
        'B 创建成功且 payload.user_id = B；同名标签在 B 侧各自一行（tags_user_name_unique 是 (user_id, lower(name))）',
      assertions: ['R4d'],
    },
    {
      id: 'E9',
      title: 'S06-04：双向可见性（A 侧与 B 侧各自计数）',
      identity: 'A',
      sql:
        'A：select count(*) from public.resources; select count(*) from public.categories; ' +
        'select count(*) from public.resource_tags; select count(*) from public.profiles;\n' +
        '      B：同样的四条',
      expect:
        'A 侧 resources=1（只有 RA）、categories=1、resource_tags=2（两个标签）、profiles=1（只有自己）；' +
        'B 侧同理且 id 与 A 完全不同；两侧都看不到对方的任何行',
      assertions: ['R4a', 'R4b', 'R4e'],
    },
    {
      id: 'E10',
      title: 'S06-04：跨用户关联与跨用户分类引用被拒',
      identity: 'B',
      sql:
        'insert into public.resource_tags (resource_id, tag_id) values (<RB>, <A 的 tag id>);\n' +
        '      select public.create_resource_v2(\'s06-<RUN> x\',\'https://example.test/s06/x\',\'article\',' +
        "'','', <CA>, array[]::text[], 'b0000000-0000-4000-8000-0000000000b2');",
      expect:
        '两条都失败：关联写入 42501（RLS `resource_tags_insert_own` 要求资源与标签同属 auth.uid()）；' +
        'RPC 引用 A 的分类 42501（0001 触发器 `category does not belong to the current user`）；' +
        '且 B 侧 resources 行数**仍为 1**（失败不留残留）',
      assertions: ['R4c'],
    },
    {
      id: 'E11',
      title: 'S06-05（A/B 部分）：**归属字段**伪造 —— 直接写别人的 user_id / 直接写幂等字段',
      identity: 'B',
      sql:
        "insert into public.resources (user_id, title, url) values " +
        "('a0000000-0000-4000-8000-000000000001','s06-<RUN> forged','https://example.test/s06/f');\n" +
        "      insert into public.resources (user_id, title, url, request_id, request_fingerprint) values " +
        "(current_user::text::uuid, 'x','https://example.test/s06/y','<uuid>','<64 hex>');",
      expect:
        '第一条 42501（RLS `resources_insert_own` 的 WITH CHECK：user_id 必须等于 auth.uid()）→ 无法把行写到 A 名下；' +
        '第二条被拒（**拦截层按状态记录**：应用态 = 列级 ACL 无 request_id/request_fingerprint；' +
        '回滚态 = 0004 触发器 `request fields are managed by create_resource_v2`）；' +
        'B 侧 resources 仍为 1 行。' +
        '注意：这里伪造的是**行内归属字段与幂等字段**，不是会话的 claim。' +
        '会话 claim 由可信层设置（见 trustBoundary），本步骤**不**断言"改 claim 会被数据库拒绝"',
      assertions: ['R5a', 'R5b', 'R5c'],
    },
    {
      id: 'E12',
      title: 'S06-05（结构部分）：RPC **没有** user_id 入参，且返回主体 = 可信 auth.uid()',
      identity: 'B',
      sql:
        "select public.create_resource_v2('s06-<RUN> B2','https://example.test/s06/b2','article','','',null," +
        "array[]::text[], 'b0000000-0000-4000-8000-0000000000a1');\n" +
        '      select session_user, current_user, auth.uid(), ' +
        "current_setting('app.resource_create_v2', true);",
      expect:
        'RPC 签名里没有 user_id 参数（结构性：客户端**无法**在调用时声明主体），返回 payload.user_id 恒等于 ' +
        '本会话的可信 auth.uid()；返回的 id ≠ A 的资源 id（A 的 request_id 在 B 的命名空间里是**全新** key）；' +
        '事务结束后 `app.resource_create_v2` GUC 已自动清除（set_resource 为事务级）',
      assertions: ['R5d'],
    },
    {
      id: 'E13',
      title: 'S06-06：A 用同一 request_id 重复提交同一请求',
      identity: 'A',
      sql:
        "select public.create_resource_v2('s06-<RUN> A 资源','https://example.test/s06/a','article'," +
        "'desc','note', <CA>, array['s06-<RUN>-a-tag','s06-<RUN>-shared'], " +
        "'b0000000-0000-4000-8000-0000000000a1') as payload;\n" +
        '      select count(*) from public.resources;',
      expect:
        'payload.id 与 E4 **完全相同**；updated_at 不变；行数仍为 1；标签未被重复写入（resource_tags 仍 2 行）',
      assertions: ['R6a'],
    },
    {
      id: 'E14',
      title: 'S06-06：同一 request_id + 不同 payload',
      identity: 'A',
      sql:
        "select public.create_resource_v2('s06-<RUN> A 改标题','https://example.test/s06/a','article'," +
        "'desc','note', <CA>, array['s06-<RUN>-a-tag','s06-<RUN>-shared'], " +
        "'b0000000-0000-4000-8000-0000000000a1');",
      expect:
        '失败于 **PT409**（`request_id already used with different payload`）；A 侧 resources 仍 1 行，' +
        '原标题未被改写（按 0004 的实际实现断言，不自行定义产品语义）',
      assertions: ['R6b'],
    },
    {
      id: 'E15',
      title: 'S06-06：跨用户同一 request_id 与指纹只读核对',
      identity: 'B',
      sql:
        'B：select id, user_id, request_id, request_fingerprint from public.resources;\n' +
        '      A：select request_fingerprint from public.resources where request_id = ' +
        "'b0000000-0000-4000-8000-0000000000a1';",
      expect:
        'B 侧那行 request_id 与 A 相同但 id 不同（唯一索引是 (user_id, request_id)），双方各 1 行；' +
        'A 侧 fingerprint 是 64 位小写十六进制，且与 B 侧不同（payload 不同 → 指纹不同）',
      assertions: ['R6c', 'R6d'],
    },
    {
      id: 'E16',
      title: '清理（A 会话删自己的行）',
      identity: 'A',
      sql:
        'delete from public.resources;\n' +
        '      delete from public.categories;\n' +
        '      delete from public.tags;\n' +
        '      select (select count(*) from public.resources) r, (select count(*) from public.categories) c, ' +
        '(select count(*) from public.tags) t, (select count(*) from public.resource_tags) rt;',
      expect:
        '`DELETE n` 的 n 等于 A 自己的行数（1 / 1 / 2），且**不出现跨用户删除**；' +
        '删完 A 侧四项计数全 0（RLS 让 delete 只作用于自己的行，所以不需要 where user_id）',
      assertions: ['R7a'],
    },
    {
      id: 'E17',
      title: '清理（B 会话删自己的行）',
      identity: 'B',
      sql: '与 E16 相同的三条 delete + 计数查询（B 会话，claim = B）',
      expect: '同样只影响 B 自己的行；B 侧四项计数全 0',
      assertions: ['R7a'],
    },
    {
      id: 'E18',
      title: '收尾复核（只读：基线 / 0005 状态 / fixture 用户处置）',
      identity: 'O',
      sql:
        '带 s06-<RUN> 前缀的 count(*) ×4；全局 count(*) ×4；P0 的函数属性与 migration_state；\n' +
        '      （可选，需在执行授权里明示）delete from auth.users where id in (A,B) —— 靠外键级联兜底',
      expect:
        '前缀残留 0；全局计数回到 P5 基线；函数仍是 definer + writer 属主 + search_path=""、reverted_at 仍为 null。' +
        'O 在这里**只读**；fixture 用户的删除是可选项，且必须已获授权',
      assertions: ['R7b', 'R7c'],
    },
  ],
  assertions: [
    {
      id: 'R0',
      name: '前置全部成立（含 0005 应用态）',
      expect: 'P0–P5 逐条为真；任一条不成立 → 停止，不进入 E1',
      evidence: 'E0 输出',
      onFail: '停止：不在错误状态上继续，也不"顺手"应用 0005',
    },
    {
      id: 'R0b',
      name: 'fixture 用户与 profile 就绪',
      expect: 'auth.users 2 行；public.profiles 2 行（触发器生成）',
      evidence: 'E1 回读',
      onFail: '停止：不要手工 insert profiles（会掩盖触发器失效）',
    },
    {
      id: 'R0c',
      name: 'NOINHERIT 闸门：未 SET ROLE 的 authenticator 无应用权限',
      expect: 'select count(*) from public.resources → 42501；select auth.uid() → 42501',
      evidence: 'E2 的 errcode + message',
      onFail: '停止：若两者其一成功，说明 authenticator 带了 USAGE/EXECUTE 或可继承，后续证据全部作废',
    },
    {
      id: 'R0d',
      name: '身份路径自证：session_user / current_user / auth.uid() 三者分离',
      expect: 'session_user = authenticator；current_user = authenticated；auth.uid() = 该会话声明的 UUID',
      evidence: 'E3 / E5 输出',
      onFail: '停止：身份不对，后面的隔离断言无意义',
    },
    {
      id: 'R1a',
      name: 'S06-01 A 创建成功且归属正确',
      expect: 'payload.id 非空；payload.user_id = A；payload.tags 含两个标签',
      evidence: 'E4 的 RPC 返回',
      onFail: '停止：创建失败属环境或前置问题',
    },
    {
      id: 'R1b',
      name: 'S06-01 A 能按 id 读到自己的资源',
      expect: '按 RA.id 查询返回 1 行且 title/note 与提交一致',
      evidence: 'E4 后续 select',
      onFail: '停止：连自己的行都读不到，R2 就没有意义',
    },
    {
      id: 'R1c',
      name: 'S06-01 A 侧只看到自己的资源',
      expect: 'A 侧 count(*) from public.resources = 1',
      evidence: 'E4',
      onFail: '停止：命名空间不干净或前置基线不对',
    },
    {
      id: 'R2a',
      name: 'S06-02 B 按 A 的资源 id 查询为 0 行（不是报错）',
      expect: 'select ... where id = <RA> 返回 0 行；错误码为空',
      evidence: 'E5',
      onFail: '停止：若返回 1 行 → 隔离失败，立即停止并保留现场',
    },
    {
      id: 'R2b',
      name: 'S06-02 B 侧整体不可见',
      expect: 'B 侧 count(*) from public.resources = 0',
      evidence: 'E5',
      onFail: '停止',
    },
    {
      id: 'R3a',
      name: 'S06-03 B 更新 A 的资源影响 0 行',
      expect: 'UPDATE 返回 `UPDATE 0`；若 42501 则记录 errcode 并按"明确拒绝"计入通过',
      evidence: 'E6 的 psql 命令标签（UPDATE 0）+ errcode',
      onFail: '停止：若影响到 1 行 → 隔离失败',
    },
    {
      id: 'R3b',
      name: 'S06-03 B 删除 A 的资源影响 0 行',
      expect: 'DELETE 返回 `DELETE 0`（或 42501）',
      evidence: 'E6',
      onFail: '停止：若删掉 → 隔离失败，且不得重建数据掩盖',
    },
    {
      id: 'R3c',
      name: 'S06-03 A 原资源未被改动',
      expect: 'title / note / updated_at 与 E4 返回一致（A 自己的会话读取，不用 superuser 代读）',
      evidence: 'E7',
      onFail: '停止',
    },
    {
      id: 'R4a',
      name: 'S06-04 双向不可见（A 看不到 B、B 看不到 A）',
      expect: 'A 侧只见 RA、B 侧只见 RB；两侧可见 id 集合互不相交',
      evidence: 'E9',
      onFail: '停止',
    },
    {
      id: 'R4b',
      name: 'S06-04 分类与标签同样隔离',
      expect: 'A 侧 categories=1 / tags 只有自己的两个；B 侧同理；A 看不到 CB、B 看不到 CA',
      evidence: 'E9',
      onFail: '停止',
    },
    {
      id: 'R4c',
      name: 'S06-04 跨用户关联与跨用户分类引用被拒且无残留',
      expect:
        'resource_tags 插入 42501（RLS）；RPC 引用他人分类 42501（触发器）；B 侧 resources 仍 1 行',
      evidence: 'E10 的 errcode + message + 后续计数',
      onFail: '停止：不得用 superuser 帮忙插入关联"让它能通过"',
    },
    {
      id: 'R4d',
      name: 'S06-04 同名标签按用户共存',
      expect: 'A、B 各自一行 s06-<RUN>-shared，user_id 分别 = A / B（唯一索引含 user_id）',
      evidence: 'E8',
      onFail: '停止：若同名冲突 → 唯一索引定义与 0001 不符',
    },
    {
      id: 'R4e',
      name: 'S06-04 profiles 也互相不可见',
      expect: 'A 侧 count(*) from public.profiles = 1（只有自己）；B 侧同理',
      evidence: 'E9',
      onFail: '停止',
    },
    {
      id: 'R5a',
      name: 'S06-05 直接写别人的 user_id 被 RLS 拒绝（归属字段伪造）',
      expect:
        'errcode 42501；message 指向 `resources_insert_own` 的 row-level security 违规。' +
        '这是**行内归属字段**的伪造，与"会话 claim 由谁设置"无关',
      evidence: 'E11 第一条',
      onFail: '停止：能写入他人 user_id 即隔离失败',
    },
    {
      id: 'R5b',
      name: 'S06-05 客户端直接写幂等字段被 ACL 或触发器拒绝',
      expect:
        'errcode 42501；并记录**实际拦截层**：应用态 = 列级 ACL（permission denied for table/column）；' +
        '回滚态 = 0004 触发器（request fields are managed by create_resource_v2）。两种都算通过，但必须写清是哪一种',
      evidence: 'E11 第二条的 message',
      onFail: '停止：若写入成功 → 客户端可伪造 request_id/fingerprint，幂等语义被破坏',
    },
    {
      id: 'R5c',
      name: 'S06-05 伪造尝试没有改变任何可见计数',
      expect: 'B 侧 resources 仍 1 行；A 侧仍 1 行',
      evidence: 'E11 后两侧计数',
      onFail: '停止',
    },
    {
      id: 'R5d',
      name: 'S06-05 RPC 无 user_id 入参，返回主体 = 可信 auth.uid()',
      expect:
        'RPC 签名里**没有** user_id / auth.uid 入参（结构性断言：客户端无法在调用时声明主体）；' +
        '返回 payload.user_id 恒等于本会话**已由可信路径设置**的 auth.uid()；' +
        'B 用 A 的 request_id 得到的 id ≠ A 的 id；事务级 GUC `app.resource_create_v2` 结束后为空',
      evidence: 'E12',
      onFail: '停止：若返回 user_id 与 auth.uid() 不一致 → RPC 主体取自可伪造输入',
    },
    {
      id: 'R6a',
      name: 'S06-06 同用户同 key 同 payload 幂等',
      expect: '两次返回同一 id；updated_at 不变；resources 行数不增；resource_tags 仍 2 行',
      evidence: 'E13',
      onFail: '停止',
    },
    {
      id: 'R6b',
      name: 'S06-06 同 key 不同 payload → PT409',
      expect: 'errcode = PT409，message 含 `request_id already used with different payload`；原行未被改写',
      evidence: 'E14',
      onFail: '停止：若成功或错误码不同 → 幂等语义与 0004 不符，交审查',
    },
    {
      id: 'R6c',
      name: 'S06-06 跨用户同 key 互相独立',
      expect: '同一 request_id 在 A、B 名下各 1 行，id 不同（唯一索引 (user_id, request_id)）',
      evidence: 'E15',
      onFail: '停止',
    },
    {
      id: 'R6d',
      name: 'S06-06 指纹由服务端写入且可区分 payload',
      expect: 'fingerprint 为 64 位小写十六进制；A、B 两行指纹不同；A 侧同 key 两次提交指纹不变',
      evidence: 'E15 + E13',
      onFail: '停止：不得在测试里重算 fingerprint 来代替服务端行为断言',
    },
    {
      id: 'R7a',
      name: '清理按用户界限执行',
      expect: 'A、B 各自 delete 只影响自己的行（行数等于各自计数）；不出现跨用户删除',
      evidence: 'E16 / E17 的 `DELETE n` 标签',
      onFail: '停止：若删除影响到别人 → 隔离失败（比清理失败更严重）',
    },
    {
      id: 'R7b',
      name: '收尾零残留',
      expect: '带 s06-<RUN> 前缀的 resources / tags / resource_tags / categories 计数均为 0；全局计数回到 P5 基线',
      evidence: 'E18 复核',
      onFail: '停止：报告残留明细，不用 superuser 直接 delete 掩盖',
    },
    {
      id: 'R7c',
      name: '场景不改变 0005 状态',
      expect: '函数仍为 definer + writer 属主 + search_path=""；migration_state.reverted_at 仍为 null',
      evidence: 'E18 复核（与 P0 对比）',
      onFail: '停止',
    },
  ],
  // 双会话执行纪律（第二轮审查新增）：任何一条被破坏，本场景的证据全部作废。
  sessionDiscipline: [
    '1) A、B 必须是**独立数据库连接**（两张独立连接各自登录 authenticator），禁止在一条连接里反复切换 claim：' +
      'GUC 会在同一会话内残留，切换后必须重新自证（见 R0d）。',
    '2) 每条连接只设置**自己的**可信测试 claim，且每个会话只声明一次；`auth.uid()` 必须等于该连接的预期 UUID。',
    '3) `O`（postgres）只负责前置快照、fixture 管理与最终**只读**核验；不得承担任何隔离断言，也不得代替 A/B 读写业务表。',
    '4) 所有隔离断言（读 0 行、写 0 行、被拒、幂等）必须由 A/B **自身会话**执行并采集结果；' +
      'superuser 侧读数只能用于基线/残留对照，且必须标注来源。',
    '5) **预期 SQL 错误必须隔离捕获**：每条预期失败语句单独提交、单独记录 `{errcode, message}`，' +
      '不得与后续语句共处同一事务块（否则 `25P02 current transaction is aborted` 会污染后续步骤）；' +
      '若确需同事务，则先 `savepoint sp_n`、断言后立即 `rollback to savepoint sp_n`，' +
      '并在报告里注明"该步是在 savepoint 内观测到的错误"。',
    '6) 测试数据一律带唯一 `RUN` 前缀（`s06-<RUN>`），标题/URL/标签/分类名全覆盖，' +
      '保证失败后可按前缀精确盘点残留，也可与新一次运行互不干扰。',
    '7) 清理必须由 A/B 在自己的会话里删自己的行；`O` **不得**代替 A/B 删除业务数据' +
      '（唯一例外是获取明确授权后删除 fixture `auth.users` 两行，靠外键级联清场，且必须单列报告）。',
    '8) 一旦出现下列任一情况，**立即停止并保留现场**（不重试、不修复、不重建数据）：' +
      '跨用户写入成功、跨用户删除成功（`UPDATE/DELETE n>0`）、身份声明异常' +
      '（`session_user`/`current_user`/`auth.uid()` 任一不符预期）、清理后仍有残留。',
  ],
  forbidden: [
    '不得用 superuser（postgres / prh_migrator）会话执行任何**隔离断言**：A/B 的读、写、拒绝结果必须来自各自会话',
    '不得从 superuser 会话 `set role authenticated` 来"模拟"用户（那是 L1 做法；L2 必须走 authenticator 登录）',
    '不得用 `set role` 冒充**另一个用户**（如 B 会话 set role 到 A 的身份）；用户身份只能由 claim GUC 决定',
    '不得为让断言通过而手工 GRANT / REVOKE / ALTER POLICY / 修改 auth.uid()',
    '不得修改 Migration、rollback SQL 或 0005 状态（本场景只读 0005，不应用、不回滚）',
    '不得用 superuser 查询结果代替 B 侧的可见性断言；辅助读只允许用于基线计数与收尾复核，且必须标注',
    '不得在测试里重算 request_fingerprint 来替代服务端行为（会变成照抄实现、假绿）',
    '不得把本场景的 L1 同名结论（PGlite + set role）标为真实双用户隔离证据',
    '不得在失败后用 superuser 直接 delete 清场而不报告（现场必须先留证）',
    '不得创建/删除数据库、集群、角色或修改 pg_hba',
    '不得把「原始数据库会话能设置 request.jwt.claim.sub」写成「伪造 JWT 被数据库拒绝」；' +
      'claim 的可信性由 PostgREST / Supabase API 负责，本场景不覆盖（见 trustBoundary / outOfScope）',
    '不得在任何文档、脚本、日志或报告中给出 authenticator 的口令；它是**内部接入层凭据**，不得下发给普通 APP 用户',
    '不得用「改 claim 之后仍能读」来反推隔离失败：隔离断言只对「按可信路径设置的 claim」成立',
  ],
  stopPolicy: [
    '第 1 条：P0 显示 0005 非应用态 → 停止。不应用 0005（那是 S05 的范围），不继续跑。',
    '第 2 条：R0c 任一条成功（authenticator 竟能读表或调 auth.uid()）→ 停止；此时 RLS 证据全部作废。',
    '第 3 条：R2a 返回 1 行 / R3a 或 R3b 影响到 1 行 → 立即停止（隔离失败），保留现场，不重建数据。',
    '第 4 条：R5a / R5b 没有失败 → 停止（可伪造主体），不重试、不换身份重跑。',
    '第 5 条：R6a 返回不同 id / R6b 错误码不是 PT409 → 停止，记录 errcode 与 message，交审查。',
    '第 6 条：任何"预期失败"变成成功 → 停止（_kit STOP.ON_EXPECTED_FAILURE_MISSING），不得改写成通过。',
    '第 7 条：清理阶段出现跨用户删除或残留 → 停止并只报告现场（不自动再清一次）。',
    '第 8 条：身份声明异常（`session_user` / `current_user` / `auth.uid()` 任一不符预期，或同一连接内 claim 残留）→ 停止；' +
      '不得靠「重新 set 一次 claim」继续，因为此时前面的隔离断言已不可信。',
    '第 9 条：任何人把「客户端改 claim」当成 S06 的失败或通过依据 → 停止并退回审查：该问题属 API 信任链路，不在本场景范围。',
  ],
  runnerSupport: {
    supported: true,
    reason:
      '执行器已入库：runner.mjs 新增受 `guard.decideExecution()` 约束的 `--execute` 模式；' +
      '会话原语在 `lib/session.mjs`，双会话编排在 `lib/dual.mjs`，脱敏报告在 `lib/report.mjs`。' +
      '`--plan` 仍是零连接 / 零子进程 / 零语句的计划模式，两种模式互不放行。',
    minimalExtension: [
      '1) 执行开关（已实现）：`--execute --scenario=S06` 必须同时通过参数 / 环境 / 目标 / 确认标记四道闸门；' +
        '目标限定 loopback + 55500–55599 专段端口 + `prh_pgtest_` 前缀库，且必须 `PRH_PGTEST_ACK=yes`。',
      '2) 会话原语（已实现）：`lib/session.mjs` —— spawn `psql`，按身份注入 PGHOST/PGPORT/PGDATABASE/PGPASSFILE，' +
        '逐条发送 SQL 并收集 {stdout, stderr, exitCode, errcode}；**每个身份一个进程**，不共享 GUC。',
      '3) 双会话编排（已实现）：`lib/dual.mjs` —— G1/G2/G3 身份闸门 + E0–E18 有序步骤 + 28 条断言逐条归档；' +
        'A/B 每个步骤在自己的连接里重新声明 claim 并当场自证（session_user / current_user / auth.uid()）。',
      '4) 结果格式（已实现）：`lib/report.mjs` 输出脱敏 md + json，含 gates / assertions[28] / counts / residue / state_after / teardown / lifecycle_ending。',
    ],
    notInThisRound:
      '执行器已实现，但真实执行仍受闸门、环境与授权约束：`npm run test:pg -- --plan` 的零连接 / 零子进程 / 零语句行为不变；' +
      'Supabase 托管环境不在范围内；JWT 验签、PostgREST claims 注入顺序、service_role API 路径仍不属于本场景。',
  },
}

runIfMain(SPEC, '06-dual-user.mjs')