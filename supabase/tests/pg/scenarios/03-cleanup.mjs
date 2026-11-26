#!/usr/bin/env node
// PRH · 场景 S03 · 普通 REVOKE 失败 + CASCADE 清理与收敛（PLAN ONLY）
//
// 阶段：P3（CASCADE 清理与收敛）
// 覆盖历史：T4（普通 REVOKE 失败）/ T5（清理后 A1–A6 收敛）
//
// 身份与职责（2026-11-25 修订）：
//   B1  普通 REVOKE      → postgres（superuser）
//   B1b 状态不变核对      → postgres（只读）
//   B2  CASCADE 回收      → postgres（superuser）
//   B3  收敛取证          → postgres（只读）
//   B4  收敛后提权尝试     → prh_migrator（非 superuser）
//
// 为什么 B1 改用 superuser（关键，不得简化）：
//   B1 检验的是**原始 ADMIN 授权及其下游依赖**，不是"非 superuser 能不能撤销"。
//   换成 superuser 后，权限检查被完全绕开，剩下的唯一变量就是 pg_shdepend 里的依赖图：
//   只有"postgres 授出的那条 ADMIN"确实带着"由它派生出的自授记录"这个依赖时，
//   B1 才会以 2BP01 失败。这样 B1 才算在测依赖关系本身，而不是在测权限。
//
// 纪律：本文件不连接数据库、不读 env、不起子进程、不执行任何语句。
// 下面的 SQL 全部是文本，由未来阶段（另行授权）的执行器驱动。

import { runIfMain } from './_kit.mjs'

