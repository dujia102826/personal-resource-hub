-- =============================================================================
-- PRH · verify_security.sql —— 只读安全边界断言脚本（P8）
--
-- 作用
--   对已应用 0001–0005 的真实 PostgreSQL（16 或 17）做一次"零写入"的安全边界核对：
--   任一断言不成立即以 EXCEPTION 中止（psql 退出码非 0），不产生假 PASS。
--
-- 安全性质（脚本自身受约束）
--   * 只包含 SELECT / PERFORM / RAISE；不含任何 DDL、DML、GRANT/REVOKE、COPY、
--     VACUUM、LOCK、SET 等语句；不建对象、不改权限、不写数据、不加锁。
--   * 不含任何口令、连接串、JWT 或 API key 字面量。
--   * 唯一的客户端设置是 ON_ERROR_STOP（保证失败可见）与 pager/footer off（输出完整）。
--   * 期望值不是"文献值"，而是 2026-11-26 在 PG 16.16 上实测、并与 PG 17.12 逐项对齐的值。
--
-- 运行方式
--   psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 55416 -U postgres \
--        -d prh_pgtest_s01 -f supabase/verify_security.sql
--   退出码 0 = 全部断言通过；3 = 至少一条断言失败（异常文本列出全部失败项与实测值）。
--
-- 证据等级
--   L3（真实 PostgreSQL）：只证明"目录 / ACL / 策略 / 函数属性"这一层。
--   行级隔离的**行为**证明、JWT/PostgREST/service_role 信任链、并发 request_id 竞争
--   均不在本脚本能力内，禁止据此判 PASS（见文件末尾"未验证"段）。
--
-- 断言编号规则
--   VS-00…VS-45 连续递增；每条断言带「目的 / 预期 / 失败含义」三行注释。
--   失败信息格式：VS-nn 期望 <预期>，实测 <实测>。
-- =============================================================================

\set ON_ERROR_STOP on
\pset pager off
\pset footer off

do $vs$
declare
  v_checks  int    := 0;
  v_fail    text[] := '{}';
  v_obs     text;
  v_obs_arr text[];
  v_cnt     int;
  v_bool    boolean;

  -- 期望值常量（0001–0005 实测：PG 16.16 / PG 17.12 一致）
  c_tables               text[] := array['attachments','categories','profiles','resource_tags','resources','tags'];
  c_resources_auth_ins   text[] := array['category_id','description','note','title','type','url','user_id'];
  c_resources_auth_upd   text[] := array['category_id','description','is_favorite','note','title','type','url'];
  c_resources_writer_ins text[] := array['category_id','description','note','request_fingerprint','request_id','title','type','url','user_id'];
  c_tags_writer_ins      text[] := array['name','user_id'];
  c_rt_writer_ins        text[] := array['resource_id','tag_id'];
  c_writer_policies      text[] := array['categories_select_own','resource_tags_insert_own',
                                        'resource_tags_select_own','resources_insert_own',
                                        'resources_select_own','tags_insert_own','tags_select_own'];
  c_policy_spread        text   := 'attachments=4,categories=4,profiles=2,resource_tags=3,resources=4,tags=4';
  c_v2_acl               text   := '{prh_resource_writer=X/prh_resource_writer,authenticated=X/prh_resource_writer}';
  c_search_path          text   := 'search_path=""';
