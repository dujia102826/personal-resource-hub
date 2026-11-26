-- 0005: 专用 writer 角色 + 基于身份的幂等字段写入闸门
--
-- 依据：prh-pg17-spike/sql/01_roles ~ 11_delete_retry 中验证过的设计，
-- 转写为正式迁移（去掉全部 spike 专用角色、spike schema 与测试断言）。
--
-- 依赖：0004（resources.request_id / request_fingerprint、create_resource_v2、
--              resources_user_request_unique、resources_request_insert_guard）
--
-- 目标：
--   1) 建立专用角色 prh_resource_writer：NOLOGIN / NOINHERIT / NOBYPASSRLS / NOSUPERUSER；
--   2) create_resource_v2 改为 SECURITY DEFINER，owner = prh_resource_writer；
--   3) request 字段的 insert 闸门由"调用者可自设的 GUC"改为 current_user 身份判断；
--   4) authenticated 与 service_role 对 resources 的写入收敛为列级白名单，
--      客户端在权限层面就无法写 request_id / request_fingerprint；
--   5) writer 只拿到执行 v2 所需的最小 schema/表/列/函数权限与 SELECT/INSERT RLS 策略。
--
-- 显式不做：
--   * 不 DROP 任何角色、不修改任何既有数据、不触碰其它表；
--   * 不给 writer 任何 UPDATE / DELETE 权限或策略；
--   * 不把 prh_resource_writer 授予 authenticated / anon / service_role / authenticator。
--
-- 回滚：supabase/rollback/20261123000100_resource_writer_security.rollback.sql
-- 事务：由 Supabase CLI 按文件包裹；如手工执行请自行包在单个事务内。
-- 版本要求：PostgreSQL 16+。
--   下限来源一：0001 的 ON DELETE SET NULL (column list) 需要 PG15；
--   下限来源二：本迁移 S5 依赖 PG16 起的角色成员关系 SET 选项
--              （pg_has_role(..., 'SET') / GRANT ... WITH SET TRUE），PG15 不兼容。
--
-- 部署：首次应用需要 CREATEROLE（非 superuser 可以完成）；收尾清理、回滚、回滚后
--       重放都必须由 superuser 执行。完整契约见 supabase/DEPLOYMENT_NOTES.md。

-- ---------------------------------------------------------------------------
-- S0 前置检查：0004 的对象必须在位，且不假设迁移执行者具备 CREATE ROLE
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)') is null then
    raise exception '0005 requires 0004: public.create_resource_v2(...) not found'
      using errcode = '42P01';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'resources'
      and column_name in ('request_id', 'request_fingerprint')
    group by table_schema, table_name
    having count(*) = 2
  ) then
    raise exception '0005 requires 0004: resources.request_id / request_fingerprint not found'
      using errcode = '42703';
  end if;

  -- 迁移执行者必须能创建角色；否则给出可执行的处置建议，而不是静默降级。
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'prh_resource_writer') then
    if not (select rolcreaterole or rolsuper from pg_catalog.pg_roles where rolname = current_user) then
      raise exception
        'role % cannot CREATE ROLE; run 0005 as a role with CREATEROLE (Supabase: postgres / supabase_admin)',
        current_user
        using errcode = '42501';
    end if;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- S1 角色：幂等创建；如已存在则拒绝复用属性不安全的同名角色
-- ---------------------------------------------------------------------------
do $$
declare
  v_role pg_catalog.pg_roles;
begin
  select * into v_role from pg_catalog.pg_roles where rolname = 'prh_resource_writer';

  if not found then
    create role prh_resource_writer
      nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
    return;
  end if;

  if v_role.rolsuper
     or v_role.rolcanlogin
     or v_role.rolinherit
     or v_role.rolbypassrls
     or v_role.rolcreatedb
     or v_role.rolcreaterole
     or v_role.rolreplication then
    raise exception 'refusing to reuse pre-existing role prh_resource_writer with unsafe attributes'
      using errcode = '42501';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- S2 成员关系闸门：writer 不能被任何应用角色继承，也不能被 authenticator SET ROLE
-- ---------------------------------------------------------------------------
do $$
declare
  v_role text;
