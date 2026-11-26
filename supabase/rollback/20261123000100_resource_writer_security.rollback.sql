-- ROLLBACK DRAFT ONLY — 不自动执行。
-- Migration: 20261123000100_resource_writer_security.sql
-- 版本要求：PostgreSQL 16+（R4 借用身份依赖 pg_has_role(..., 'SET') 与 GRANT ... WITH SET TRUE）。
--
-- 前置条件：
--   1. 确认 0005 的记账行存在（prh_internal.migration_state，migration='20261123000100'）；
--   2. 执行者必须是 superuser。非 superuser（即使具备 CREATEROLE）无法完成回滚：
--      借用身份之后还要 grant 原 owner 给 writer，而执行者对原 owner 没有 ADMIN
--      option，于是在 R4(b) 报 permission denied to grant role "<原 owner>"
--      （真实 PostgreSQL 17.12 T6 已复现，事务完整回滚、无残留）。
--      非 superuser 分支仅为设计保留，未通过实测。
--   3. 已确认前端不依赖"客户端无权写 request 字段"这一强约束（回滚会退回 0004 的 GUC 闸门）；
--   4. 不删除 prh_resource_writer 角色：本脚本只回收权限与成员关系，DROP ROLE 需单独审批。
--   5. R5a 的 auth 回收必须以**原始 grantor** 身份执行，理由（PG 17 官方 REVOKE 文档 Notes）：
--      "A user can only revoke privileges that were granted directly by that user."
--      "If a superuser chooses to issue a GRANT or REVOKE command, the command is performed
--       as though it were issued by the owner of the affected object."
--      auth / auth.uid() 属主是 bootstrap superuser，而 0005 的这两条授权由 prh_migrator
--      （在 auth 上持 grant option）发出，ACL 中 grantor=prh_migrator；超级用户直接 REVOKE
--      会按"属主"身份执行、命中不到该条目，静默 no-op（无 ERROR、无 WARNING）。
--      真实 PostgreSQL 17.12 已复现：S04 C3 后 auth USAGE / auth.uid() EXECUTE 残留。
--
-- 影响对象：
--   - public.enforce_resource_request_insert()（回到 GUC 版）
--   - 7 条 RLS 策略（去掉 prh_resource_writer）
--   - authenticated / service_role 对 public.resources 的列级 ACL（恢复为表级 0002 模型）
--   - public.create_resource_v2 的 SECURITY DEFINER / owner / search_path
--   - prh_resource_writer 的全部对象权限与常驻成员关系
--
-- 数据风险：无。回滚不改写任何业务行，只改权限与函数属性。

begin;

-- ---------------------------------------------------------------------------
-- R0 前置校验
-- ---------------------------------------------------------------------------
do $$
declare
  v_prior text;
begin
  if to_regclass('prh_internal.migration_state') is null then
    raise exception 'rollback 0005: prh_internal.migration_state is missing; was 0005 applied?'
      using errcode = '42P01';
  end if;

  select prior_function_owner into v_prior
  from prh_internal.migration_state
  where migration = '20261123000100';

  if v_prior is null then
    raise exception 'rollback 0005: no bookkeeping row for 20261123000100' using errcode = 'P0001';
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = v_prior) then
    raise exception 'rollback 0005: recorded prior owner % no longer exists', v_prior
      using errcode = '42704';
  end if;
  if v_prior in ('prh_resource_writer', 'anon', 'authenticated', 'service_role', 'authenticator') then
    raise exception 'rollback 0005: recorded prior owner % is not an accepted function owner', v_prior
      using errcode = '42501';
  end if;

  if to_regprocedure('public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)') is null then
    raise exception 'rollback 0005: create_resource_v2 is missing' using errcode = '42P01';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- R1 闸门回到 0004 的 GUC 版本（trigger 名不变，只替换函数体）
-- ---------------------------------------------------------------------------
create or replace function public.enforce_resource_request_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.request_id is not null or new.request_fingerprint is not null then
    if current_setting('app.resource_create_v2', true) is distinct from 'on' then
      raise exception 'request fields are managed by create_resource_v2'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_resource_request_insert() from public, anon;

-- ---------------------------------------------------------------------------
-- R2 RLS 策略回到 0002/0004 的 authenticated-only 形态
-- ---------------------------------------------------------------------------
alter policy "resources_select_own" on public.resources to authenticated;
alter policy "resources_insert_own" on public.resources to authenticated;

