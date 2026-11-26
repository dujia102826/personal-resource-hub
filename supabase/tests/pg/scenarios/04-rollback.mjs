#!/usr/bin/env node
// PRH · 场景 S04 · 0005 回滚（非 superuser 必败 / superuser 全项还原）（PLAN ONLY）
//
// 阶段：P4（回滚验证）
// 覆盖历史：T6（非 superuser 分支失败 + superuser 分支还原）
// 执行身份：prh_migrator（期望失败）→ postgres（期望成功）
//
// A1 修订（2026-11-25，必须先读）：
//   本集群 prh_internal.migration_state.prior_function_owner = prh_migrator，**就是执行者自己**。
//   回滚脚本 R4(b) 的 `grant <prior owner> to prh_resource_writer with set true` 因此是一次自授；
//   历史 T6 的 `permission denied to grant role "<prior owner>"` 只复现于 prior owner ≠ 执行者的集群。
//   而在 S03 清理之后，非 superuser 回滚**必然先死在 R4(a)**：`grant prh_resource_writer to
//   prh_migrator with set true` 需要 writer 的 ADMIN，此时已不存在 → 42501。
//   因此本场景的断言是：**必须失败 + 事务完整回滚 + 实际步号与 errcode 原样记录**，
//   不套用历史步号（见 A1 与 D1）。
//
// A2 修订（2026-11-25，S04 首轮 D6 FAIL 的根因修复）：
//   首轮 C3（postgres 执行）在 D6 上残留两项直授：auth schema USAGE 与 auth.uid() EXECUTE。
//   根因是 **grantor 错配**，而非守卫失效：PG 17 的 REVOKE 只会撤销"由执行者本人直接授予"
//   的条目，而 superuser 执行时按**对象属主**身份处理（doc: sql-revoke.html "Notes"）；
//   auth / auth.uid() 属主是 postgres，条目 grantor 却是 prh_migrator ⇒ 普通 REVOKE 静默
//   no-op（无 ERROR、无 WARNING）。修复：rollback R5a 用 aclexplode 查出真实 grantor，
//   再 SET LOCAL ROLE 到该角色撤销、随即 RESET ROLE；R7 增加直授 ACL 全库扫描与
//   执行身份复位断言。D6 口径**不变且更严**：残留必须为 0，不是放宽。
//   PGlite 回归：supabase/tests/rollback_grantor_semantics.test.mjs（27 项）、
//   supabase/tests/rollback_0005.test.mjs（29 项）。真实 PG 17.12 上的 C3 重验需新一轮授权。
//
// 纪律：本文件不连接数据库、不读 env、不起子进程、不执行任何语句。

import { runIfMain } from './_kit.mjs'