begin
  foreach v_role in array array['authenticated', 'anon', 'service_role', 'authenticator'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = v_role) then
      -- 需要 writer 的 admin option（由本迁移创建，必然具备）。
      execute format('revoke prh_resource_writer from %I', v_role);
    end if;
  end loop;

  if pg_catalog.pg_has_role('prh_resource_writer', 'authenticated', 'member') then
    raise exception 'prh_resource_writer must not be a member of authenticated'
      using errcode = '42501';
  end if;

  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticator')
     and pg_catalog.pg_has_role('authenticator', 'prh_resource_writer', 'member') then
    raise exception 'authenticator must not be able to SET ROLE prh_resource_writer'
      using errcode = '42501';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- S3 writer 的最小权限（列级，与 spike 02 / 05 一致）
-- ---------------------------------------------------------------------------
grant usage on schema public to prh_resource_writer;

do $$
begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'auth') then
    execute 'grant usage on schema auth to prh_resource_writer';
  end if;
  if to_regprocedure('auth.uid()') is not null then
    execute 'grant execute on function auth.uid() to prh_resource_writer';
  end if;
end
$$;

grant select on public.resources to prh_resource_writer;
grant insert (user_id, category_id, title, url, type, description, note, request_id, request_fingerprint)
  on public.resources to prh_resource_writer;

grant select on public.tags to prh_resource_writer;
grant insert (user_id, name) on public.tags to prh_resource_writer;

grant select on public.resource_tags to prh_resource_writer;
grant insert (resource_id, tag_id) on public.resource_tags to prh_resource_writer;

grant select on public.categories to prh_resource_writer;

grant execute on function public.sha256_hex(text) to prh_resource_writer;

-- ---------------------------------------------------------------------------
-- S4 记账表：记录 0005 之前的函数 owner，供回滚精确还原
--     放在私有 schema，且不向任何应用角色开放
-- ---------------------------------------------------------------------------
do $$
declare
  v_role text;
begin
  if not exists (select 1 from pg_catalog.pg_namespace where nspname = 'prh_internal') then
    create schema prh_internal;
  end if;

  execute 'revoke all on schema prh_internal from public';
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = v_role) then
      execute format('revoke all on schema prh_internal from %I', v_role);
    end if;
  end loop;

  execute $ddl$
    create table if not exists prh_internal.migration_state (
      migration text primary key,
      prior_function_owner text not null,
      applied_at timestamptz not null default now(),
      reverted_at timestamptz
    )
  $ddl$;
  execute 'revoke all on prh_internal.migration_state from public';
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = v_role) then
      execute format('revoke all on prh_internal.migration_state from %I', v_role);
    end if;
  end loop;
  execute 'alter table prh_internal.migration_state enable row level security';

  insert into prh_internal.migration_state (migration, prior_function_owner)
  select '20261123000100', pg_catalog.pg_get_userbyid(p.proowner)
  from pg_catalog.pg_proc p
  where p.oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure
  -- 回滚后重新应用：清掉旧的回滚时间并刷新应用时间。
  -- prior_function_owner 刻意不放进更新列表：它记录的是"首次应用之前"的真实 owner，
  -- 而重放时当前 owner 已经是 prh_resource_writer，一旦写回就毁掉了回滚的恢复依据。
  on conflict (migration) do update
    set reverted_at = null,
        applied_at  = now();
end
$$;

-- S4b 记账内容校验：只接受"真实存在、非应用角色、非 writer 自身"的 owner
do $$
declare
  v_prior text;
begin
  select prior_function_owner into v_prior
  from prh_internal.migration_state
  where migration = '20261123000100';

  if v_prior is null then
    raise exception 'migration_state row for 0005 is missing' using errcode = 'P0001';
  end if;

  if not exists (select 1 from pg_catalog.pg_roles where rolname = v_prior) then
    raise exception 'recorded prior owner % does not exist', v_prior using errcode = '42704';
  end if;

  if v_prior in ('prh_resource_writer', 'anon', 'authenticated', 'service_role', 'authenticator') then
    raise exception 'recorded prior owner % is not an accepted function owner', v_prior
      using errcode = '42501';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- S5 切换到 SECURITY DEFINER（owner = writer）
--     顺序很重要：ACL 与安全属性必须在"当前仍是 owner"时改完，再转移 owner。
--     ALTER ... OWNER TO 要求：当前角色是目标角色成员 + 目标角色在 schema 上有 CREATE。
-- ---------------------------------------------------------------------------
do $$
declare
  v_current_owner text;
  v_granted_membership boolean := false;