alter policy "tags_select_own" on public.tags to authenticated;
alter policy "tags_insert_own" on public.tags to authenticated;

alter policy "resource_tags_select_own" on public.resource_tags to authenticated;
alter policy "resource_tags_insert_own" on public.resource_tags to authenticated;

alter policy "categories_select_own" on public.categories to authenticated;

-- ---------------------------------------------------------------------------
-- R3 列级 ACL 收回，恢复 0002 的表级授权模型
-- ---------------------------------------------------------------------------
revoke insert (user_id, category_id, title, url, type, description, note)
  on public.resources from authenticated;
revoke update (title, url, type, description, note, category_id, is_favorite)
  on public.resources from authenticated;
grant select, insert, update, delete on public.resources to authenticated;

do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke insert (user_id, category_id, title, url, type, description, note)
             on public.resources from service_role';
    execute 'revoke update (title, url, type, description, note, category_id, is_favorite)
             on public.resources from service_role';
    execute 'grant select, insert, update, delete on public.resources to service_role';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- R4 还原函数安全属性与 owner
--     ALTER FUNCTION 需要"当前是 owner"；owner 可能是 superuser / 普通角色，
--     因此分两条路径：superuser 直改；否则临时借用 writer 身份并把 prior owner
--     临时授予 writer（仅在本事务内有效，结束即回收）。
--     ⚠ 非 superuser 分支在真实 PostgreSQL 17.12 上不可用：(b) 步
--       grant <prior owner> to prh_resource_writer 要求执行者对 prior owner 具备
--       ADMIN option，而执行者没有，报 permission denied to grant role（T6）。
--       正式契约：0005 回滚只能由 superuser 执行。
-- ---------------------------------------------------------------------------
do $$
declare
  v_prior text;
  v_current_owner text;
  v_is_super boolean;
  v_borrowed_role boolean := false;
  v_granted_prior boolean := false;
begin
  select prior_function_owner into v_prior
  from prh_internal.migration_state
  where migration = '20261123000100';

  select pg_catalog.pg_get_userbyid(proowner) into v_current_owner
  from pg_catalog.pg_proc
  where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;

  select rolsuper into v_is_super from pg_catalog.pg_roles where rolname = current_user;

  if v_is_super then
    execute $ddl$alter function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
      security invoker$ddl$;
    execute $ddl$alter function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
      set search_path = ''$ddl$;
    if v_current_owner <> v_prior then
      execute format($ddl$alter function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
        owner to %I$ddl$, v_prior);
    end if;
  else
    -- 非 superuser 路径：两件事必须以管理员身份先做完，再切换到 writer 身份执行 DDL
    --   (a) 让自己临时成为 writer 成员 -> 才能 SET ROLE 到 owner；
    --   (b) 让 writer 临时成为 prior owner 成员 -> ALTER ... OWNER TO prior 的前置条件。
    -- 判定统一用 'SET'（PG16+ 的隐式成员关系是 member=true / set=false，
    -- 用它做 'member' 判定会误跳过授予；显式授予一律带 with set true）。
    if not pg_catalog.pg_has_role(current_user, 'prh_resource_writer', 'SET') then
      execute format('grant prh_resource_writer to %I with set true', current_user);
      v_borrowed_role := true;
    end if;

    if not pg_catalog.pg_has_role('prh_resource_writer', v_prior, 'SET') then
      execute format('grant %I to prh_resource_writer with set true', v_prior);
      v_granted_prior := true;
    end if;

    execute 'set local role prh_resource_writer';

    execute $ddl$alter function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
      security invoker$ddl$;
    execute $ddl$alter function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
      set search_path = ''$ddl$;
    execute format($ddl$alter function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
      owner to %I$ddl$, v_prior);

    execute 'reset role';

    if v_granted_prior then
      execute format('revoke %I from prh_resource_writer', v_prior);
    end if;
    if v_borrowed_role then
      execute format('revoke prh_resource_writer from %I', current_user);
    end if;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- R5 回收 writer 的全部对象权限（不 DROP ROLE）
-- ---------------------------------------------------------------------------
revoke execute on function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
  from prh_resource_writer;
revoke execute on function public.sha256_hex(text) from prh_resource_writer;

