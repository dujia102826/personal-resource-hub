#!/usr/bin/env node
// PRH · 场景 S05 · cleanup 后重放 0005（S2 拒绝非 superuser / superuser 成功且记账归零）（PLAN ONLY）
//
// 阶段：P5（记账修复真实环境复验）
// 覆盖历史：T7-A / T7-B（并补 S4 记账修复与 S9 自检闸门的真实 PostgreSQL 复验）
// 执行身份：prh_migrator（期望被拒）→ postgres（期望成功）
//
// 为什么必须先有 S03 与 S04：
//   - S03 的 CASCADE 清理移除了 migrator 对 writer 的 ADMIN。0005 的 S2 闸门要对
//     authenticated / anon / service_role / authenticator 执行 `revoke prh_resource_writer …`，
//     该动作需要 writer 的 ADMIN OPTION；没有它 → 42501 → 这正是 S05 的"非 superuser 被拒"。
//   - S04 的 superuser 回滚会写入 reverted_at，S05 才有一份"非空的回滚标记"可被 S4 的
//     `on conflict … do update set reverted_at = null` 清掉；否则"归零"断言会平凡通过（假绿）。
//
// 纪律：本文件不连接数据库、不读 env、不起子进程、不执行任何语句。

import { runIfMain } from './_kit.mjs'