begin
  select pg_catalog.pg_get_userbyid(proowner)
    into v_current_owner
  from pg_catalog.pg_proc
  where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;

  -- 安全属性与 ACL：此时 owner 仍是原 owner，可直接修改。
  execute $ddl$alter function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
    security definer$ddl$;
  execute $ddl$alter function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
    set search_path = ''$ddl$;
  execute $ddl$revoke all on function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
    from public, anon$ddl$;
  execute $ddl$grant execute on function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
    to authenticated$ddl$;

  if v_current_owner = 'prh_resource_writer' then
    return;
  end if;

  execute 'grant create on schema public to prh_resource_writer';

  -- PG 16+ 实测行为（真实 PG 17.12 非 superuser 环境验证）：
  -- 非 superuser 的 CREATEROLE 角色执行 CREATE ROLE 时，PostgreSQL 会给创建者
  -- 一条隐式成员关系：grantor = bootstrap superuser，admin_option=true,
  -- inherit_option=false, set_option=false。
  -- 因此不能用 'member' 作为判定——它会被这条隐式关系满足，从而跳过下面的显式
  -- GRANT；而 ALTER ... OWNER TO 需要的是"能 SET ROLE"，于是在真实非 superuser
  -- 环境下报错：must be able to SET ROLE "prh_resource_writer"。
  -- 判定与授予都必须以 SET 能力为准（superuser 对 'SET' 恒定返回 true，行为不变）。
  if not pg_catalog.pg_has_role(current_user, 'prh_resource_writer', 'SET') then
    execute format('grant prh_resource_writer to %I with set true', current_user);
    v_granted_membership := true;
  end if;

  execute $ddl$alter function public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)
    owner to prh_resource_writer$ddl$;

  -- 立即收回临时授权，不留下任何常驻成员关系。
  if v_granted_membership then
    execute format('revoke prh_resource_writer from %I', current_user);
  end if;
  -- 已知残留（非 superuser 执行者）：CREATE ROLE 产生的那条隐式成员关系不会被上面的
  -- REVOKE 清除，也无法由执行者彻底删除。残留关系 set_option=false 且
  -- inherit_option=false —— 不能 SET ROLE、不能继承 writer 权限，但保留 ADMIN 选项，
  -- 足以让执行者用 grant ... with set true 自升为 writer（真实 PostgreSQL 17.12
  -- T3 已复现）。
  -- 所以 0005 不是"应用完即结束"的迁移，收尾必须由 superuser 执行：
  --     revoke prh_resource_writer from prh_migrator cascade;
  --     生产环境必须替换为实际执行 0005 的角色
  -- 普通 revoke 会因 dependent privileges exist 失败（T4）；清理后执行者对 writer
  -- 的 member/set/usage 全为 false，A1–A6 收敛检查通过（T5）。
  -- 清理后该角色不能再重放本迁移（会在 S2 被拒，T7），重放必须由 superuser 执行。
  -- 完整契约见 supabase/DEPLOYMENT_NOTES.md。
  execute 'revoke create on schema public from prh_resource_writer';
end
$$;

-- ---------------------------------------------------------------------------
-- S6 闸门：GUC -> current_user 身份（复用 0004 的 trigger 名，不新建第二个）
-- ---------------------------------------------------------------------------
create or replace function public.enforce_resource_request_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.request_id is not null or new.request_fingerprint is not null then
    if current_user <> 'prh_resource_writer' then
      raise exception 'request fields are managed by create_resource_v2'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_resource_request_insert() from public, anon;

-- 字段不可变闸门保持不变（只做不可变校验，与身份无关）。

-- ---------------------------------------------------------------------------
-- S7 RLS：只追加 writer 需要的 SELECT / INSERT，绝不添加 UPDATE / DELETE
-- ---------------------------------------------------------------------------
alter policy "resources_select_own" on public.resources
  to authenticated, prh_resource_writer;
alter policy "resources_insert_own" on public.resources
  to authenticated, prh_resource_writer;

alter policy "tags_select_own" on public.tags
  to authenticated, prh_resource_writer;
alter policy "tags_insert_own" on public.tags
  to authenticated, prh_resource_writer;

alter policy "resource_tags_select_own" on public.resource_tags
  to authenticated, prh_resource_writer;
alter policy "resource_tags_insert_own" on public.resource_tags
  to authenticated, prh_resource_writer;

-- v2 的 ensure_resource_category_owner 触发器以 writer 身份读 categories。
alter policy "categories_select_own" on public.categories
  to authenticated, prh_resource_writer;

-- ---------------------------------------------------------------------------
-- S8 列级 ACL：客户端在权限层就没有 request 两列
-- ---------------------------------------------------------------------------
revoke insert, update on public.resources from authenticated;
grant insert (user_id, category_id, title, url, type, description, note)
  on public.resources to authenticated;