-- 表级与列级授权必须分别回收：REVOKE 表级 INSERT 不会连带撤销列级 INSERT。
revoke insert (user_id, category_id, title, url, type, description, note, request_id, request_fingerprint)
  on public.resources from prh_resource_writer;
revoke select on public.resources from prh_resource_writer;

revoke insert (user_id, name) on public.tags from prh_resource_writer;
revoke select on public.tags from prh_resource_writer;

revoke insert (resource_id, tag_id) on public.resource_tags from prh_resource_writer;
revoke select on public.resource_tags from prh_resource_writer;

revoke select on public.categories from prh_resource_writer;

revoke usage on schema public from prh_resource_writer;

-- R5a writer 在 auth 对象上的直授：撤销必须由**原始 grantor** 发起。
--     PG 17 REVOKE 语义（doc: sql-revoke.html "Notes"）：
--       * "A user can only revoke privileges that were granted directly by that user."
--       * "If a superuser chooses to issue a GRANT or REVOKE command, the command is
--          performed as though it were issued by the owner of the affected object."
--     auth / auth.uid() 属主是 bootstrap superuser(postgres)，而 0005 的这两条授权由
--     prh_migrator（在 auth 上持 USAGE/EXECUTE WITH GRANT OPTION）发出 ⇒ ACL 里
--     grantor=prh_migrator。超级用户的普通 REVOKE 会以"属主 postgres"身份执行，
--     命中不到这些条目 → 静默 no-op（既无 ERROR 也无 WARNING；真实 PG 17.12 已复现）。
--     修复：先从目录查出实际 grantor，再 SET LOCAL ROLE 到该角色执行 REVOKE，
--     结束后立即 RESET ROLE 复位执行身份（R5b/R6/R7 必须仍以原始执行者身份运行）。
--     若原始 grantor 已不再持有 grant option，撤销会以 42501 明确失败并整事务回滚——
--     宁可显式失败，也不静默留下残留。
-- >>> PRH-R5A-AUTH-REVOKE-BEGIN（rollback_grantor_semantics.test.mjs 复用此区块，勿改标记）
do $$
declare
  v_writer    pg_catalog.regrole := pg_catalog.to_regrole('prh_resource_writer');
  v_kind      text;
  v_object    text;
  v_privilege text;
  v_grantor   text;
  v_remaining int;
begin
  if v_writer is null then
    return;  -- writer 角色不存在：0005 从未应用，无需回收
  end if;

  foreach v_kind in array array['schema', 'function'] loop
    if v_kind = 'schema' then
      v_object := 'auth';
      v_privilege := 'USAGE';
    else
      v_object := 'auth.uid()';
      v_privilege := 'EXECUTE';
    end if;

    -- 目标不存在则跳过（与 0005 的守卫条件对称）
    if (v_kind = 'schema'
          and not exists (select 1 from pg_catalog.pg_namespace where nspname = v_object))
       or (v_kind = 'function'
          and pg_catalog.to_regprocedure(v_object) is null) then
      continue;
    end if;

    -- 一个对象上可能存在多个 grantor：逐个以各自身份撤销
    for v_grantor in
      select distinct pg_catalog.pg_get_userbyid(x.grantor)
      from (
        select n.nspacl as acl
        from pg_catalog.pg_namespace n
        where v_kind = 'schema' and n.nspname = v_object
        union all
        select p.proacl
        from pg_catalog.pg_proc p
        where v_kind = 'function' and p.oid = pg_catalog.to_regprocedure(v_object)
      ) t
      cross join lateral pg_catalog.aclexplode(t.acl) x
      where x.grantee = v_writer::oid
    loop
      if v_grantor <> session_user then
        execute pg_catalog.format('set local role %I', v_grantor);
      end if;

      if v_kind = 'schema' then
        execute pg_catalog.format('revoke %s on schema %I from %I',
                                  v_privilege, v_object, v_writer::text);
      else
        execute pg_catalog.format('revoke %s on function %s from %I',
                                  v_privilege, v_object, v_writer::text);
      end if;

      execute 'reset role';
    end loop;

    -- 立即验证：该对象上不得再有任何 writer 直授条目
    select count(*)::int into v_remaining
    from (
      select n.nspacl as acl
      from pg_catalog.pg_namespace n
      where v_kind = 'schema' and n.nspname = v_object
      union all
      select p.proacl
      from pg_catalog.pg_proc p
      where v_kind = 'function' and p.oid = pg_catalog.to_regprocedure(v_object)
    ) t
    cross join lateral pg_catalog.aclexplode(t.acl) x
    where x.grantee = v_writer::oid;

    if v_remaining > 0 then
      raise exception 'rollback 0005: % % 仍有 % 条 writer 直授 ACL（grantor 身份撤销未生效）',
        v_kind, v_object, v_remaining using errcode = 'P0001';
    end if;
  end loop;