export const SPEC = {
  id: 'S03',
  title: '普通 REVOKE 必须失败（依赖图）→ CASCADE 回收 → 原始授权与依赖授权逐项消失',
  stage: 'P3',
  covers: 'T4 / T5',
  requiresApproval:
    '阶段 P3 执行授权（含"允许以 postgres 执行 revoke prh_resource_writer from prh_migrator [cascade]"）',
  identities: [
    {
      id: 'S',
      description:
        'postgres：bootstrap superuser · 本地 socket/peer。承担 B1（普通 REVOKE）、B1b（状态不变核对）、' +
        'B2（CASCADE）、B3（只读收敛取证）。B1 中使用 superuser 是刻意设计：绕开权限检查，只留依赖图这一个变量',
    },
    {
      id: 'M',
      description:
        'prh_migrator：LOGIN / CREATEROLE / NOSUPERUSER · 真实 TCP + SCRAM。只承担 B4（收敛后的提权尝试）',
    },
  ],
  preconditions: [
    {
      id: 'P0',
      name: 'S02 已完成，原始授权与依赖授权同时存在（恰 2 行）',
      expect:
        'pg_auth_members 中 writer ← migrator 恰为 2 行：' +
        '① 原始 ADMIN 行 (grantor = pg_get_userbyid(10), admin_option = true, inherit = false, set = false)；' +
        '② 依赖行 (grantor = prh_migrator, admin_option = false, inherit = false, set_option = true)',
      evidence:
        "select pg_get_userbyid(am.grantor) as grantor, am.admin_option, am.inherit_option, am.set_option " +
        "from pg_auth_members am where am.roleid = 'prh_resource_writer'::regrole and am.member = 'prh_migrator'::regrole " +
        'order by 1;',
    },
    {
      id: 'P1',
      name: '0005 处于应用态（供 A6 比对"对象没被误伤"）',
      expect: "函数属主 = prh_resource_writer、prosecdef = true、search_path = ''；7 条 RLS 策略仍引用 writer；6 张业务表存在",
      evidence:
        "select prosecdef, pg_get_userbyid(proowner), proconfig from pg_proc " +
        "where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;",
    },
    {
      id: 'P2',
      name: '清理前指纹已快照',
      expect:
        '记录：2 条成员关系全部字段、writer 的表级/列级权限、authenticator 的三条基线成员关系、' +
        'migrator 的库与 schema 能力（供 A8 逐项对比）',
      evidence: '见 A1–A8 的取证语句，清理前先跑一遍留底',
    },
  ],
  steps: [
    {
      id: 'B1',
      title: '普通 REVOKE（superuser，期望因依赖而失败）',
      identity: 'S',
      sql: 'revoke prh_resource_writer from prh_migrator;',
      expect:
        'ERROR 2BP01（dependent privileges exist），提示使用 CASCADE；' +
        '失败后成员关系仍为 2 行（本步不允许改变任何状态）',
      assertions: ['A0', 'A0b'],
    },
    {
      id: 'B1b',
      title: '状态不变核对（B1 之后、B2 之前，只读）',
      identity: 'S',
      sql: '见 P0 的取证语句（逐字段重查 2 行）',
      expect: '仍恰 2 行：原始 ADMIN 行与依赖行逐字段与 P0 快照相同；只有"原始授权 + 自授记录都在"才允许继续 B2',
      assertions: ['A0b'],
    },
    {
      id: 'B2',
      title: 'CASCADE 回收（唯一允许的清理动作）',
      identity: 'S',
      sql: 'revoke prh_resource_writer from prh_migrator cascade;',
      expect: '成功；两行同时在一次操作中消失（原始 ADMIN 行 + 依赖行）',
      assertions: ['A1', 'A2'],
    },
    {
      id: 'B3',
      title: '收敛取证（只读）',
      identity: 'S',
      sql: 'A3–A6、A8 的取证语句（全部 SELECT）',
      expect: '见断言清单',
      assertions: ['A3', 'A4', 'A5', 'A6', 'A8'],
    },
    {
      id: 'B4',
      title: '收敛后提权尝试（非 superuser，期望全部被拒）',
      identity: 'M',
      sql:
        'grant prh_resource_writer to prh_migrator with set true;  -- 期望 42501\n' +
        'set role prh_resource_writer;                             -- 期望 42501',
      expect: '两条都 42501：没有任何残留路径能把 migrator 重新变成 writer',
      assertions: ['A7'],
    },
  ],
  assertions: [
    {
      id: 'A0',
      name: '普通 REVOKE 必须失败于 dependent privileges exist（依赖图存在）',
      expect: 'errcode = 2BP01；消息含 dependent privileges exist；以 superuser 执行也不例外',
      evidence: 'psql 退出码 + \\errverbose（errcode/message/hint/detail）',
      onFail: '见"停止策略"：成功或其它错误码一律停止，不执行 B2',
    },
    {
      id: 'A0b',
      name: 'B1 失败后状态逐字段不变（原始授权 + 依赖授权都还在）',
      expect:
        '仍恰 2 行，且逐字段与 P0 快照相同：' +
        '① grantor = pg_get_userbyid(10), admin=t, inherit=f, set=f；' +
        '② grantor = prh_migrator, admin=f, inherit=f, set=t',
      evidence: 'pg_auth_members 逐字段重查 + 与 P0 快照逐项比对',
      onFail: '停止：行数或字段有任何变化即视为"普通 REVOKE 已经开始生效"，不允许继续 B2',
    },
    {
      id: 'A1',
      name: 'CASCADE 后 writer 的成员关系恰为 0 行',
      expect: "select count(*) from pg_auth_members where roleid = 'prh_resource_writer'::regrole → 0",
      evidence: 'pg_auth_members 直查（同时打印 member / grantor，证明没有别的行被误删或误留）',
      onFail: '停止：多于 0 说明还有别的持有者，需先解释清楚再继续',
    },
    {
      id: 'A2',
      name: '原始授权与依赖授权**逐项**消失（按来源分别核对）',
      expect:
        'grantor = pg_get_userbyid(10) 的行数 = 0（原始 ADMIN 授权已消失）；' +
        'grantor = prh_migrator 的行数 = 0（依赖授权已随 CASCADE 消失）；' +
        '两者之和为 0，且不存在任何其它 grantor 的行',
      evidence: '按 grantor 分组的 count(*) 查询，三种结果同屏打印',
      onFail: '停止：任一来源仍有行，说明 CASCADE 只删了一部分，必须做影响分析后才能继续',
    },
    {
      id: 'A3',
      name: 'migrator 对 writer 的三种能力全为假',
      expect: "pg_has_role('prh_migrator','prh_resource_writer', x) = false，x ∈ {member, usage, set}",
      evidence: '三条 pg_has_role 同屏打印',
      onFail: '停止：任一为真说明回收不完整',
    },
    {
      id: 'A4',
      name: '没有任何角色能 SET ROLE 到 writer',
      expect:
        "对 anon / authenticated / service_role / authenticator / prh_migrator 逐一：pg_has_role(role,'prh_resource_writer','set') = false",
      evidence: '一次查询批量输出 5 行结论',
      onFail: '停止：说明存在间接链（经其他角色传递），需沿链回收，不得只补一条 REVOKE',
    },
    {
      id: 'A5',
      name: 'writer 不再持有任何应用表权限（表级与列级都要看）',
      expect:
        'has_table_privilege(writer, {resources,tags,resource_tags,categories}, {SELECT,INSERT,UPDATE,DELETE}) 全 false；' +
        'has_column_privilege(writer, resources.request_id, INSERT) 为 false',
      evidence: '两项函数批量输出；列级必须单独查，REVOKE 表级不会连带撤销列级',
      onFail: '停止：任一残留即为权限收敛失败',
    },
    {
      id: 'A6',
      name: '迁移对象完好（清理只动成员关系）',
      expect:
        "函数属主仍 = prh_resource_writer、prosecdef = true、search_path = ''；" +
        '7 条 RLS 策略仍把 writer 列入 polroles；6 张业务表仍存在；prh_internal.migration_state 行仍在且 reverted_at 为 null',
      evidence: 'pg_proc / pg_policy / pg_class / migration_state 只读查询',
      onFail: '停止并报告：清理不该改动任何对象级设置',
    },
    {
      id: 'A7',
      name: '提权路径彻底关闭',
      expect: 'grant 语句 42501；set role 语句 42501（must be able to SET ROLE）',
      evidence: '两次调用的 \\errverbose（errcode 必须都是 42501）',
      onFail: '停止：任一成功即为严重缺陷，立即报告，不做任何补救',
    },
    {
      id: 'A8',
      name: '清理没有误伤平台基座',
      expect:
        'authenticator ← {anon, authenticated, service_role} 三条成员关系不变（admin=f, inherit=f, set=t）；' +
        'migrator 的 db.CREATE / public.USAGE / public.CREATE WITH GRANT OPTION / auth.USAGE WITH GRANT OPTION / ' +
        'auth.uid() EXECUTE WITH GRANT OPTION / auth.users TRIGGER+REFERENCES 全部仍为 true',
      evidence: 'pg_auth_members + has_*_privilege 批量查询，与 P2 快照逐项对比',
      onFail: '停止：说明 CASCADE 的影响面超出预期，必须做影响分析后才能继续',
    },
  ],
  forbidden: [
    '不得 DROP ROLE prh_resource_writer（需单独审批）',
    '不得 revoke 除 prh_migrator 之外任何角色对 writer 的成员关系（B2 只针对这一条）',
    '不得为了让普通 REVOKE 失败而手工制造依赖（例如先 grant 再 revoke）',
    '不得在 B1 之后、B1b 通过之前执行 B2',
    '不得重跑 0001–0005、不得执行 0005 回滚（回滚属于 S04）',
    '不得修改 Migration / rollback SQL',
  ],
  stopPolicy: [
    '第 1 条：B1 **成功**（未报 2BP01）→ 立即停止，不执行 B2。这说明依赖图不存在或已被提前回收，' +
      'S03 的证据链断裂；按 DEVIATION 记录并交审查，不得改写成"通过"，不得事先制造依赖来"修好"它。',
    '第 2 条：B1 报的不是 2BP01（例如 42501 或其它）→ 立即停止，记录 errcode/message/hint/detail 与身份，' +
      '不重试、不换身份重跑。',
    '第 3 条：B1 失败但 A0b 不成立（行数 ≠ 2，或任一行字段与 P0 快照不同）→ 立即停止，保留现场，交审查；' +
      '**只有 A0b 通过才允许进入 B2**。',
    '第 4 条：B2 失败 → 立即停止；不得换用其它回收方式（逐条 revoke、DROP ROLE、改 pg_auth_members）。',
    '第 5 条：A1–A8 任一 FAIL → 立即停止；不执行任何补救性 GRANT/REVOKE，不重跑场景。',
  ],
}

runIfMain(SPEC, '03-cleanup.mjs')