export const SPEC = {
  id: 'S04',
  title: '0005 回滚：非 superuser 必败（记录实际步号）+ superuser 全项还原',
  stage: 'P4',
  covers: 'T6 / T6b + A1 修订',
  requiresApproval:
    '阶段 P4 执行授权（含"允许以 postgres 执行 0005 回滚脚本"，以及"允许 prh_migrator 执行一次失败的尝试"）',
  identities: [
    {
      id: 'M',
      description:
        'prh_migrator：LOGIN / CREATEROLE / NOSUPERUSER · 真实 TCP + SCRAM。只承担 C2（必然失败的回滚尝试）',
    },
    {
      id: 'S',
      description:
        'postgres：bootstrap superuser · 本地 socket/peer。承担 C1（快照）、C3（正式回滚）、C4（还原核对）',
    },
  ],
  preconditions: [
    {
      id: 'P0',
      name: '0005 处于应用态，且 S03 的 CASCADE 清理已完成（成员关系 0 行）',
      expect:
        "函数属主 = prh_resource_writer、prosecdef = true、search_path = ''；" +
        'prh_internal.migration_state 中 20261123000100 存在且 reverted_at 为 null；' +
        "pg_auth_members 中 writer 相关行数 = 0",
      evidence:
        'select prosecdef, pg_get_userbyid(proowner), proconfig from pg_proc where oid = ' +
        "'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure; " +
        'select migration, prior_function_owner, applied_at, reverted_at from prh_internal.migration_state; ' +
        "select count(*) from pg_auth_members where roleid = 'prh_resource_writer'::regrole;",
    },
    {
      id: 'P1',
      name: '记账行记录了真实的 prior owner',
      expect: 'prior_function_owner = prh_migrator（= 0005 首次应用的执行者）；该角色存在；不在拒绝名单内',
      evidence: 'select prior_function_owner from prh_internal.migration_state where migration = \'20261123000100\';',
    },
    {
      id: 'P2',
      name: '回滚前快照已采集（供 D2 / D4–D8 逐项比对）',
      expect: '记录：函数属主/prosecdef/proconfig、函数 ACL、7 条策略的 polroles、writer 的表级与列级权限、记账行三列、成员关系行数',
      evidence: '见 C1 的取证清单',
    },
  ],
  steps: [
    {
      id: 'C1',
      title: '回滚前快照（只读）',
      identity: 'S',
      sql: 'P0 / P1 / P2 的取证语句（全部 SELECT）',
      expect: '快照保存，后续每一步都与它逐项对比',
      assertions: [],
    },
    {
      id: 'C2',
      title: '非 superuser 回滚尝试（期望失败）',
      identity: 'M',
      sql:
        'env PGPASSFILE=<prh_migrator 的 pgpass> psql -h 127.0.0.1 -p PORT -U prh_migrator -d prh_pgtest_s01 ' +
        '-v ON_ERROR_STOP=1 -1 -f supabase/rollback/20261123000100_resource_writer_security.rollback.sql',
      expect:
        '失败（预期 42501）。A1 修订后的口径：**失败即通过本步**，但失败步与 errcode 必须原样记录；' +
        '在 S03 已清理的库上，预期失败于 R4(a)（缺 writer 的 ADMIN），记录为准',
      assertions: ['D1', 'D2'],
    },
    {
      id: 'C3',
      title: 'superuser 正式回滚',
      identity: 'S',
      sql:
        'sudo -u postgres psql -p PORT -d prh_pgtest_s01 -v ON_ERROR_STOP=1 -1 ' +
        '-f supabase/rollback/20261123000100_resource_writer_security.rollback.sql',
      expect:
        'exit 0；R7 自检块通过（prosecdef=false、属主=prior owner、authenticated 恢复表级 INSERT、writer 无权限、' +
        'writer 直授 ACL 全库扫描 = 0、current_user = session_user）',
      assertions: ['D3'],
    },
    {
      id: 'C4',
      title: '还原核对（只读）',
      identity: 'S',
      sql: 'D4–D8 的取证语句',
      expect: '函数属性、策略、writer 权限、记账、成员关系全部回到 0004 形态，且没有新增成员关系',
      assertions: ['D4', 'D5', 'D6', 'D7', 'D8'],
    },
  ],
  assertions: [
    {
      id: 'D1',
      name: '非 superuser 回滚必须失败，并记录实际失败步与 errcode',
      expect:
        '失败（S03 之后预期 42501，步号 R4(a)）；报告必须写明：实际步号、errcode、message、当时身份、' +
        '以及 prior_function_owner 与执行者是否同一角色。**不得**把步号写成历史 T6 的 R4(b)',
      evidence: 'psql stderr 原文 + \\errverbose（errcode/message/hint/detail）',
      onFail: '若竟然成功 → 立即停止（见停止策略第 1 条），不执行 C3',
    },
    {
      id: 'D2',
      name: '失败尝试的事务完整回滚（对象与记账零变化）',
      expect:
        '函数属主仍 = prh_resource_writer、prosecdef 仍 = true、proconfig 仍含 search_path=""；' +
        '策略 polroles 不变；writer 权限不变；migration_state 的 reverted_at 仍为 null；成员关系仍 0 行',
      evidence: 'C1 快照 vs C2 之后的逐项对比查询',
      onFail: '停止：留下半个回滚状态，任何后续结论都不可信',
    },
    {
      id: 'D3',
      name: 'superuser 回滚成功且 R7 自检通过',
      expect: 'psql exit = 0；日志出现 COMMIT；R7 自检未抛异常',
      evidence: '退出码 + 完整日志',
      onFail: '停止：记录日志，不重试、不手工补步骤',
    },
    {
      id: 'D4',
      name: '函数属性还原为 0004 形态',
      expect:
        "属主 = prh_migrator（prior_function_owner）、prosecdef = false、proconfig 含 search_path=\"\"；" +
        '函数 ACL 中 authenticated 仍有 EXECUTE、anon 无 EXECUTE',
      evidence: 'pg_proc + aclexplode 只读查询',
      onFail: '停止：还原不完整',
    },
    {
      id: 'D5',
      name: '7 条 RLS 策略回到 authenticated-only',
      expect: 'categories/resources/tags/resource_tags 的 7 条策略 polroles 中不再含 prh_resource_writer',
      evidence: 'pg_policy 只读查询',
      onFail: '停止：策略未还原',
    },
    {
      id: 'D6',
      name: 'writer 的对象权限被收回（含 auth schema / auth.uid() 直授，按 grantor 口径核验）',
      expect:
        'has_table_privilege(writer, resources, SELECT) = false；has_column_privilege(writer, resources, request_id, INSERT) = false；' +
        "has_schema_privilege(writer, 'auth', 'USAGE') = false；has_function_privilege(writer, 'auth.uid()', 'EXECUTE') = false；" +
        '且 R7 的直授 ACL 全库扫描（aclexplode，grantee=writer，含 schema/table/column/function/database/tablespace）= 0 条。' +
        "例外：has_schema_privilege(writer, 'public', 'USAGE') 仍可为 true —— 该项来自 PUBLIC 隐式授权（grantee=0），" +
        '不属于 writer 直授；必须在报告中按"非缺陷"说明，不得据此判 FAIL',
      evidence:
        "has_*_privilege 批量查询（列级 4 参）+ aclexplode 直授扫描（含 grantor / privilege / grant_option），" +
        '两者必须一致：has_* 为 false ↔ 扫描无条目；若 has_* 为 true 而扫描为 0，必须解释为 PUBLIC 或角色继承',
      onFail: '停止：保留实际值，交审查（S04 首轮即因 auth.uid() EXECUTE 残留在此 FAIL，见根因 grantor 错配）',
    },
    {
      id: 'D7',
      name: '记账正确：reverted_at 非空，prior_function_owner 未被改写',
      expect: 'reverted_at is not null；prior_function_owner 仍 = prh_migrator；migration 仍唯一一行',
      evidence: 'migration_state 只读查询',
      onFail: '停止：记账被改写会毁掉下一次回滚的恢复依据',
    },
    {
      id: 'D8',
      name: '回滚没有创建成员关系、也没有 DROP 角色',
      expect:
        "pg_auth_members 中 writer 相关行数仍 = 0；prh_resource_writer 角色仍存在（NOLOGIN）",
      evidence: 'pg_auth_members + pg_roles 只读查询',
      onFail: '停止：成员关系或角色被改动，与"回滚只回收权限"的契约冲突',
    },
  ],
  forbidden: [
    '不得修改 rollback SQL 或任何 Migration（回滚脚本按原样执行）',
    '不得用 superuser 伪装成非 superuser 步骤（C2 必须真的以 prh_migrator 执行）',
    '不得在 C2 失败后手工 GRANT/REVOKE 去"修好"现场',
    '不得 DROP ROLE prh_resource_writer',
    '不得跳过 C2 直接做 C3（C2 的失败本身就是证据）',
    '不得顺手 CLEANUP（成员关系已由 S03 处理；C3 之后若出现残留才算缺陷）',
  ],
  stopPolicy: [
    '第 1 条：C2 **成功**（非 superuser 回滚竟然跑完）→ 立即停止，不执行 C3。这与 A1 的"必须失败"冲突，' +
      '说明 R4 的非 superuser 分支在该环境可用（例如执行者恰好对 prior owner 具备 ADMIN），' +
      '按 DEVIATION 记录并交审查；不得改写成"通过"，也不得用 superuser 重跑冒充。',
    '第 2 条：C2 失败步与"预期 R4(a)"不同（例如 R4(b)、R5 或更早）→ **不算失败**：按 A1，' +
      '记录实际步号与 errcode 后继续；报告必须解释该步为什么先被触发。',
    '第 3 条：C2 失败但 D2 不成立（对象/记账有变化）→ 立即停止，保留现场。',
    '第 4 条：C3 失败 → 立即停止；不重试、不拆步手工执行、不跳过 R7 自检。',
    '第 5 条：D1–D8 任一 FAIL → 立即停止；不做补救性 GRANT/REVOKE，不重跑场景。',
  ],
}

runIfMain(SPEC, '04-rollback.mjs')