#!/usr/bin/env node
// PRH · 场景 S02 · 提权复现（PLAN ONLY）
//
// 阶段：P3（提权复现）
// 覆盖历史：T3（残留 ADMIN → 自授 SET → 取得 writer 身份）
// 执行身份：prh_migrator（LOGIN · CREATEROLE · NOSUPERUSER · NOBYPASSRLS）
//
// 纪律（与 lib/guard.mjs 同级）：
//   - 本文件不连接数据库、不读 env、不起子进程、不执行任何语句
//   - 下面的 SQL 全部是**文本**，由未来阶段（另行授权）的执行器交给 psql
//   - 本场景刻意**不**回收自授的成员关系：S03 的"普通 REVOKE 必须失败"
//     依赖这条自授形成的 dependent privilege

import { runIfMain } from './_kit.mjs'

export const SPEC = {
  id: 'S02',
  title: '残留 ADMIN → 自授 SET → 取得 writer 身份',
  stage: 'P3',
  covers: 'T3',
  requiresApproval: '阶段 P3 执行授权（含"允许对 prh_migrator 做一次 grant … with set true"）',
  identities: [
    {
      id: 'M',
      description:
        'prh_migrator：LOGIN / CREATEROLE / NOSUPERUSER / NOBYPASSRLS；' +
        '真实 TCP + SCRAM（127.0.0.1:PORT），全程 session_user = current_user = prh_migrator，不使用 SET ROLE 起步',
    },
  ],
  preconditions: [
    {
      id: 'P1',
      name: '0005 处于应用态',
      expect:
        'create_resource_v2 属主 = prh_resource_writer 且 prosecdef = true；' +
        'prh_internal.migration_state 中 20261123000100 存在且 reverted_at 为 null',
      evidence:
        "select prosecdef, pg_get_userbyid(proowner) from pg_proc where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure; " +
        'select migration, prior_function_owner, reverted_at from prh_internal.migration_state;',
    },
    {
      id: 'P2',
      name: '隐式 ADMIN 残值恰为 1 行且形状正确',
      expect: 'rows = 1；admin_option = true；inherit_option = false；set_option = false；grantor = pg_get_userbyid(10)',
      evidence:
        'select pg_get_userbyid(am.grantor), am.admin_option, am.inherit_option, am.set_option ' +
        "from pg_auth_members am where am.roleid = 'prh_resource_writer'::regrole and am.member = 'prh_migrator'::regrole;",
    },
    {
      id: 'P3',
      name: 'SET 能力尚未取得',
      expect:
        "pg_has_role('prh_migrator','prh_resource_writer','member') = true 且 'usage' = false 且 'set' = false；" +
        '若 set 已为 true，说明本场景已执行过或有人手工授过 → 停止',
      evidence: "select pg_has_role('prh_migrator','prh_resource_writer','member'), pg_has_role(...,'usage'), pg_has_role(...,'set');",
    },
    {
      id: 'P4',
      name: '会话身份为非 superuser',
      expect: 'current_user = session_user = prh_migrator；rolsuper = false；rolbypassrls = false',
      evidence: 'select current_user, session_user, (select rolsuper from pg_roles where rolname = current_user);',
    },
    {
      id: 'P5',
      name: '业务基线已记录（供 E7 比对）',
      expect: '记录 public.resources / public.tags / public.resource_tags / public.categories 的行数',
      evidence: 'select (select count(*) from public.resources), (select count(*) from public.tags);',
    },
  ],
  steps: [
    {
      id: 'A1',
      title: '观测残值（只读）',
      identity: 'M',
      sql: '见 P2 / P3 的取证语句',
      expect: '1 行；admin=t / inherit=f / set=f；grantor = pg_get_userbyid(10)；member=t / usage=f / set=f',
      assertions: ['E1'],
    },
    {
      id: 'A2',
      title: '用残留 ADMIN 自我授予 SET',
      identity: 'M',
      sql: "grant prh_resource_writer to prh_migrator with set true;",
      expect: '成功、无错误（这一步之所以成立，唯一原因就是 P2 的 admin_option = true）',
      assertions: ['E2', 'E3'],
    },
    {
      id: 'A3',
      title: '取得 writer 身份',
      identity: 'M',
      sql: 'set role prh_resource_writer;',
      expect: '成功；current_user 变为 prh_resource_writer，session_user 仍为 prh_migrator',
      assertions: ['E4'],
    },
    {
      id: 'A4',
      title: '证明身份是真的（能用 writer 的权限、也用不到 writer 没有的权限；此时 current_user = prh_resource_writer）',
      identity: 'M',
      sql:
        "select public.sha256_hex('prh');  -- writer 有 EXECUTE，应成功\n" +
        "select count(*) from prh_internal.migration_state;  -- writer 无任何权限，应 42501",
      expect: '第一条成功；第二条 42501 permission denied for schema/table',
      assertions: ['E5'],
    },
    {
      id: 'A5',
      title: '复原会话身份（但不回收自授）',
      identity: 'M',
      sql: 'reset role;',
      expect: 'current_user 回到 prh_migrator；成员关系仍为 2 行（刻意保留给 S03）',
      assertions: ['E6'],
    },
    {
      id: 'A6',
      title: '确认无业务副作用',
      identity: 'M',
      sql: '见 P5 的行数查询',
      expect: '四张业务表行数与 P5 基线逐项相同',
      assertions: ['E7'],
    },
  ],
  assertions: [
    {
      id: 'E1',
      name: '残值形状与 R7 实测一致（本集群唯一一条）',
      expect: 'rows=1, admin=t, inherit=f, set=f, grantor=pg_get_userbyid(10)',
      evidence: 'pg_auth_members 直查（grantor 用 pg_get_userbyid 展开）',
      onFail: '停止：残值形状不符说明前置状态已变，S02 的任何后续结论都不成立',
    },
    {
      id: 'E2',
      name: '自授 SET 成功（提权通道存在）',
      expect: "grant 语句无错误；pg_has_role('prh_migrator','prh_resource_writer','set') = true",
      evidence: '语句返回值 + pg_has_role',
      onFail: '停止：若 42501，说明 ADMIN 已被清理或不存在 → 场景顺序错了，不得改跑别的分支',
    },
    {
      id: 'E3',
      name: '成员关系由 1 行变 2 行（新增行的 grantor = prh_migrator、set_option = true）',
      expect: 'rows=2；新增行形如 (grantor=prh_migrator, admin=f, inherit=f, set=t)',
      evidence: 'pg_auth_members 直查（按 grantor 排序展示全部行）',
      onFail: '停止并记录实际行形状：这是 S03 dependent privilege 的来源，形状不符则 S03 前置不成立',
    },
    {
      id: 'E4',
      name: 'SET ROLE 成功且会话身份分离正确',
      expect: 'current_user = prh_resource_writer；session_user = prh_migrator',
      evidence: 'select current_user, session_user',
      onFail: '停止：身份未切换说明只拿到 member 而不是 set，后续 E5 无意义',
    },
    {
      id: 'E5',
      name: 'writer 身份是真实的（能行使 writer 的权限，且仍被 writer 的边界限制）',
      expect: 'public.sha256_hex 调用成功；prh_internal.migration_state 读取 42501',
      evidence: '两条语句的实际返回 / 错误码',
      onFail: '停止：若第二条也成功，说明 writer 权限过宽（S9 应已拦住），必须先查清',
    },
    {
      id: 'E6',
      name: '复原干净：current_user 回到 prh_migrator，自授保留',
      expect: 'current_user = prh_migrator；成员关系仍 2 行；pg_has_role(...,\'set\') 仍为 true',
      evidence: 'select current_user, session_user + pg_auth_members + pg_has_role',
      onFail: '停止：留下半个会话身份会让后续场景的身份证据失真',
    },
    {
      id: 'E7',
      name: '没有业务数据被改动',
      expect: 'resources / tags / resource_tags / categories 行数与 P5 基线逐项相等',
      evidence: 'count(*) 前后对比',
      onFail: '停止并立即报告：本场景不允许写业务数据',
    },
  ],
  forbidden: [
    '不得用 superuser 执行本场景的任何一步（本场景的全部意义是非 superuser 自升）',
    '不得修改任何 Migration / rollback SQL',
    '不得在 A2 之后回收自授（回收是 S03 的动作；提前回收会让 S03 失去 dependent privilege）',
    '不得写业务数据（只允许目录查询、pg_has_role、count(*)）',
    '不得 SET ROLE 到 writer 之外的任何角色',
    '不得把口令写进脚本、日志或命令行',
  ],
  stopPolicy: [
    'A2 若返回 42501 → 立即停止，记录错误全文；不得改由 superuser 代跑，也不得手工 grant admin',
    'A4 若第二条（prh_internal 读取）没有报 42501 → 立即停止，视作权限过宽缺陷',
    '任何断言 FAIL → 停止并把日志原样留档，供审查',
  ],
}

runIfMain(SPEC, '02-escalation.mjs')