grant update (title, url, type, description, note, category_id, is_favorite)
  on public.resources to authenticated;

do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    -- BYPASSRLS 不绕过列权限：service_role 同样收敛到同一白名单。
    execute 'revoke insert, update on public.resources from service_role';
    execute 'grant insert (user_id, category_id, title, url, type, description, note)
             on public.resources to service_role';
    execute 'grant update (title, url, type, description, note, category_id, is_favorite)
             on public.resources to service_role';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- S9 自检：任何一条不成立即回滚整个迁移
-- ---------------------------------------------------------------------------
do $$
declare
  v_role pg_catalog.pg_roles;
  v_proc record;
begin
  select * into v_role from pg_catalog.pg_roles where rolname = 'prh_resource_writer';
  if not found then
    raise exception 'self-check: prh_resource_writer missing' using errcode = 'P0001';
  end if;
  if v_role.rolsuper or v_role.rolcanlogin or v_role.rolinherit or v_role.rolbypassrls then
    raise exception 'self-check: prh_resource_writer has unsafe attributes' using errcode = '42501';
  end if;

  select p.prosecdef, pg_catalog.pg_get_userbyid(p.proowner) as owner_name,
         p.proconfig
    into v_proc
  from pg_catalog.pg_proc p
  where p.oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;

  if not v_proc.prosecdef then
    raise exception 'self-check: create_resource_v2 must be SECURITY DEFINER' using errcode = 'P0001';
  end if;
  if v_proc.owner_name <> 'prh_resource_writer' then
    raise exception 'self-check: create_resource_v2 owner is %, expected prh_resource_writer',
      v_proc.owner_name using errcode = 'P0001';
  end if;
  if not coalesce(v_proc.proconfig, array[]::text[]) @> array['search_path=""'] then
    raise exception 'self-check: create_resource_v2 search_path must be empty, got %',
      coalesce(v_proc.proconfig::text, '<null>') using errcode = 'P0001';
  end if;

  if not has_column_privilege('prh_resource_writer', 'public.resources', 'request_id', 'INSERT') then
    raise exception 'self-check: writer must be able to insert request_id' using errcode = 'P0001';
  end if;
  if has_column_privilege('prh_resource_writer', 'public.resources', 'title', 'UPDATE') then
    raise exception 'self-check: writer must not be able to update resources' using errcode = '42501';
  end if;
  if has_table_privilege('prh_resource_writer', 'public.resources', 'DELETE') then
    raise exception 'self-check: writer must not be able to delete resources' using errcode = '42501';
  end if;
  if has_schema_privilege('prh_resource_writer', 'public', 'CREATE') then
    raise exception 'self-check: writer must not have CREATE on schema public' using errcode = '42501';
  end if;

  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    if has_column_privilege('authenticated', 'public.resources', 'request_id', 'INSERT') then
      raise exception 'self-check: authenticated must not insert request_id' using errcode = '42501';
    end if;
    if has_column_privilege('authenticated', 'public.resources', 'request_fingerprint', 'UPDATE') then
      raise exception 'self-check: authenticated must not update request_fingerprint' using errcode = '42501';
    end if;
  end if;

  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    if has_column_privilege('service_role', 'public.resources', 'request_id', 'INSERT') then
      raise exception 'self-check: service_role must not insert request_id' using errcode = '42501';
    end if;
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_policy pol
    where pol.polname = 'resources_insert_own'
      and pol.polroles @> array[(select oid from pg_catalog.pg_roles where rolname = 'prh_resource_writer')]
  ) then
    raise exception 'self-check: resources_insert_own must include prh_resource_writer' using errcode = 'P0001';
  end if;

  -- 记账一致性：应用成功后不得残留"已回滚"标记。
  -- 这条同时是"回滚 → 重放"路径的闸门：若 S4 冲突处理回退成 do nothing，
  -- 这里会让迁移当场失败，而不是留下一张谎报状态的表。
  if exists (
    select 1
    from prh_internal.migration_state
    where migration = '20261123000100'
      and reverted_at is not null
  ) then
    raise exception 'self-check: migration_state still marked as reverted after apply'
      using errcode = 'P0001';
  end if;
end
$$;

-- 注：不对 role 写 COMMENT —— COMMENT ON ROLE 的权限要求在不同托管环境下不一致，
-- 而本迁移不依赖它提供任何安全语义。