end
$$;
reset role;  -- 防御性复位：确保 R5b/R6/R7 以原始执行者身份运行
-- <<< PRH-R5A-AUTH-REVOKE-END

-- R5b 成员关系兜底：任何应用角色都不得持有 writer
--     若某角色本就不持有 writer，PostgreSQL 会输出
--     WARNING: role "X" has not been granted membership in role "prh_resource_writer"
--     by role "Y"，属预期噪音而不是失败（真实 PostgreSQL 17.12 的 T6/T7 均出现）。
do $$
declare
  v_role text;
begin
  foreach v_role in array array['authenticated', 'anon', 'service_role', 'authenticator'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = v_role) then
      execute format('revoke prh_resource_writer from %I', v_role);
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- R6 记账：标记已回滚（保留审计痕迹，不删行）
-- ---------------------------------------------------------------------------
update prh_internal.migration_state
   set reverted_at = now()
 where migration = '20261123000100';

-- ---------------------------------------------------------------------------
-- R7 回滚后自检
-- ---------------------------------------------------------------------------
do $$
declare
  v_proc record;
  v_prior text;
  v_residual_count int;
  v_residual text;
begin
  select prior_function_owner into v_prior
  from prh_internal.migration_state
  where migration = '20261123000100';

  select p.prosecdef, pg_catalog.pg_get_userbyid(p.proowner) as owner_name
    into v_proc
  from pg_catalog.pg_proc p
  where p.oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;

  if v_proc.prosecdef then
    raise exception 'rollback 0005: create_resource_v2 is still SECURITY DEFINER' using errcode = 'P0001';
  end if;
  if v_proc.owner_name <> v_prior then
    raise exception 'rollback 0005: create_resource_v2 owner is %, expected %', v_proc.owner_name, v_prior
      using errcode = 'P0001';
  end if;

  if has_table_privilege('authenticated', 'public.resources', 'INSERT') is not true then
    raise exception 'rollback 0005: authenticated lost table-level INSERT on resources' using errcode = 'P0001';
  end if;
  if has_column_privilege('authenticated', 'public.resources', 'request_id', 'INSERT') is not true then
    raise exception 'rollback 0005: authenticated should again hold request_id INSERT (0004 model)'
      using errcode = 'P0001';
  end if;
  if has_table_privilege('prh_resource_writer', 'public.resources', 'SELECT') then
    raise exception 'rollback 0005: writer still holds table privileges' using errcode = 'P0001';
  end if;
  if has_column_privilege('prh_resource_writer', 'public.resources', 'request_id', 'INSERT') then
    raise exception 'rollback 0005: writer still holds column-level request_id INSERT' using errcode = 'P0001';
  end if;
  if pg_catalog.pg_has_role('prh_resource_writer', 'authenticated', 'member') then
    raise exception 'rollback 0005: writer is still a member of authenticated' using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_policy pol
    where pol.polname = 'resources_insert_own'
      and not pol.polroles @> array[(select oid from pg_catalog.pg_roles where rolname = 'prh_resource_writer')]
  ) then
    raise exception 'rollback 0005: resources_insert_own still includes prh_resource_writer'
      using errcode = 'P0001';
  end if;

  -- R7-new 执行身份必须已复位（R5a 的 SET LOCAL ROLE 不得泄漏到后续语句）
  if current_user <> session_user then
    raise exception 'rollback 0005: 执行身份泄漏 current_user=% session_user=%',
      current_user, session_user using errcode = 'P0001';
  end if;
  if pg_catalog.to_regrole('prh_resource_writer') is null then
    raise exception 'rollback 0005: prh_resource_writer 角色在回滚过程中消失'
      using errcode = '42704';
  end if;

  -- R7-new writer 直授 ACL 全库扫描。
  --   口径说明（避免与 has_* 混淆）：
  --     * 只统计 aclexplode 中 grantee = prh_resource_writer 的**直接**条目；
  --     * PUBLIC 隐式授权（grantee = 0）不计入；
  --     * 角色成员继承来的权限在别的角色的 ACL 上，同样不计入；
  --     * 同时报告 privilege、grantor 以及是否 WITH GRANT OPTION，便于定位：
  --       这正是 S04 D6 中 auth USAGE / auth.uid() EXECUTE 残留（grantor=prh_migrator
  --       而属主是 superuser）应当被捕获、而 has_* 无法区分来源的场景。
  select count(*)::int, pg_catalog.string_agg(d.description, '; ' order by d.description)
    into v_residual_count, v_residual
  from (
    -- >>> PRH-R7-WRITER-ACL-SCAN-BEGIN（rollback_grantor_semantics.test.mjs 复用此区块，勿改标记）
    select pg_catalog.format('schema %s %s%s [grantor=%s]',
             n.nspname, x.privilege_type,
             case when x.is_grantable then ' WITH GRANT OPTION' else '' end,
             pg_catalog.pg_get_userbyid(x.grantor)) as description
      from pg_catalog.pg_namespace n
      cross join lateral pg_catalog.aclexplode(n.nspacl) x
     where x.grantee = pg_catalog.to_regrole('prh_resource_writer')::oid
    union all
    select pg_catalog.format('table %s %s%s [grantor=%s]',
             c.oid::pg_catalog.regclass::text, x.privilege_type,
             case when x.is_grantable then ' WITH GRANT OPTION' else '' end,
             pg_catalog.pg_get_userbyid(x.grantor))
      from pg_catalog.pg_class c
      cross join lateral pg_catalog.aclexplode(c.relacl) x
     where x.grantee = pg_catalog.to_regrole('prh_resource_writer')::oid
    union all
    select pg_catalog.format('column %s.%s %s%s [grantor=%s]',
             c.oid::pg_catalog.regclass::text, a.attname, x.privilege_type,
             case when x.is_grantable then ' WITH GRANT OPTION' else '' end,
             pg_catalog.pg_get_userbyid(x.grantor))
      from pg_catalog.pg_attribute a
      join pg_catalog.pg_class c on c.oid = a.attrelid
      cross join lateral pg_catalog.aclexplode(a.attacl) x
     where x.grantee = pg_catalog.to_regrole('prh_resource_writer')::oid
       and a.attnum > 0 and not a.attisdropped
    union all
    select pg_catalog.format('function %s %s%s [grantor=%s]',
             p.oid::pg_catalog.regprocedure::text, x.privilege_type,
             case when x.is_grantable then ' WITH GRANT OPTION' else '' end,
             pg_catalog.pg_get_userbyid(x.grantor))
      from pg_catalog.pg_proc p
      cross join lateral pg_catalog.aclexplode(p.proacl) x
     where x.grantee = pg_catalog.to_regrole('prh_resource_writer')::oid
    union all
    select pg_catalog.format('database %s %s%s [grantor=%s]',
             d.datname, x.privilege_type,
             case when x.is_grantable then ' WITH GRANT OPTION' else '' end,
             pg_catalog.pg_get_userbyid(x.grantor))
      from pg_catalog.pg_database d
      cross join lateral pg_catalog.aclexplode(d.datacl) x
     where x.grantee = pg_catalog.to_regrole('prh_resource_writer')::oid
    union all
    select pg_catalog.format('tablespace %s %s%s [grantor=%s]',
             t.spcname, x.privilege_type,
             case when x.is_grantable then ' WITH GRANT OPTION' else '' end,
             pg_catalog.pg_get_userbyid(x.grantor))
      from pg_catalog.pg_tablespace t
      cross join lateral pg_catalog.aclexplode(t.spcacl) x
     where x.grantee = pg_catalog.to_regrole('prh_resource_writer')::oid
    -- <<< PRH-R7-WRITER-ACL-SCAN-END
  ) d;

  if v_residual_count > 0 then
    raise exception 'rollback 0005: writer 仍有 % 条直授 ACL：%', v_residual_count, v_residual
      using errcode = 'P0001';
  end if;
end
$$;

commit;

-- 回滚后手工核对（只读）：
--   select migration, prior_function_owner, reverted_at from prh_internal.migration_state;
--   select prosecdef, pg_get_userbyid(proowner), proconfig
--     from pg_proc where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;
--   select polname, polroles from pg_policy where polname = 'resources_insert_own';