begin
  -- ===========================================================================
  -- VS-00 前置门：对象必须存在，否则后续断言会产生 42P01 之类的伪失败
  -- 目的   确认脚本运行在"已 bootstrap + 已应用 0001–0005"的库上
  -- 预期   六张业务表、两个 RPC、prh_internal.migration_state、角色 writer 齐备
  -- 失败含义 跑错库或迁移未应用 → 后续断言无意义，必须立刻停下核对部署状态
  -- ===========================================================================
  select count(*) into v_cnt from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relname = any (c_tables);
  if v_cnt <> 6 then
    raise exception 'VS-00 前置门失败：public 业务表应 6 张，实测 %', v_cnt;
  end if;
  if to_regprocedure('public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)') is null then
    raise exception 'VS-00 前置门失败：public.create_resource_v2(...) 不存在（0004/0005 未应用？）';
  end if;
  if to_regprocedure('public.create_resource(text,text,text,text,text,uuid,text[])') is null then
    raise exception 'VS-00 前置门失败：遗留 RPC public.create_resource(...) 不存在（0003 未应用？）';
  end if;
  if to_regclass('prh_internal.migration_state') is null then
    raise exception 'VS-00 前置门失败：prh_internal.migration_state 不存在（0005 未应用？）';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'prh_resource_writer') then
    raise exception 'VS-00 前置门失败：角色 prh_resource_writer 不存在（0005 未应用？）';
  end if;
  v_checks := v_checks + 1;
  raise notice 'VS-00 PASS 前置门：六表 / 两个 RPC / migration_state / writer 角色齐备';

  -- ===========================================================================
  -- VS-01 六张业务表全部启用 RLS
  -- 目的   逐表确认行级安全不是"部分开启"
  -- 预期   relrowsecurity = true（6/6）
  -- 失败含义 任一张表未开 RLS = 该表对 authenticated 无行级约束，越权读写直接成立
  -- ===========================================================================
  select count(*) into v_cnt from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relname = any (c_tables)
     and c.relrowsecurity;
  v_checks := v_checks + 1;
  if v_cnt <> 6 then
    v_fail := v_fail || format('VS-01 期望 6 张表 relrowsecurity=true，实测 %s 张', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-02 FORCE ROW LEVEL SECURITY 的实际状态（设计值：全部关闭）
  -- 目的   把"FORCE RLS 未开启"从口头说明变成可回归断言，避免被误当成已加固
  -- 预期   6/6 relforcerowsecurity = false
  -- 失败含义 变为 true = 安全姿态被改动却未同步文档与策略 review；
  --         保持 false 的含义是：表 owner（prh_migrator）连接会绕过 RLS，
  --         因此"只有 authenticated 会话可写"依赖连接角色纪律，属登记在案的残留风险。
  -- ===========================================================================
  select count(*) into v_cnt from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relname = any (c_tables)
     and c.relforcerowsecurity;
  v_checks := v_checks + 1;
  if v_cnt <> 0 then
    v_fail := v_fail || format('VS-02 期望 relforcerowsecurity 全为 false（设计值），实测 %s 张为 true', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-03 策略总数 21
  -- 目的   防止策略被静默删除（删策略 = 静默放开或静默锁死）
  -- 预期   public 下 21 条策略
  -- 失败含义 数量变化说明 0002+0005 的策略集合被改动，必须人工判定是放宽还是收紧
  -- ===========================================================================
  select count(*) into v_cnt from pg_policies where schemaname = 'public';
  v_checks := v_checks + 1;
  if v_cnt <> 21 then
    v_fail := v_fail || format('VS-03 期望 public 策略 21 条，实测 %s 条', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-04 每表策略分布
  -- 目的   确认覆盖面与设计一致（不是把 21 条挤在少数表上）
  -- 预期   attachments=4,categories=4,profiles=2,resource_tags=3,resources=4,tags=4
  -- 失败含义 某表变 0 = 该表对所有非 owner 全拒或全通，属功能性安全事故
  -- ===========================================================================
  select string_agg(tablename || '=' || cnt, ',' order by tablename) into v_obs
    from (select tablename, count(*)::text as cnt from pg_policies
           where schemaname = 'public' group by tablename) s;
  v_checks := v_checks + 1;
  if v_obs is distinct from c_policy_spread then
    v_fail := v_fail || format('VS-04 期望 %s，实测 %s', c_policy_spread, v_obs);
  end if;

  -- ===========================================================================
  -- VS-05 含 prh_resource_writer 的策略恰为 7 条
  -- 目的   0005 的核心：让 SECURITY DEFINER RPC 以 writer 身份穿行 RLS，只放行必要动作
  -- 预期   7 条策略的 roles 含 prh_resource_writer
  -- 失败含义 少于 7 = RPC 写入被 RLS 挡住（功能故障）；多于 7 = 攻击面扩大（越权风险）
  -- ===========================================================================
  select count(*) into v_cnt from pg_policies
   where schemaname = 'public' and 'prh_resource_writer'::name = any (roles);
  v_checks := v_checks + 1;
  if v_cnt <> 7 then
    v_fail := v_fail || format('VS-05 期望含 writer 的策略 7 条，实测 %s 条', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-06 writer 涉及的策略名集合精确匹配
  -- 目的   锁死"哪 7 条"，避免用其它策略凑数（例如误放 *_update_own / *_delete_own）
  -- 预期   categories_select_own, resource_tags_insert_own, resource_tags_select_own,
  --        resources_insert_own, resources_select_own, tags_insert_own, tags_select_own
  -- 失败含义 出现 update/delete 策略含 writer = RPC 获得不该有的改删能力
  -- ===========================================================================
  select array_agg(policyname::text order by policyname) into v_obs_arr from pg_policies
   where schemaname = 'public' and 'prh_resource_writer'::name = any (roles);
  v_checks := v_checks + 1;
  if v_obs_arr is distinct from c_writer_policies then
    v_fail := v_fail || format('VS-06 期望 writer 策略集=%s，实测 %s', c_writer_policies, v_obs_arr);
  end if;

  -- ===========================================================================
  -- VS-07 其余 14 条策略仅授 authenticated
  -- 目的   确认 writer 之外没有第二条旁路（策略含 anon/public 即等于匿名可读）
  -- 预期   14 条策略的 roles 恰为 {authenticated}
  -- 失败含义 出现 anon/public 角色 = 匿名主体可直接读写业务表
  -- ===========================================================================
  select count(*) into v_cnt from pg_policies
   where schemaname = 'public' and roles = array['authenticated']::name[];
  v_checks := v_checks + 1;
  if v_cnt <> 14 then
    v_fail := v_fail || format('VS-07 期望 authenticated-only 策略 14 条，实测 %s 条', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-08 任何策略都不得授予 anon / PUBLIC
  -- 目的   与 VS-07 互补，覆盖 roles 含多个角色的情况（如 {authenticated,anon}）
  -- 预期   含 anon 或 public 的策略数 = 0
  -- 失败含义 匿名可命中策略；RLS 不再是可信边界
  -- ===========================================================================
  select count(*) into v_cnt from pg_policies
   where schemaname = 'public'
     and ('anon'::name = any (roles) or 'public'::name = any (roles));
  v_checks := v_checks + 1;
  if v_cnt <> 0 then
    v_fail := v_fail || format('VS-08 期望 0 条策略授权 anon/public，实测 %s 条', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-09 resource_tags 无 UPDATE 策略
  -- 目的   关联表的更新语义被设计为"删后重建"，UPDATE 策略缺失是刻意的
  -- 预期   resource_tags 的 UPDATE 策略数 = 0
  -- 失败含义 多出 UPDATE 策略 = 允许改 resource_id/tag_id，可绕过所有者校验触发器
  -- ===========================================================================
  select count(*) into v_cnt from pg_policies
   where schemaname = 'public' and tablename = 'resource_tags' and cmd = 'UPDATE';
  v_checks := v_checks + 1;
  if v_cnt <> 0 then
    v_fail := v_fail || format('VS-09 期望 resource_tags 无 UPDATE 策略，实测 %s 条', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-10 anon 对六张业务表零权限
  -- 目的   匿名主体在 RLS 之前就应被 ACL 拦住（双保险的第一道）
  -- 预期   6 表 × 4 权限全部为 false
  -- 失败含义 anon 有表权限 = 只剩 RLS 一道防线，策略写错即数据泄露
  -- ===========================================================================
  select count(*) into v_cnt
    from unnest(c_tables) as t(tbl)
   where has_table_privilege('anon', format('public.%I', t.tbl), 'SELECT')
      or has_table_privilege('anon', format('public.%I', t.tbl), 'INSERT')
      or has_table_privilege('anon', format('public.%I', t.tbl), 'UPDATE')
      or has_table_privilege('anon', format('public.%I', t.tbl), 'DELETE');
  v_checks := v_checks + 1;
  if v_cnt <> 0 then
    v_fail := v_fail || format('VS-10 期望 anon 对六表零权限，实测 %s 张表具备权限', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-11 anon / authenticated 不得在 public schema 建对象
  -- 目的   阻断"自建表绕过 RLS"与"自建同名对象劫持解析"两类攻击
  -- 预期   两者 CREATE 均为 false
  -- 失败含义 任一为 true = 可在 public 下埋伏影子表/影子函数
  -- ===========================================================================
  v_checks := v_checks + 1;
  if has_schema_privilege('anon', 'public', 'CREATE')
     or has_schema_privilege('authenticated', 'public', 'CREATE') then
    v_fail := array_append(v_fail, 'VS-11 期望 anon/authenticated 对 public 无 CREATE 权限，实测存在');
  end if;

  -- ===========================================================================
  -- VS-12 anon 不能执行任何对外函数
  -- 目的   执行权是 RPC 与触发器函数的入口，必须在 ACL 层先关掉
  -- 预期   create_resource / create_resource_v2 / handle_new_user / sha256_hex 均为 false
  -- 失败含义 anon 可调 create_resource_v2 = 以 writer 身份写库（配合伪造 GUC 即越权）
  -- ===========================================================================
  select count(*) into v_cnt from (values
      ('public.create_resource(text,text,text,text,text,uuid,text[])'),
      ('public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'),
      ('public.handle_new_user()'),
      ('public.sha256_hex(text)')
    ) as f(sig)
   where has_function_privilege('anon', f.sig::regprocedure, 'EXECUTE');
  v_checks := v_checks + 1;
  if v_cnt <> 0 then
    v_fail := v_fail || format('VS-12 期望 anon 无任何函数执行权，实测 %s 个函数可执行', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-13 遗留 RPC create_resource 仍为 SECURITY INVOKER
  -- 目的   0003 的旧入口必须保持 invoker（否则它会以 owner 身份绕过 RLS）
  -- 预期   prosecdef = false
  -- 失败含义 变 definer 后旧入口成为第二条提权路径，且不受 writer 边界约束
  -- ===========================================================================
  select prosecdef into v_bool from pg_proc
   where oid = 'public.create_resource(text,text,text,text,text,uuid,text[])'::regprocedure;
  v_checks := v_checks + 1;
  if v_bool then
    v_fail := array_append(v_fail, 'VS-13 期望 create_resource 为 SECURITY INVOKER，实测 prosecdef=true');
  end if;

  -- ===========================================================================
  -- VS-14 create_resource_v2 为 SECURITY DEFINER
  -- 目的   RPC 需以 prh_resource_writer 身份穿行 RLS 才能原子写四张表
  -- 预期   prosecdef = true
  -- 失败含义 invoker 化后写入会被 RLS/ACL 拒绝（功能故障），或被迫放宽 ACL（安全退化）
  -- ===========================================================================
  select prosecdef into v_bool from pg_proc
   where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;
  v_checks := v_checks + 1;
  if not v_bool then
    v_fail := array_append(v_fail, 'VS-14 期望 create_resource_v2 为 SECURITY DEFINER，实测 prosecdef=false');
  end if;

  -- ===========================================================================
  -- VS-15 create_resource_v2 的 owner = prh_resource_writer
  -- 目的   definer 的实际身份就是 owner，必须锁死在这个专用角色上
  -- 预期   pg_get_userbyid(proowner) = prh_resource_writer
  -- 失败含义 owner 若是 postgres/migrator，RPC 将具备超集权限（绕过 RLS 与列级 ACL）
  -- ===========================================================================
  select pg_get_userbyid(proowner) into v_obs from pg_proc
   where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;
  v_checks := v_checks + 1;
  if v_obs is distinct from 'prh_resource_writer' then
    v_fail := v_fail || format('VS-15 期望 create_resource_v2 owner=prh_resource_writer，实测 %s', v_obs);
  end if;

  -- ===========================================================================
  -- VS-16 create_resource_v2 的 proconfig 恰为 search_path=""
  -- 目的   definer 函数必须锁定空 search_path，防止调用方用 search_path 劫持解析目标
  -- 预期   proconfig 只有 1 项且其文本为 search_path=""
  -- 失败含义 search_path 非空 = 可在 public 下放同名对象劫持 RPC 内部解析（提权经典手法）
  -- ===========================================================================
  select array_to_string(proconfig, '~') into v_obs from pg_proc
   where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;
  select array_length(proconfig, 1) into v_cnt from pg_proc
   where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;
  v_checks := v_checks + 1;
  if v_obs is distinct from c_search_path or v_cnt is distinct from 1 then
    v_fail := v_fail || format('VS-16 期望 proconfig=[%s]（1 项），实测 [%s]（%s 项）', c_search_path, v_obs, v_cnt);
  end if;

  -- ===========================================================================
  -- VS-17 create_resource_v2 的 ACL 精确形态
  -- 目的   EXECUTE 只给 authenticated 与 owner(writer)，不留 PUBLIC 隐式授权
  -- 预期   {prh_resource_writer=X/prh_resource_writer,authenticated=X/prh_resource_writer}
  -- 失败含义 出现 =/postgres（PUBLIC）或 service_role 执行权 = 开了第二条调用路径
  -- ===========================================================================
  select proacl::text into v_obs from pg_proc
   where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;
  v_checks := v_checks + 1;
  if v_obs is distinct from c_v2_acl then
    v_fail := v_fail || format('VS-17 期望 ACL 仅 writer/authenticated 可执行，实测 %s', v_obs);
  end if;

  -- ===========================================================================
  -- VS-18 handle_new_user 为 SECURITY DEFINER 且 search_path 锁定
  -- 目的   注册触发器函数需跨表写 profiles，同时不得受调用方 search_path 影响
  -- 预期   prosecdef = true 且 proconfig 文本为 search_path=""
  -- 失败含义 definer + 非空 search_path 组合 = 注册路径上的提权面
  -- ===========================================================================
  select prosecdef, array_to_string(proconfig, '~') into v_bool, v_obs from pg_proc
   where oid = 'public.handle_new_user()'::regprocedure;
  v_checks := v_checks + 1;
  if not v_bool or v_obs is distinct from c_search_path then
    v_fail := v_fail || format('VS-18 期望 handle_new_user definer=true 且 %s，实测 definer=%s proconfig=[%s]', c_search_path, v_bool, v_obs);
  end if;

  -- ===========================================================================
  -- VS-19 请求身份触发器函数已撤销 anon 执行权
  -- 目的   这两个函数参与"request_id/fingerprint 不可篡改"的实现，不能由外部直接调用
  -- 预期   anon 执行权均为 false
  -- 失败含义 anon 可执行 = 可绕过触发器直接触碰函数内部状态
  -- ===========================================================================
  select count(*) into v_cnt from (values
      ('public.protect_resource_request_identity()'),
      ('public.enforce_resource_request_insert()')
    ) as f(sig)
   where has_function_privilege('anon', f.sig::regprocedure, 'EXECUTE');
  v_checks := v_checks + 1;
  if v_cnt <> 0 then
    v_fail := v_fail || format('VS-19 期望 anon 无触发器函数执行权，实测 %s 个可执行', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-20 authenticated 的表级 INSERT/UPDATE 已被收回（改为列级授权）
  -- 目的   0005 把 resources 写权限从表级降为列级，这是"受保护列不可直写"的前提
  -- 预期   表级 INSERT=false 且 UPDATE=false
  -- 失败含义 表级 INSERT 恢复 = 可直接写 request_id/fingerprint/user_id
  -- ===========================================================================
  v_checks := v_checks + 1;
  if has_table_privilege('authenticated', 'public.resources', 'INSERT')
     or has_table_privilege('authenticated', 'public.resources', 'UPDATE') then
    v_fail := array_append(v_fail, 'VS-20 期望 authenticated 对 resources 无表级 INSERT/UPDATE，实测存在');
  end if;

  -- ===========================================================================
  -- VS-21 authenticated 可 INSERT 的 resources 列集合精确
  -- 目的   锁死"能写哪 7 列"，其中不得出现 request_id / request_fingerprint
  -- 预期   {category_id,description,note,title,type,url,user_id}
  -- 失败含义 集合扩大（尤其含 request_*）= 幂等键可被客户端直接指定/覆盖
  -- ===========================================================================
  select array_agg(column_name::text order by column_name) into v_obs_arr
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'resources'
     and grantee = 'authenticated' and privilege_type = 'INSERT';
  v_checks := v_checks + 1;
  if v_obs_arr is distinct from c_resources_auth_ins then
    v_fail := v_fail || format('VS-21 期望 authenticated INSERT 列=%s，实测 %s', c_resources_auth_ins, v_obs_arr);
  end if;

  -- ===========================================================================
  -- VS-22 authenticated 可 UPDATE 的 resources 列集合精确
  -- 目的   同上，且必须不含 request_id / request_fingerprint / user_id / id
  -- 预期   {category_id,description,is_favorite,note,title,type,url}
  -- 失败含义 出现 user_id/request_* = 可通过 UPDATE 改归属或改幂等键（越权/重放面）
  -- ===========================================================================
  select array_agg(column_name::text order by column_name) into v_obs_arr
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'resources'
     and grantee = 'authenticated' and privilege_type = 'UPDATE';
  v_checks := v_checks + 1;
  if v_obs_arr is distinct from c_resources_auth_upd then
    v_fail := v_fail || format('VS-22 期望 authenticated UPDATE 列=%s，实测 %s', c_resources_auth_upd, v_obs_arr);
  end if;

  -- ===========================================================================
  -- VS-23 authenticated 对幂等键/归属列的直写权形态（逐列点名）
  -- 目的   即使 VS-21/22 集合断言通过，也对关键列点名，便于快速定位回归
  -- 预期   request_id / request_fingerprint 的 INSERT=false；
  --        user_id / request_id / request_fingerprint 的 UPDATE=false；
  --        user_id 的 INSERT=true 是**刻意保留**的：列级 ACL 允许写，但取值由
  --        RLS WITH CHECK 强制等于 auth.uid()（S06/R5a 已实测伪造即 42501）。
  -- 失败含义 request_* 可直写 = 客户端可自定/覆盖幂等键（重放与冲突语义失效）；
  --         user_id 可 UPDATE = 可把行改归属到他人（越权写入）
  -- ===========================================================================
  v_checks := v_checks + 1;
  if has_column_privilege('authenticated', 'public.resources', 'request_id', 'INSERT')
     or has_column_privilege('authenticated', 'public.resources', 'request_fingerprint', 'INSERT')
     or has_column_privilege('authenticated', 'public.resources', 'user_id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.resources', 'request_id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.resources', 'request_fingerprint', 'UPDATE') then
    v_fail := array_append(v_fail, 'VS-23 期望 request_* 不可 INSERT、user_id/request_* 不可 UPDATE，实测存在');
  end if;
  if not has_column_privilege('authenticated', 'public.resources', 'user_id', 'INSERT') then
    v_fail := array_append(v_fail, 'VS-23b 期望 user_id 可 INSERT（由 RLS WITH CHECK 约束取值），实测不可');
  end if;

  -- ===========================================================================
  -- VS-24 profiles 的列级 UPDATE 只允许 display_name
  -- 目的   邮箱与主键不可被本人改写（身份字段）
  -- 预期   display_name UPDATE=true；email UPDATE=false；id UPDATE=false
  -- 失败含义 可改 email = 账号标识可被替换（接管面）
  -- ===========================================================================
  v_checks := v_checks + 1;
  if not has_column_privilege('authenticated', 'public.profiles', 'display_name', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'email', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'id', 'UPDATE') then
    v_fail := array_append(v_fail, 'VS-24 期望 profiles 仅 display_name 可 UPDATE（email/id 不可），实测不符');
  end if;

  -- ===========================================================================
  -- VS-25 authenticated 对 resource_tags 无 UPDATE 权
  -- 目的   与 VS-09 呼应：即使策略缺失，ACL 层也要确认关闭
  -- 预期   UPDATE=false，而 SELECT/INSERT/DELETE 为 true
  -- 失败含义 具备 UPDATE 权 = 策略被误加时可立即被利用
  -- ===========================================================================
  v_checks := v_checks + 1;
  if has_table_privilege('authenticated', 'public.resource_tags', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.resource_tags', 'SELECT')
     or not has_table_privilege('authenticated', 'public.resource_tags', 'INSERT')
     or not has_table_privilege('authenticated', 'public.resource_tags', 'DELETE') then
    v_fail := array_append(v_fail, 'VS-25 期望 resource_tags = SELECT/INSERT/DELETE 有、UPDATE 无，实测不符');
  end if;

  -- ===========================================================================
  -- VS-26 writer 角色属性
  -- 目的   writer 是 definer 身份，必须最小权限且不可登录
  -- 预期   NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT / NOCREATEROLE / NOCREATEDB
  -- 失败含义 可登录或可继承 = 该角色成为可直接使用的凭据；superuser/bypassrls = 绕过全部 RLS
  -- ===========================================================================
  select count(*) into v_cnt from pg_roles
   where rolname = 'prh_resource_writer'
     and not rolcanlogin and not rolsuper and not rolbypassrls
     and not rolinherit and not rolcreaterole and not rolcreatedb;
  v_checks := v_checks + 1;
  if v_cnt <> 1 then
    v_fail := array_append(v_fail, 'VS-26 期望 writer 属性 NOLOGIN/NOSUPERUSER/NOBYPASSRLS/NOINHERIT/NOCREATEROLE/NOCREATEDB，实测不符');
  end if;

  -- ===========================================================================
  -- VS-27 writer 对 public schema 只有 USAGE，没有 CREATE
  -- 目的   0005 在转属主时临时授予 CREATE，末尾必须收回（否则可自建对象）
  -- 预期   USAGE=true、CREATE=false
  -- 失败含义 保留 CREATE = writer 上下文可建影子表，放大 definer 函数影响面
  -- ===========================================================================
  v_checks := v_checks + 1;
  if not has_schema_privilege('prh_resource_writer', 'public', 'USAGE')
     or has_schema_privilege('prh_resource_writer', 'public', 'CREATE') then
    v_fail := array_append(v_fail, 'VS-27 期望 writer 对 public USAGE=true / CREATE=false，实测不符');
  end if;

  -- ===========================================================================
  -- VS-28 writer 对 resources 无表级写权、无 UPDATE/DELETE
  -- 目的   writer 只能用列级 INSERT 造行，不能改行、删行
  -- 预期   SELECT=true；表级 INSERT=false；UPDATE=false；DELETE=false
  -- 失败含义 UPDATE/DELETE 存在 = RPC 上下文可改删任意用户的行（跨用户破坏）
  -- ===========================================================================
  v_checks := v_checks + 1;
  if not has_table_privilege('prh_resource_writer', 'public.resources', 'SELECT')
     or has_table_privilege('prh_resource_writer', 'public.resources', 'INSERT')
     or has_table_privilege('prh_resource_writer', 'public.resources', 'UPDATE')
     or has_table_privilege('prh_resource_writer', 'public.resources', 'DELETE') then
    v_fail := array_append(v_fail, 'VS-28 期望 writer resources: SELECT 有 / 表级 INSERT 无 / UPDATE 无 / DELETE 无，实测不符');
  end if;

  -- ===========================================================================
  -- VS-29 writer 可 INSERT 的 resources 列精确（9 列，含 request_*）
  -- 目的   writer 必须能写 request_id/fingerprint（幂等键由服务端生成），且只多这两列
  -- 预期   {category_id,description,note,request_fingerprint,request_id,title,type,url,user_id}
  -- 失败含义 少列 = RPC 功能故障；多列（如 created_at/updated_at）= 客户端可影响审计字段
  -- ===========================================================================
  select array_agg(column_name::text order by column_name) into v_obs_arr
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'resources'
     and grantee = 'prh_resource_writer' and privilege_type = 'INSERT';
  v_checks := v_checks + 1;
  if v_obs_arr is distinct from c_resources_writer_ins then
    v_fail := v_fail || format('VS-29 期望 writer INSERT 列=%s，实测 %s', c_resources_writer_ins, v_obs_arr);
  end if;

  -- ===========================================================================
  -- VS-30a writer 对 tags 的列级 INSERT 集合
  -- 目的   标签也必须按列授权，避免 writer 写入非业务字段
  -- 预期   {name,user_id}
  -- 失败含义 多列 = 可写 created_at 等非业务字段；少列 = RPC 标签功能故障
  -- ===========================================================================
  select array_agg(column_name::text order by column_name) into v_obs_arr
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'tags'
     and grantee = 'prh_resource_writer' and privilege_type = 'INSERT';
  v_checks := v_checks + 1;
  if v_obs_arr is distinct from c_tags_writer_ins then
    v_fail := v_fail || format('VS-30a 期望 writer tags INSERT 列=%s，实测 %s', c_tags_writer_ins, v_obs_arr);
  end if;

  -- ===========================================================================
  -- VS-30b writer 对 resource_tags 的列级 INSERT 集合
  -- 目的   关联行只允许写两端 id
  -- 预期   {resource_id,tag_id}
  -- 失败含义 多列 = 可伪造 created_at；少列 = 关联写入失败
  -- ===========================================================================
  select array_agg(column_name::text order by column_name) into v_obs_arr
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'resource_tags'
     and grantee = 'prh_resource_writer' and privilege_type = 'INSERT';
  v_checks := v_checks + 1;
  if v_obs_arr is distinct from c_rt_writer_ins then
    v_fail := v_fail || format('VS-30b 期望 writer resource_tags INSERT 列=%s，实测 %s', c_rt_writer_ins, v_obs_arr);
  end if;

  -- ===========================================================================
  -- VS-31 writer 对 categories 只有 SELECT，且可执行 sha256_hex 与 auth.uid()
  -- 目的   RPC 需要读分类、算指纹、取身份；这三项之外的权限都不应存在
  -- 预期   categories: SELECT=true / INSERT/UPDATE=false；两函数 EXECUTE=true
  -- 失败含义 缺权限 = RPC 运行期报错；多权限 = definer 上下文可做更多事
  -- ===========================================================================
  v_checks := v_checks + 1;
  if not has_table_privilege('prh_resource_writer', 'public.categories', 'SELECT')
     or has_table_privilege('prh_resource_writer', 'public.categories', 'INSERT')
     or has_table_privilege('prh_resource_writer', 'public.categories', 'UPDATE')
     or not has_function_privilege('prh_resource_writer', 'public.sha256_hex(text)', 'EXECUTE')
     or not has_function_privilege('prh_resource_writer', 'auth.uid()', 'EXECUTE') then
    v_fail := array_append(v_fail, 'VS-31 期望 writer categories 仅 SELECT、sha256_hex 与 auth.uid() 可执行，实测不符');
  end if;

  -- ===========================================================================
  -- VS-32 writer 不被 authenticated/anon 取得，authenticator 不能 SET ROLE 到 writer
  -- 目的   阻断"普通用户借成员关系取得 definer 身份"这条最易忽略的提权路
  -- 预期   pg_has_role('authenticated', writer, 'USAGE')=false
  --        pg_has_role('anon', writer, 'USAGE')=false
  --        pg_has_role('authenticator', writer, 'SET')=false
  -- 失败含义 任一为 true = 已登录主体可主动切换成 writer（RLS 与 writer 边界同时失效）
  -- ===========================================================================
  v_checks := v_checks + 1;
  if pg_has_role('authenticated', 'prh_resource_writer', 'USAGE')
     or pg_has_role('anon', 'prh_resource_writer', 'USAGE')
     or pg_has_role('authenticator', 'prh_resource_writer', 'SET') then
    v_fail := array_append(v_fail, 'VS-32 期望 authenticated/anon 不能取得 writer、authenticator 不能 SET writer，实测存在');
  end if;

  -- ===========================================================================
  -- VS-33 prh_migrator 的不可变属性 + 不能 SET/USAGE writer
  -- 目的   迁移者不是 superuser，也不应保留"自升为 writer"的能力
  -- 预期   LOGIN + CREATEROLE + NOSUPERUSER + NOBYPASSRLS；SET/USAGE writer 均为 false
  -- 失败含义 SET 为 true = 迁移者凭据可产出 definer 身份（0005 要求收尾清除）
  -- 注：admin 残留（admin_option=true / set=false）是 0005 记录在案的设计内残留，
  --     由 superuser 的 post-cleanup 步骤处理；本断言只锁 SET/USAGE 能力。
  -- ===========================================================================
  v_checks := v_checks + 1;
  if not exists (select 1 from pg_roles
                  where rolname = 'prh_migrator' and rolcanlogin and rolcreaterole
                    and not rolsuper and not rolbypassrls)
     or pg_has_role('prh_migrator', 'prh_resource_writer', 'SET')
     or pg_has_role('prh_migrator', 'prh_resource_writer', 'USAGE') then
    v_fail := array_append(v_fail, 'VS-33 期望 migrator 非 superuser/非 bypassrls 且无法 SET/USAGE writer，实测不符');
  end if;

  -- ===========================================================================
  -- VS-34 migration_state 表启用 RLS
  -- 目的   重放记账表本身是攻击目标（改写它 = 允许重放 0005）
  -- 预期   relrowsecurity = true
  -- 失败含义 未开 RLS = 具备表权限者可直接改记账，破坏幂等/重放防线
  -- ===========================================================================
  select relrowsecurity into v_bool from pg_class where oid = 'prh_internal.migration_state'::regclass;
  v_checks := v_checks + 1;
  if not v_bool then
    v_fail := array_append(v_fail, 'VS-34 期望 prh_internal.migration_state 启用 RLS，实测未启用');
  end if;

  -- ===========================================================================
  -- VS-35a migration_state 无 PUBLIC 授权
  -- 目的   记账表只应为 superuser 可见，不得经 PUBLIC 泄漏
  -- 预期   relacl 中 grantee=0(PUBLIC) 的条目数 = 0
  -- 失败含义 PUBLIC 有读 = 暴露迁移历史；有写 = 可伪造"已应用/已回滚"
  -- ===========================================================================
  select count(*) into v_cnt from aclexplode(coalesce(
           (select relacl from pg_class where oid = 'prh_internal.migration_state'::regclass),
           acldefault('r', (select relowner from pg_class where oid = 'prh_internal.migration_state'::regclass))
         )) a where a.grantee = 0;
  v_checks := v_checks + 1;
  if v_cnt <> 0 then
    v_fail := v_fail || format('VS-35a 期望 migration_state 无 PUBLIC 授权，实测 %s 条', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-35b 应用角色对 migration_state / prh_internal schema 零权限
  -- 目的   即使绕过 RLS 也不应能访问记账
  -- 预期   anon / authenticated / service_role 对表四权与 schema USAGE 全为 false
  -- 失败含义 authenticated 可读 = 暴露迁移历史；可写 = 直接改写记账
  -- ===========================================================================
  select count(*) into v_cnt from unnest(array['anon','authenticated','service_role']) as r(role)
   where has_table_privilege(r.role, 'prh_internal.migration_state', 'SELECT')
      or has_table_privilege(r.role, 'prh_internal.migration_state', 'INSERT')
      or has_table_privilege(r.role, 'prh_internal.migration_state', 'UPDATE')
      or has_table_privilege(r.role, 'prh_internal.migration_state', 'DELETE')
      or has_schema_privilege(r.role, 'prh_internal', 'USAGE');
  v_checks := v_checks + 1;
  if v_cnt <> 0 then
    v_fail := v_fail || format('VS-35b 期望应用角色对 migration_state/prh_internal 零权限，实测 %s 项具备', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-36 0005 记账为"已应用且未回滚"
  -- 目的   确认当前权限姿态是"0005 生效态"，而不是半回滚态
  -- 预期   恰 1 行 migration=20261123000100 且 reverted_at IS NULL
  -- 失败含义 未应用 = writer 系列断言无意义；已回滚 = 权限已交错，需按 rollback 流程处理
  -- ===========================================================================
  select count(*) into v_cnt from prh_internal.migration_state
   where migration = '20261123000100' and reverted_at is null;
  v_checks := v_checks + 1;
  if v_cnt <> 1 then
    v_fail := v_fail || format('VS-36 期望 0005 记账 applied 且未回滚（1 行），实测 %s 行', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-37 prior_function_owner 属于合法执行者集合
  -- 目的   该字段决定回滚还原到的 owner，只允许三种真实执行身份
  -- 预期   ∈ {prh_migrator, postgres, prh_resource_writer}
  -- 失败含义 出现未知角色 = 0005 曾被非预期身份执行，回滚目标不可信
  -- ===========================================================================
  select prior_function_owner into v_obs from prh_internal.migration_state
   where migration = '20261123000100';
  v_checks := v_checks + 1;
  if v_obs is null or v_obs not in ('prh_migrator','postgres','prh_resource_writer') then
    v_fail := v_fail || format('VS-37 期望 prior_function_owner ∈ {prh_migrator,postgres,prh_resource_writer}，实测 %s', v_obs);
  end if;

  -- ===========================================================================
  -- VS-38 service_role 具备 BYPASSRLS，但写权限同样被降为列级
  -- 目的   service_role 设计为"绕过 RLS 的服务主体"，但不应拥有受保护列直写权
  -- 预期   rolbypassrls=true；resources 表级 INSERT=false / UPDATE=false
  -- 失败含义 表级写权存在 = 服务端凭据泄露时可自定幂等键/归属（放大影响面）
  -- ===========================================================================
  v_checks := v_checks + 1;
  if not exists (select 1 from pg_roles where rolname = 'service_role' and rolbypassrls)
     or has_table_privilege('service_role', 'public.resources', 'INSERT')
     or has_table_privilege('service_role', 'public.resources', 'UPDATE') then
    v_fail := array_append(v_fail, 'VS-38 期望 service_role bypassrls=true 且 resources 无表级 INSERT/UPDATE，实测不符');
  end if;

  -- ===========================================================================
  -- VS-39 resources 的分类复合外键指向 (categories.id, categories.user_id)
  -- 目的   "跨用户把资源挂到别人的分类"必须由结构层面不可表达
  -- 预期   恰 1 条引用 categories 的 2 列复合外键
  -- 失败含义 外键退化为单列 = 可跨用户挂分类（配置类越权）
  -- ===========================================================================
  select count(*) into v_cnt from pg_constraint
   where conrelid = 'public.resources'::regclass and contype = 'f'
     and confrelid = 'public.categories'::regclass and array_length(conkey, 1) = 2;
  v_checks := v_checks + 1;
  if v_cnt <> 1 then
    v_fail := v_fail || format('VS-39 期望 resources→categories 存在 2 列复合外键，实测 %s 条', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-40 attachments 的所有权与路径校验触发器均存在且启用
  -- 目的   附件归属与 storage 路径由触发器守护，触发器缺失等于约束消失
  -- 预期   ensure_attachment_resource_owner 与 ensure_attachment_storage_path 各 1 个已启用
  -- 失败含义 缺失 = 可把附件挂到他人资源，或使用任意 storage 路径
  -- ===========================================================================
  select count(*) into v_cnt from pg_trigger t join pg_proc p on p.oid = t.tgfoid
   where t.tgrelid = 'public.attachments'::regclass and not t.tgisinternal
     and t.tgenabled <> 'D'
     and p.proname in ('ensure_attachment_resource_owner','ensure_attachment_storage_path');
  v_checks := v_checks + 1;
  if v_cnt <> 2 then
    v_fail := v_fail || format('VS-40 期望 attachments 两个校验触发器均已启用，实测 %s 个', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-41 resource_tags 的所有者校验触发器已启用
  -- 目的   S06 实测的"跨用户标签关联被拒"归因是触发器而非 RLS，这里锁住该机制
  -- 预期   ensure_resource_tag_owner 在 resource_tags 上 1 个已启用触发器
  -- 失败含义 触发器缺失后，跨用户标签关联只剩策略层防护（策略不校验关联对端归属）
  -- ===========================================================================
  select count(*) into v_cnt from pg_trigger t join pg_proc p on p.oid = t.tgfoid
   where t.tgrelid = 'public.resource_tags'::regclass and not t.tgisinternal
     and t.tgenabled <> 'D' and p.proname = 'ensure_resource_tag_owner';
  v_checks := v_checks + 1;
  if v_cnt <> 1 then
    v_fail := v_fail || format('VS-41 期望 resource_tags 的 ensure_resource_tag_owner 触发器已启用，实测 %s 个', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-42 六张表均有 set_updated_at 触发器
  -- 目的   updated_at 语义由触发器实现；缺失会导致审计字段失真
  -- 预期   6 张表各有 1 个已启用的 set_updated_at 触发器
  -- 失败含义 缺失 = updated_at 永不更新，破坏"最后修改时间"契约
  -- ===========================================================================
  select count(distinct t.tgrelid) into v_cnt from pg_trigger t join pg_proc p on p.oid = t.tgfoid
   where not t.tgisinternal and t.tgenabled <> 'D' and p.proname = 'set_updated_at'
     and t.tgrelid in (select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
                        where n.nspname = 'public' and c.relname = any (c_tables));
  v_checks := v_checks + 1;
  if v_cnt <> 6 then
    v_fail := v_fail || format('VS-42 期望 6 张表均有 set_updated_at 触发器，实测 %s 张', v_cnt);
  end if;

  -- ===========================================================================
  -- VS-43 auth.uid() 只信任 request.jwt.claim.sub，且空串视为未认证
  -- 目的   身份来源唯一化：不回退到其它 GUC、不把空串当合法 UUID
  -- 预期   函数体包含 nullif(current_setting('request.jwt.claim.sub', true), '')
  -- 失败含义 回退到其它 GUC 或吞掉空串 = 可伪造身份或把匿名当已登录
  -- ===========================================================================
  select position('nullif(current_setting(''request.jwt.claim.sub'', true), '''')' in
                  pg_get_functiondef('auth.uid()'::regprocedure)) > 0 into v_bool;
  v_checks := v_checks + 1;
  if not v_bool then
    v_fail := array_append(v_fail, 'VS-43 期望 auth.uid() 使用 nullif(current_setting(''request.jwt.claim.sub'', true), '''')，实测未匹配');
  end if;

  -- ===========================================================================
  -- VS-44 幂等冲突契约标记 PT409 仍在 create_resource_v2 函数体内
  -- 目的   契约字符串是客户端错误分类的依据；只断言"存在"，不断言运行期行为
  -- 预期   函数体包含 PT409
  -- 失败含义 标记消失 = 契约被改写，客户端会把冲突误判为普通错误
  -- ===========================================================================
  select position('PT409' in pg_get_functiondef(
           'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure)) > 0 into v_bool;
  v_checks := v_checks + 1;
  if not v_bool then
    v_fail := array_append(v_fail, 'VS-44 期望 create_resource_v2 函数体含 PT409 契约标记，实测未找到');
  end if;

  -- ===========================================================================
  -- VS-45 request_id 唯一索引存在（(user_id, request_id)）
  -- 目的   幂等的前提是数据库层唯一约束，而不是函数内逻辑
  -- 预期   resources 上存在覆盖 (user_id, request_id) 的唯一索引
  -- 失败含义 索引缺失 = 重试/并发可写入重复 request_id，幂等契约失效
  -- 注：并发竞争本身（两事务同时插同键的行为）不在本脚本证明范围。
  -- ===========================================================================
  select count(*) into v_cnt
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
   where n.nspname = 'public' and t.relname = 'resources' and i.indisunique
     and (select array_agg(a.attname::text order by a.attname)
            from unnest(i.indkey::int2[]) as k(attnum)
            join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum)
         = array['request_id','user_id'];
  v_checks := v_checks + 1;
  if v_cnt <> 1 then
    v_fail := v_fail || format('VS-45 期望 resources(user_id,request_id) 唯一索引存在，实测 %s 条', v_cnt);
  end if;

  -- ===========================================================================
  -- 汇总：任一失败 → 抛异常（psql 非 0 退出）；全通过 → 打印断言总数
  -- ===========================================================================
  if array_length(v_fail, 1) is not null then
    raise exception E'verify_security 失败 % / % 条断言：\n  %',
      array_length(v_fail, 1), v_checks, array_to_string(v_fail, E'\n  ')
      using hint = '按 VS-nn 回到脚本注释查看「目的/预期/失败含义」，再对照 0001–0005 与 DEPLOYMENT_NOTES。';
  end if;

  raise notice 'verify_security: % 条断言全部通过（L3 / 真实 PostgreSQL 目录与 ACL 层）', v_checks;
end
$vs$;

-- =============================================================================
-- 未验证（本脚本不覆盖，禁止据此判 PASS）
--   1. JWT 签名校验、客户端 claim 篡改、token 过期/轮换 —— 需要真实 Auth 服务。
--   2. PostgREST 的角色 claims 信任链（db-claims / role mapping）—— 需要 PostgREST 实例。
--   3. service_role 通过 HTTP API 的绕过路径 —— 需要 API 层与真实密钥；脚本内不得出现密钥。
--   4. 同一 request_id 的并发事务竞争（唯一索引冲突的错误映射）—— 需要多会话并发。
--   5. Supabase L4 托管环境（托管层 RLS 强制、连接池角色、扩展差异）。
--   6. 行级隔离的行为证明（A 读不到 B 的行、跨用户写入被拒）—— 单连接静态脚本无法证明；
--      该部分由 supabase/tests/pg/scenarios/06-dual-user.mjs 在真实 PostgreSQL 双用户下执行
--      （P7/S06：28/28 断言通过，证据等级 L3）。
-- =============================================================================