export const SPEC = {
  id: 'S05',
  title: 'cleanup 后重放 0005：非 superuser 被 S2 拒绝；superuser 成功且 reverted_at 归零',
  stage: 'P5',
  covers: 'T7-A / T7-B + S4 记账修复 + S9 自检闸门',
  requiresApproval:
    '阶段 P5 执行授权（含"允许以 prh_migrator 执行一次失败的 0005 重放"与"允许以 postgres 正式重放 0005"）',
  identities: [
    {
      id: 'M',
      description:
        'prh_migrator：LOGIN / CREATEROLE / NOSUPERUSER · 真实 TCP + SCRAM。只承担 E2（必然失败的重放）',
    },
    {
      id: 'S',
      description: 'postgres：bootstrap superuser · 本地 socket/peer。承担 E1（快照）、E3（正式重放）、E4（核对）',
    },
  ],
  preconditions: [
    {
      id: 'P0',
      name: '0005 已回滚（S04 的 C3 已完成）',
      expect:
        '函数属主 = prh_migrator、prosecdef = false；migration_state.reverted_at **非空**；' +
        'prior_function_owner 仍 = prh_migrator',
      evidence:
        'select prosecdef, pg_get_userbyid(proowner) from pg_proc where oid = ' +
        "'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure; " +
        'select prior_function_owner, reverted_at from prh_internal.migration_state;',
    },
    {
      id: 'P1',
      name: 'S03 的清理仍在生效（成员关系 0 行）',
      expect:
        "pg_auth_members 中 writer 相关行数 = 0；pg_has_role('prh_migrator','prh_resource_writer', x) 全 false，x ∈ {member, usage, set}",
      evidence: 'pg_auth_members + 三条 pg_has_role',
    },
    {
      id: 'P2',
      name: 'writer 角色仍存在且属性安全',
      expect: 'prh_resource_writer 存在；NOLOGIN / NOSUPERUSER / NOINHERIT / NOBYPASSRLS / NOCREATEDB / NOCREATEROLE',
      evidence: 'select * from pg_roles where rolname = \'prh_resource_writer\';',
    },
  ],
  steps: [
    {
      id: 'E1',
      title: '重放前快照（只读）',
      identity: 'S',
      sql: 'P0 / P1 / P2 的取证语句 + 记录 applied_at',
      expect: '快照保存；后续每一步与它逐项对比',
      assertions: [],
    },
    {
      id: 'E2',
      title: '非 superuser 重放（期望被 S2 拒绝）',
      identity: 'M',
      sql:
        'env PGPASSFILE=<prh_migrator 的 pgpass> psql -h 127.0.0.1 -p PORT -U prh_migrator -d prh_pgtest_s01 ' +
        '-v ON_ERROR_STOP=1 -1 -f supabase/migrations/20261123000100_resource_writer_security.sql',
      expect:
        '失败于 S2（`revoke prh_resource_writer from <role>` 需要 writer 的 ADMIN OPTION，已随 S03 消失 → 42501）；' +
        '事务完整回滚，库回到 E1 快照',
      assertions: ['R1', 'R2'],
    },
    {
      id: 'E3',
      title: 'superuser 正式重放',
      identity: 'S',
      sql:
        'sudo -u postgres psql -p PORT -d prh_pgtest_s01 -v ON_ERROR_STOP=1 -1 ' +
        '-f supabase/migrations/20261123000100_resource_writer_security.sql',
      expect: 'exit 0；S9 自检通过；不产生任何新的成员关系',
      assertions: ['R3'],
    },
    {
      id: 'E4',
      title: '重放结果核对（只读）',
      identity: 'S',
      sql: 'R4–R9 的取证语句',
      expect: '函数回到 writer 属主 + SECURITY DEFINER；记账 reverted_at 归零且 prior owner 未被覆盖；无新残留',
      assertions: ['R4', 'R5', 'R6', 'R7', 'R8', 'R9'],
    },
  ],
  assertions: [
    {
      id: 'R1',
      name: '非 superuser 重放被 S2 拒绝（errcode 42501）',
      expect: '失败于 S2；errcode 42501；报告写明失败语句（revoke prh_resource_writer from <role>）与当时身份',
      evidence: 'psql stderr 原文 + \\errverbose',
      onFail: '若竟然成功 → 立即停止（停止策略第 1 条），不执行 E3',
    },
    {
      id: 'R2',
      name: '失败重放的事务完整回滚',
      expect:
        '函数属主仍 = prh_migrator、prosecdef 仍 = false；migration_state 的 reverted_at 仍非空、applied_at 未变；' +
        'writer 未获得任何权限；成员关系仍 0 行',
      evidence: 'E1 快照 vs E2 之后的逐项对比',
      onFail: '停止：留下半个重放状态',
    },
    {
      id: 'R3',
      name: 'superuser 重放成功且 S9 自检通过',
      expect:
        'psql exit = 0；日志无 ERROR；S9 未抛异常（含"记账不得残留 reverted_at"那一条）；' +
        '记账状态三项（reverted_at 归零、prior_function_owner 未被覆盖、applied_at 前进）成立。' +
        '注意：E3 用 `psql -1` 执行时 psql 不打印其内部的 BEGIN/COMMIT，' +
        '**不得**把日志缺少字面 COMMIT 判为失败。',
      evidence: '退出码 + 完整日志（无 ERROR）+ 记账只读查询 + S9 未抛异常',
      onFail: '停止：不重试、不手工补 GRANT',
    },
    {
      id: 'R4',
      name: '函数回到 SECURITY DEFINER + writer 属主 + 空 search_path',
      expect: "prosecdef = true；属主 = prh_resource_writer；proconfig 含 search_path=\"\"",
      evidence: 'pg_proc 只读查询',
      onFail: '停止：重放不完整',
    },
    {
      id: 'R5',
      name: '记账修复生效：reverted_at 归零，prior_function_owner 未被覆盖',
      expect:
        'reverted_at is null；prior_function_owner 仍 = prh_migrator（S4 的 on conflict 不写该列）；' +
        'applied_at 晚于 E1 记录的值；migration_state 仍只有 1 行',
      evidence: 'migration_state 只读查询（三列 + count(*)）',
      onFail: '停止：这是 S4/S9 复验的核心，失败即视为记账修复未达成',
    },
    {
      id: 'R6',
      name: '重放没有制造新的成员关系残留（superuser 路径不进 S5 的临时授权分支）',
      expect:
        "pg_auth_members 中 writer 相关行数 = 0；pg_has_role('prh_migrator','prh_resource_writer', x) 全 false，x ∈ {member, usage, set}",
      evidence: 'pg_auth_members + 三条 pg_has_role',
      onFail: '停止：出现新残留说明 S5 的 `pg_has_role(current_user,…,SET)` 短路假设被破坏',
    },
    {
      id: 'R7',
      name: 'S9 闸门要点复核（不依赖日志，直接查目录）',
      expect:
        'writer 列级 INSERT resources.request_id = true；writer UPDATE resources.title = false；' +
        'writer public.CREATE = false；authenticated 不能 INSERT resources.request_id；' +
        'resources_insert_own 策略 polroles 含 prh_resource_writer',
      evidence: 'has_column_privilege / has_schema_privilege / pg_policy',
      onFail: '停止：门禁未收敛',
    },
    {
      id: 'R8',
      name: '对象完整性',
      expect: 'create_resource_v2 存在；6 张业务表仍在；7 条 RLS 策略仍在；prh_internal.migration_state 仍在且 RLS 启用',
      evidence: 'to_regprocedure / pg_class / pg_policy / pg_class.relrowsecurity',
      onFail: '停止：重放破坏了对象集合',
    },
    {
      id: 'R9',
      name: '重放不改变 writer 的角色属性',
      expect: 'writer 仍 NOLOGIN / NOSUPERUSER / NOINHERIT / NOBYPASSRLS / NOCREATEDB / NOCREATEROLE（S1 复用检查）',
      evidence: 'pg_roles 只读查询',
      onFail: '停止：角色属性被改动',
    },
  ],
  forbidden: [
    '不得用 superuser 伪装 E2（非 superuser 被拒本身就是证据）',
    '不得在 E2 成功或失败后手工 GRANT writer 的 ADMIN "让它能重放"',
    '不得修改 Migration 或 rollback SQL',
    '不得跳过 S04（没有 reverted_at 非空，"归零"断言就是假绿）',
    '不得在重放后手工补 DROP/REVOKE 去"整理"状态',
    '不得把 S9 通过的日志当作目录断言（R7 必须直接查目录）',
    '不得把 `psql -1` 日志缺少字面 COMMIT 判为 R3 失败（psql 不打印自己的 BEGIN/COMMIT）',
    '不得把 PGlite 反证（replay_accounting_negative.test.mjs）当作真实 PostgreSQL 的负向证据（L1 ≠ L3）',
  ],
  stopPolicy: [
    '第 1 条：E2 **成功** → 立即停止，不执行 E3。说明 writer 的 ADMIN 仍存在（S03 未生效或顺序被违反），' +
      'S2 闸门的拒绝证据不成立；按 DEVIATION 记录并交审查，不得改写成"通过"。',
    '第 2 条：E2 失败的 errcode 不是 42501 → 立即停止，记录 errcode/message/hint/detail 与身份，不重试。',
    '第 3 条：E2 之后 R2 不成立（状态有变化）→ 立即停止，保留现场。',
    '第 4 条：E3 失败 → 立即停止；不重试、不拆步手工执行、不手工补授权。',
    '第 5 条：R1–R9 任一 FAIL → 立即停止；不做补救性 GRANT/REVOKE，不重跑场景。',
  ],
}

runIfMain(SPEC, '05-replay.mjs')