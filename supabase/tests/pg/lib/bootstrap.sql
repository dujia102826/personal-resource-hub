-- =============================================================================
-- PRH · 平台基座 bootstrap.sql（阶段 P2）· 修订 R8（2026-11-25）
-- =============================================================================
--
-- ---- R8 变更（2026-11-25，仅 §6.4 的 post-0005 分支 + 相关注释/提示）-----------
--   背景：R7 真实执行后，五个迁移全部成功，0005 提交；随后 `-v prh_phase=post-0005`
--   在 §6.4 失败，因为它要求残值 set_option=true 且 grantor=prh_migrator。实测目录是：
--       1 条记录 prh_resource_writer ← prh_migrator，grantor=postgres，
--       admin_option=t，inherit_option=f，set_option=f。
--   这与 0005 的实际行为（L264 临时 grant … with set true → L273 立刻 revoke）以及
--   0005 自己的注释（"grantor = bootstrap superuser…set_option=false"）完全一致，
--   即 §6.4 的旧期望才是错的。R8 按实测改正：
--     1. 2a 由"SET 必须为真"改为"SET 必须为假"（残留 SET 才是异常）。
--     2. 2b/2c 保留 admin=true、inherit=false；grantor 断言改为
--        pg_get_userbyid(10)（BOOTSTRAP_SUPERUSERID，本环境即 postgres）。
--     3. 新增 2d：public.create_resource_v2(…) 存在 + 属主=prh_resource_writer +
--        prosecdef=true；签名严格照 0005 定义，不做模糊匹配；该断言只表述"属主转移
--        的结果"，明确不当作临时 SET 授权的直接证据。
--     4. 相关的错误提示与三时点说明同步改正（不再要求 set=true / grantor=迁移者）。
--   不触碰：§6.3 的 47 条 ACL 断言、口令策略、角色矩阵、§6.4 的 pre / post-cleanup
--   分支判定逻辑、以及任何 Migration。
--
-- ---- R7 变更（2026-11-25，仅权限面，一处）-------------------------------------
--   §4 把 schema public 的 CREATE 改成**带 GRANT OPTION**，并把 USAGE 与 CREATE
--   拆成两条语句（USAGE 明确保持不带 grant option）：
--        grant usage on schema public to prh_migrator;
--        grant create on schema public to prh_migrator with grant option;
--   依据：0005 在把 create_resource_v2 的属主转给 prh_resource_writer 之前，会先执行
--   `grant create on schema public to prh_resource_writer`（源码 L253），转属主之后再
--   收回（L287）。转授要求授权者自己持有 CREATE 的 grant option。R6 只有不带 grant
--   option 的 CREATE，该 GRANT 会**静默 no-op**（只发 `WARNING: no privileges were
--   granted for "public"`，不报错），错误被推迟到
--   `alter function … owner to prh_resource_writer` 才以 42501 爆出（已在真实
--   PG 17.12 上实测）。
--   §6.3 相应新增 1 条正期望断言：prh_migrator 对 schema public 的
--   CREATE WITH GRANT OPTION 必须为真 → 断言 46 → 47（true 15 → 16，false 仍 31）。
--   作用域仍只限 prh_migrator；USAGE 不加 grant option；不动任何 Migration。
--
-- ---- R6 变更（2026-11-25，仅权限面）-------------------------------------------
--   1. §4 增补 3 条授权，全部只针对 prh_migrator：
--        grant trigger on table auth.users to prh_migrator;
--        grant usage on schema auth to prh_migrator with grant option;
--        grant execute on function auth.uid() to prh_migrator with grant option;
--      依据：0001 的 `create trigger on_auth_user_created … on auth.users` 需要
--      TRIGGER（REFERENCES 不覆盖它，实测 42501）；0005 要把 auth 的 USAGE 与
--      auth.uid() 的 EXECUTE 转授给 prh_resource_writer，转授要求带 GRANT OPTION。
--   2. §6.3 断言 43 → 46：新增 TRIGGER / USAGE WITH GRANT OPTION /
--      EXECUTE WITH GRANT OPTION 三条正期望断言（见该节注释）。
--   3. §6.3 原有 1 条断言的期望由 false 改为 true：
--      prh_migrator 对 auth.uid() 的 EXECUTE —— 本次授权后它确实持有该权限，
--      若仍断言为假必然失败。这使 expected-false 的条数由 32 降为 31；
--      该权限的"拒绝面"仍由 authenticator 的 EXECUTE=false 一条守住（若 PUBLIC
--      的隐式 EXECUTE 未被回收，authenticator 也会随之变真，断言即失败）。
--      如需把 32 补齐，应新增一条"其他主体不得带 grant option"的拒绝性断言
--      （例如 anon / authenticated / service_role 对 auth.uid() 的
--      EXECUTE WITH GRANT OPTION 必须为假），那会把总数推到 48。
--   本修订不触碰口令策略、时点识别（§6.4）、角色矩阵与任何 Migration。
-- =============================================================================
--
-- 作用：在**真实的 PostgreSQL 16/17 集群**上，把 L1 用 PGlite 内联搭建的那套最小基座
--       落成可在多次运行间稳定复现的 SQL 脚本，并补齐 P2 真实非 superuser 迁移测试
--       所需要的角色矩阵。
--
-- 依据：supabase/tests/create_resource_v2_definer.test.mjs 中的 L1 最小基座
--         create schema auth;
--         create table auth.users (id uuid primary key, email text);
--         create function auth.uid() returns uuid language sql stable ...
--         create role anon nologin;
--         create role authenticated nologin;
--         create role service_role nologin bypassrls;
--         grant usage on schema auth to anon, authenticated, service_role;
--         grant execute on function auth.uid() to anon, authenticated, service_role;
--       本文件与 L1 基座**语义一致**（auth.uid() 读取 request.jwt.claim.sub），只在此
--       之上增加 P2 必需的两个 LOGIN 角色与其最小权限，不改变 L1 的任何行为。
--
-- 执行者：bootstrap superuser（集群管理员）。本文件不做任何连接动作，也不创建数据库、
--         不写 pg_hba.conf、不创建集群——那些属于 cluster.mjs 的职责。
--
-- -----------------------------------------------------------------------------
-- 口令策略（修订 R1 的核心变更）
-- -----------------------------------------------------------------------------
--   1. **本文件不设置任何口令，也不读取会话中的任何口令。**
--   2. 旧做法（用 psql 的变量机制把口令塞进 `prh_migrator_password`，或
--      `set_config('prh.*_password', ...)`）已彻底移除，并在 §0 显式拒绝。理由：
--        a) 命令行参数会留在进程 argv 中，同机进程可读取；
--        b) psql 变量展开后是**明文 SQL 文本**，在 log_statement / pg_stat_statements /
--           连接层审计里都是可见的。
--      因此"文件里没有硬编码口令"并不等于"口令不会泄露"，那套机制不作为交付路径。
--   3. 需要口令时，只允许一条路径：由操作者交互执行 psql 的 password 元命令
--          \password prh_migrator
--      psql 在客户端本地完成 SCRAM 计算，argv 与 SQL 文本中都不出现明文，服务器只收到
--      验证子。若该 role 在测试中并不需要口令（推荐），直接走 socket 免口令路径。
--   4. 本文件不把口令写入 GUC、临时表或任何会话状态，因此**事务失败回滚不涉及口令残留**。
--      注意：password 元命令是**独立步骤**，不属于本文件的事务——它由 psql 在交互时立即
--      提交，本文件的 begin/commit 覆盖不到它。所以"口令随本文件事务回滚"这句话是不成立的，
--      这里不做这种保证；口令步骤要么成功提交，要么根本没有执行。
--   5. P2 收尾如需清除测试口令，由 cluster.mjs 执行 ALTER ROLE ... PASSWORD NULL
--      （同样是独立步骤，与本文件事务无关）。
--
-- -----------------------------------------------------------------------------
-- 重复执行契约：幂等，但绝不静默覆盖
-- -----------------------------------------------------------------------------
--   1. 全部语句包在单个事务里：任何一处失败都会整体回滚，不会留下"半套基座"。
--   2. 对象不存在          → 创建，并打印 `创建` NOTICE。
--   3. 对象存在且完全一致  → 跳过，并打印 `跳过（已一致）` NOTICE。
--   4. 对象存在但属性/定义与期望不符 → `RAISE EXCEPTION`（SQLSTATE PRH01），事务回滚。
--      **不会**用 `create or replace` / `alter role` 把别人的定义改成自己的。
--   5. 权限不是"再 GRANT 一次就算幂等"：§6.3 每次运行都做**精确 ACL 断言**，
--      把"重复执行后多出意外授权"变成一次失败，而不是一次沉默。
--
-- 明确不做的事：不建库、不建集群、不改 pg_hba.conf、不执行迁移、不设置口令、
--               不回收 prh_resource_writer 的成员关系（那是清理阶段的独立步骤）、
--               不授予超出本文件注释所列用途之外的任何权限。
--
-- -----------------------------------------------------------------------------
-- 交给 S01 的必做项：§6.4 按**阶段声明 + 观测状态**双重判定，三个时点各跑一次
-- -----------------------------------------------------------------------------
--   每次调用**必须**带上阶段声明（非敏感信息），三选一：
--       psql -v prh_phase=pre         → 时点 1「迁移前」
--       psql -v prh_phase=post-0005   → 时点 2「0005 提交后」
--       psql -v prh_phase=post-cleanup→ 时点 3「管理员清理后」
--   没有 auto、没有默认值：缺声明或值非法 → PRH03 直接失败；声明与观测不同族 → PRH03。
--   阶段是调用方必须自己承担的事实，脚本只做交叉验证，不替调用方"猜一个能过的解释"。
--
--   时点 1：writer 不存在；prh_migrator 无 MEMBER/SET。
--   时点 2：恰好 1 条 prh_migrator ← prh_resource_writer 记录，且
--           set_option=false（0005 临时取得的 SET 已在属主转移后自行收回，**残值为假才是正确结果**）、
--           admin_option=true（隐式 ADMIN 残留，必须留证，**P3 清理对象**）、
--           inherit_option=false、grantor=**bootstrap superuser**（本环境 postgres，
--           即 pg_get_userbyid(10)）——R7 真实执行实测如此，也与 0005 的注释一致；
--           另断言 public.create_resource_v2(...) 的属主已转给 prh_resource_writer 且
--           prosecdef=true（属主转移的**结果**，不当作临时 SET 授权的直接证据）。
--           此时不清算。
--   时点 3：关系记录为 0，且 MEMBER/SET 全为假（含经其他角色传递的间接链）。
--           只回收 ADMIN 而保留 SET 的中间形态不被接受为终态。
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 0. 拒绝旧的口令注入机制（不读取、不回显、不落盘）
--    `\if :{?name}` 只判断"变量是否存在"，不会展开变量的值；命中时抛错终止。
-- -----------------------------------------------------------------------------

\if :{?prh_migrator_password}
do $reject_migrator_pw$
begin
  raise exception 'PRH bootstrap · 拒绝：口令不得作为 psql 变量或命令行参数传入'
    using errcode = 'PRH02',
          detail  = 'argv 可被同机进程读取；psql 变量展开后是明文 SQL 文本，会进入服务器日志。',
          hint    = '改用 socket 免口令路径，或由操作者交互执行 psql 的 password 元命令（客户端本地计算 SCRAM）。';
end
$reject_migrator_pw$;
\endif

\if :{?prh_authenticator_password}
do $reject_authenticator_pw$
begin
  raise exception 'PRH bootstrap · 拒绝：口令不得作为 psql 变量或命令行参数传入'
    using errcode = 'PRH02',
          detail  = 'argv 可被同机进程读取；psql 变量展开后是明文 SQL 文本，会进入服务器日志。',
          hint    = '改用 socket 免口令路径，或由操作者交互执行 psql 的 password 元命令（客户端本地计算 SCRAM）。';
end
$reject_authenticator_pw$;
\endif


begin;

-- 解析只在 pg_catalog 里做，避免被同名对象劫持。
set local search_path = pg_catalog;
set local client_min_messages = notice;

-- 迁移阶段声明（**必填**；非敏感信息，不是口令）：
--     psql -v prh_phase=pre -f bootstrap.sql
--     psql -v prh_phase=post-0005 -f bootstrap.sql
--     psql -v prh_phase=post-cleanup -f bootstrap.sql
-- 只有 pre / post-0005 / post-cleanup 三个值；**不给默认值、不做自动推断**：
-- 缺少声明或值不在枚举内，§6.4 直接以 PRH03 失败。阶段是调用方必须自己承担的事实，
-- 脚本只负责把它与数据库实际状态交叉验证，不允许"猜一个能通过的解释"。
-- 用事务级 GUC 保存（set_config(..., true)），commit/rollback 后自动消失，不留状态。
-- 没有传参时**不是"什么都不做"**：\else 分支会把 prh.phase 显式清成空串。否则复用同一
-- 会话、且此前留下过会话级 prh.phase 时，§6.4 会读到那个旧值，把"本次没声明"误判成
-- "声明过了"。清空后 §6.4 的 nullif 必然得到 NULL，稳定触发 PRH03。
-- 非 psql 客户端请在 begin 之后自行执行（同样必须在事务内覆盖一次，不能假定会话干净）：
--     select set_config('prh.phase', 'pre', true);
\if :{?prh_phase}
select pg_catalog.set_config('prh.phase', :'prh_phase', true);
\else
select pg_catalog.set_config('prh.phase', '', true);
\endif


-- -----------------------------------------------------------------------------
-- 1. 环境闸门：版本、库名、会话内不得残留口令
--    不提供任何旁路开关：需要换目标时改的是执行计划，不是这个文件。
-- -----------------------------------------------------------------------------

do $guard$
declare
  v_num int := pg_catalog.current_setting('server_version_num')::int;
  v_db  text := pg_catalog.current_database();
begin
  if v_num < 160000 then
    raise exception 'PRH bootstrap · 服务器版本过低：% （需要 PostgreSQL 16 及以上）', v_num
      using errcode = 'PRH03';
  end if;

  if v_db !~ '^prh_pgtest_[a-z0-9_]{1,32}$' then
    raise exception 'PRH bootstrap · 目标库名不在测试前缀内：%', v_db
      using errcode = 'PRH03',
            hint = 'P2 只允许 prh_pgtest_* 的一次性测试库；库名守卫与 P1 的 guard.mjs 保持一致。';
  end if;

  -- 继承型口令来源（PGOPTIONS / ALTER ROLE ... SET / 连接串 options）：一律拒绝，
  -- 因为这类来源既不可见也不可审计，而且会把明文放进会话 GUC。
  if nullif(pg_catalog.current_setting('prh.migrator_password', true), '') is not null
     or nullif(pg_catalog.current_setting('prh.authenticator_password', true), '') is not null then
    raise exception 'PRH bootstrap · 拒绝：会话中已存在口令类 GUC（prh.*_password）'
      using errcode = 'PRH02',
            detail  = '这通常来自 PGOPTIONS / ALTER ROLE ... SET / 连接串 options，属于不可审计的明文来源。',
            hint    = '清空该 GUC 后重跑；口令只允许通过 psql 的 password 元命令或 socket 免口令路径处理。';
  end if;

  raise notice 'PRH bootstrap · 环境检查通过：server_version_num=% 数据库=%（无口令类 GUC）', v_num, v_db;
end
$guard$;


-- -----------------------------------------------------------------------------
-- 2. 角色矩阵
--
--    属性依据（全部来自可验证的测试需求，不是"习惯"）：
--      anon / authenticated   NOLOGIN，给 RLS 策略的"匿名/已登录"两个主体。
--      service_role           NOLOGIN + BYPASSRLS，与 L1 基座一致；L1 的 service_role
--                             路径依赖绕过 RLS。
--      authenticator          LOGIN + NOINHERIT：模拟真实接入层。NOINHERIT 是必需的，
--                             否则 SET ROLE 的隔离性被继承悄悄绕过，S06 的双会话
--                             对照就失去意义。
--      prh_migrator           LOGIN + CREATEROLE + 其他全部 NO——迁移必须以**非
--                             superuser** 身份执行，这是 P2 的核心命题。CREATEROLE 是
--                             0005 的需要：它要 `create role prh_resource_writer`、
--                             `grant ... with set true`、`alter ... owner to`。
--                             不给 CREATEDB / REPLICATION / BYPASSRLS / SUPERUSER。
--
--    幂等性：见文件头第 2–4 条。属性不符即报错，不做修正。
-- -----------------------------------------------------------------------------

do $roles$
declare
  r        record;
  r_cur    pg_catalog.pg_roles;
  v_flags  text;
  v_diff   text[];
  v_made   int := 0;
  v_kept   int := 0;
begin
  for r in
    select * from (values
      -- rolname,  canlogin, inherit, createrole, super, createdb, replication, bypassrls, 用途
      ('anon',          false, true,  false, false, false, false, false, 'RLS 匿名主体（NOLOGIN）'),
      ('authenticated', false, true,  false, false, false, false, false, 'RLS 已登录主体（NOLOGIN）'),
      ('service_role',  false, true,  false, false, false, false, true,  '绕过 RLS 的服务主体（NOLOGIN）'),
      ('authenticator', true,  false, false, false, false, false, false, '接入层登录角色（LOGIN NOINHERIT）'),
      ('prh_migrator',  true,  true,  true,  false, false, false, false, '迁移执行者（LOGIN CREATEROLE NOSUPERUSER）')
    ) as t(rolname, canlogin, inherit, createrole, super, createdb, replication, bypassrls, purpose)
  loop
    select * into r_cur from pg_catalog.pg_roles where rolname = r.rolname;

    if not found then
      v_flags := pg_catalog.format(
        '%s %s %s %s %s %s %s',
        case when r.canlogin    then 'LOGIN'         else 'NOLOGIN'      end,
        case when r.createrole  then 'CREATEROLE'    else 'NOCREATEROLE' end,
        case when r.super       then 'SUPERUSER'     else 'NOSUPERUSER'  end,
        case when r.createdb    then 'CREATEDB'      else 'NOCREATEDB'   end,
        case when r.replication then 'REPLICATION'   else 'NOREPLICATION' end,
        case when r.bypassrls   then 'BYPASSRLS'     else 'NOBYPASSRLS'  end,
        case when r.inherit     then 'INHERIT'       else 'NOINHERIT'    end
      );
      execute pg_catalog.format('create role %I with %s', r.rolname, v_flags);
      v_made := v_made + 1;
      raise notice 'PRH bootstrap · 角色创建 % （%）', r.rolname, r.purpose;
    else
      v_diff := pg_catalog.array_remove(array[
        case when r_cur.rolcanlogin   is distinct from r.canlogin
             then pg_catalog.format('rolcanlogin=%s（期望 %s）', r_cur.rolcanlogin, r.canlogin) end,
        case when r_cur.rolinherit    is distinct from r.inherit
             then pg_catalog.format('rolinherit=%s（期望 %s）', r_cur.rolinherit, r.inherit) end,
        case when r_cur.rolcreaterole is distinct from r.createrole
             then pg_catalog.format('rolcreaterole=%s（期望 %s）', r_cur.rolcreaterole, r.createrole) end,
        case when r_cur.rolsuper      is distinct from r.super
             then pg_catalog.format('rolsuper=%s（期望 %s）', r_cur.rolsuper, r.super) end,
        case when r_cur.rolcreatedb   is distinct from r.createdb
             then pg_catalog.format('rolcreatedb=%s（期望 %s）', r_cur.rolcreatedb, r.createdb) end,
        case when r_cur.rolreplication is distinct from r.replication
             then pg_catalog.format('rolreplication=%s（期望 %s）', r_cur.rolreplication, r.replication) end,
        case when r_cur.rolbypassrls  is distinct from r.bypassrls
             then pg_catalog.format('rolbypassrls=%s（期望 %s）', r_cur.rolbypassrls, r.bypassrls) end
      ], null);

      -- 注意：array_remove 在"全部元素都是 null"时返回**空数组**而不是 NULL，
      -- 所以这里必须看长度，不能只看 is not null——否则"属性完全一致"会被误判成冲突。
      if coalesce(pg_catalog.array_length(v_diff, 1), 0) > 0 then
        raise exception 'PRH bootstrap · 角色 % 已存在但属性不符', r.rolname
          using errcode = 'PRH01',
                detail  = pg_catalog.array_to_string(v_diff, '; '),
                hint    = '本文件不修正既有角色。确认该角色来源后，由人工决定保留还是重建测试集群。';
      end if;

      v_kept := v_kept + 1;
      raise notice 'PRH bootstrap · 角色跳过（已一致）%', r.rolname;
    end if;
  end loop;

  raise notice 'PRH bootstrap · 角色矩阵：创建 % 个，跳过 % 个', v_made, v_kept;
end
$roles$;


-- -----------------------------------------------------------------------------
-- 2b. 成员关系基线（供 S01 与 0005 之后的结果做差）
--     这里只读、只打印，不做任何 GRANT；断言在 §6.2 与 §6.4。
-- -----------------------------------------------------------------------------

do $baseline$
declare
  r     record;
  n     int := 0;
begin
  for r in
    select pg_catalog.pg_get_userbyid(am.member)     as member_role,
           pg_catalog.pg_get_userbyid(am.roleid)     as granted_role,
           am.admin_option, am.inherit_option, am.set_option
      from pg_catalog.pg_auth_members am
     where am.member in (select oid from pg_catalog.pg_roles
                          where rolname in ('anon','authenticated','service_role',
                                            'authenticator','prh_migrator'))
        or am.roleid in (select oid from pg_catalog.pg_roles
                          where rolname in ('anon','authenticated','service_role',
                                            'authenticator','prh_migrator'))
     order by 1, 2
  loop
    n := n + 1;
    raise notice 'PRH bootstrap · 基线成员关系：% ← %  [admin=%, inherit=%, set=%]',
      r.member_role, r.granted_role, r.admin_option, r.inherit_option, r.set_option;
  end loop;

  if n = 0 then
    raise notice 'PRH bootstrap · 基线成员关系：空（这 5 个角色之间没有任何成员关系）';
  end if;
end
$baseline$;


-- -----------------------------------------------------------------------------
-- 3. auth schema / auth.users / auth.uid()
--    结构与 L1 完全一致；存在即校验，不符即报错。
-- -----------------------------------------------------------------------------

do $auth$
declare
  v_cols    text[];
  v_pk_cols text[];
  v_fn      pg_catalog.regprocedure;
  v_vol     "char";
  v_secdef  boolean;
  v_ret_ok  boolean;
  v_body    text;
  v_overload int;
  c_expected_body constant text :=
    'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
begin
  -- 3.1 schema
  if not exists (select 1 from pg_catalog.pg_namespace where nspname = 'auth') then
    execute 'create schema auth';
    raise notice 'PRH bootstrap · 创建 schema auth';
  else
    raise notice 'PRH bootstrap · schema auth 跳过（已存在）';
  end if;

  -- 3.2 auth.users
  if not exists (
    select 1
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'auth' and c.relname = 'users' and c.relkind = 'r'
  ) then
    execute 'create table auth.users (id uuid primary key, email text)';
    raise notice 'PRH bootstrap · 创建表 auth.users (id uuid pk, email text)';
  else
    select pg_catalog.array_agg(
             a.attname || ':' || pg_catalog.format_type(a.atttypid, a.atttypmod)
             || case when a.attnotnull then ' NOT NULL' else '' end
             order by a.attnum)
      into v_cols
      from pg_catalog.pg_attribute a
      join pg_catalog.pg_class c on c.oid = a.attrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'auth' and c.relname = 'users'
       and a.attnum > 0 and not a.attisdropped;

    if v_cols is distinct from array['id:uuid NOT NULL', 'email:text'] then
      raise exception 'PRH bootstrap · 既有 auth.users 结构与 L1 基座不符'
        using errcode = 'PRH01',
              detail  = pg_catalog.format('实际列：%s；期望列：id:uuid NOT NULL, email:text',
                                          coalesce(pg_catalog.array_to_string(v_cols, ', '), '（无列）')),
              hint    = '0001 的 handle_new_user() 只读取 new.id / new.email；结构变更必须先人工确认。';
    end if;

    -- 主键检查：不是"有没有主键"，而是"主键是不是恰好落在 id 这一列上"。
    -- 只判 contype='p' 会漏掉 (email) 或 (email, id) 这类错位主键——它们同样"有主键"，
    -- 但 public.profiles 的外键 auth.users(id) 要求被引用列上有唯一约束，错位主键会让
    -- 0001 在运行期失败，而不是在基座阶段失败。
    select pg_catalog.array_agg(a.attname::text order by u.ord)
      into v_pk_cols
      from pg_catalog.pg_constraint k
      cross join lateral pg_catalog.unnest(k.conkey) with ordinality as u(attnum, ord)
      join pg_catalog.pg_attribute a
        on a.attrelid = k.conrelid and a.attnum = u.attnum
     where k.conrelid = 'auth.users'::pg_catalog.regclass
       and k.contype = 'p';

    if v_pk_cols is null then
      raise exception 'PRH bootstrap · 既有 auth.users 缺少主键'
        using errcode = 'PRH01',
              hint    = 'public.profiles.id 以 auth.users(id) 为外键，缺主键时 0001 无法落地。';
    end if;

    if v_pk_cols is distinct from array['id']::text[] then
      raise exception 'PRH bootstrap · 既有 auth.users 的主键列不是 (id)'
        using errcode = 'PRH01',
              detail  = pg_catalog.format('实际主键列：(%s)；期望主键列：(id)',
                                          pg_catalog.array_to_string(v_pk_cols, ', ')),
              hint    = '外键 auth.users(id) 依赖 id 上的唯一性；主键若落在别的列（或复合列），'
                        '0001 会在建外键时失败，而不是在基座阶段暴露。';
    end if;

    raise notice 'PRH bootstrap · auth.users 跳过（已一致，主键列 = (id)）';
  end if;

  -- 3.3 auth.uid()：不允许任何同名重载，避免 auth.uid() 解析到别的函数
  select count(*)
    into v_overload
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'auth' and p.proname = 'uid';

  if v_overload > 1 then
    raise exception 'PRH bootstrap · auth schema 下存在 % 个 uid() 重载', v_overload
      using errcode = 'PRH01',
            hint    = 'auth.uid() 必须唯一，否则 RLS 策略的解析结果不确定。';
  end if;

  v_fn := pg_catalog.to_regprocedure('auth.uid()');

  if v_fn is null then
    execute $ddl$
      create function auth.uid() returns uuid
      language sql
      stable
      as $fn$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $fn$
    $ddl$;
    raise notice 'PRH bootstrap · 创建函数 auth.uid() returns uuid stable';
  else
    select p.provolatile,
           p.prosecdef,
           p.prorettype = 'uuid'::pg_catalog.regtype,
           btrim(pg_catalog.regexp_replace(p.prosrc, '\s+', ' ', 'g'))
      into v_vol, v_secdef, v_ret_ok, v_body
      from pg_catalog.pg_proc p
     where p.oid = v_fn;

    if v_vol is distinct from 's'
       or v_secdef
       or not v_ret_ok
       or v_body is distinct from c_expected_body then
      raise exception 'PRH bootstrap · 既有 auth.uid() 与 L1 基座不符'
        using errcode = 'PRH01',
              detail  = pg_catalog.format(
                'provolatile=%s（期望 s）; prosecdef=%s（期望 false）; returns uuid=%s; 函数体=%s',
                v_vol, v_secdef, v_ret_ok, v_body),
              hint    = 'auth.uid() 是全部 RLS 策略的身份来源；定义不符时不覆盖，交由人工判断。';
    end if;

    raise notice 'PRH bootstrap · auth.uid() 跳过（已一致）';
  end if;
end
$auth$;


-- -----------------------------------------------------------------------------
-- 4. 权限矩阵（只授予测试需要的，且逐条写明用途）
--
--    anon / authenticated / service_role：
--      * auth schema 的 USAGE 与 auth.uid() 的 EXECUTE —— 0002 的 RLS 策略在**调用者
--        身份**下求值 auth.uid()，没有这两项策略会直接报权限错误（L1 基座已如此）。
--    authenticator：
--      * 只拿 anon / authenticated / service_role 的**成员关系**（配合 NOINHERIT，
--        等价于"可以 SET ROLE，但不能继承"），用于 S06 的双会话对照。
--      * 不授予 auth schema USAGE、不授予任何表权限：SET ROLE 之后用的是被切换角色的权限。
--    prh_migrator：
--      * schema public 的 USAGE —— 迁移在 public 建表/建函数时解析该名字用；
--      * schema public 的 CREATE（R7：带 GRANT OPTION）—— 迁移在 public 建对象；
--        0005 还要把 CREATE 临时转授给 prh_resource_writer（转属主的前提，随后收回），
--        转授要求授权者自己持有 grant option。USAGE 不带 grant option（不需要）；
--      * 当前库的 CREATE —— 0005 需要 `create schema prh_internal`；
--      * auth schema 的 USAGE（R6：改成带 GRANT OPTION）—— 0001 的外键
--        `references auth.users (id)` 需要解析该名字；0005 还要把 auth 的 USAGE
--        转授给 prh_resource_writer，转授要求授权者持有 grant option；
--      * auth.users 的 REFERENCES —— 同上，建外键需要被引用表的 REFERENCES 权限；
--      * auth.users 的 TRIGGER（R6 新增）—— 0001 要建 `on_auth_user_created`
--        触发器。TRIGGER 与 REFERENCES 是两种不同权限，缺 TRIGGER 即在
--        `create trigger … on auth.users` 处 42501（已实测）；
--      * auth.uid() 的 EXECUTE（R6 新增，带 GRANT OPTION）—— 0005 要把它的
--        EXECUTE 转授给 prh_resource_writer。
--      * 仍然不给 SELECT / INSERT / UPDATE / DELETE / TRUNCATE on auth.users：
--        迁移只需 DDL，读 auth.users 不是它的事（§6.3 继续逐条断言为假）。
--
--    注意：这些 GRANT 本身是幂等的，但"幂等"不等于"没有多授"。多授由 §6.3 的精确
--    ACL 断言负责发现——那里把每条"必须为假"的权限也写成断言。
-- -----------------------------------------------------------------------------

grant usage on schema auth to anon, authenticated, service_role, prh_migrator;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- 新建函数在 PostgreSQL 里**默认对 PUBLIC 授予 EXECUTE**。这一条隐式授权会让
-- authenticator 与 prh_migrator 也能调用 auth.uid()，属于"没人显式授过、但确实存在"的
-- 权限泄漏（§6.3 的 ACL 断言正是为了把它抓出来）。显式回收不改变三个应用角色的行为
-- ——它们有上面的显式授权——只是把权限面板收敛到"只有应该能调用的角色能调用"。
revoke execute on function auth.uid() from public;

grant references on table auth.users to prh_migrator;

-- R6 增补（原 R5 缺这两类权限，首次真实迁移在 0001 L311 以 42501 暴露）。
-- 作用域严格限定 prh_migrator：不涉及 PUBLIC / anon / authenticated /
-- service_role / authenticator，也不改变任何既有授权。
--   * TRIGGER   ：0001 的 `create trigger on_auth_user_created … on auth.users` 需要它；
--   * GRANT OPTION：0005 要把 auth 的 USAGE 与 auth.uid() 的 EXECUTE 转授给
--                  prh_resource_writer，转授必须由持有 grant option 的角色执行。
grant trigger on table auth.users to prh_migrator;
grant usage on schema auth to prh_migrator with grant option;
grant execute on function auth.uid() to prh_migrator with grant option;

-- R7：拆成两条，只有 CREATE 带 grant option（0005 需把 CREATE 转授给
-- prh_resource_writer 才能完成 alter function … owner to，随后立刻收回）。
grant usage on schema public to prh_migrator;
grant create on schema public to prh_migrator with grant option;

grant anon, authenticated, service_role to authenticator;

do $dbacl$
begin
  execute pg_catalog.format('grant create on database %I to prh_migrator',
                            pg_catalog.current_database());
  raise notice 'PRH bootstrap · 已授予 prh_migrator 在当前库上的 CREATE（供 0005 建 prh_internal）';
end
$dbacl$;


-- -----------------------------------------------------------------------------
-- 5. 口令：本文件不设置、不读取、不缓存
--    这里只做状态诚实记录：谁能登录、是否已有口令（不读取口令内容）。
--    口令若需要，由操作者在**独立步骤**里执行 psql 的 password 元命令——那是一次立即
--    提交的 ALTER ROLE，不在本文件的事务里，本文件既不为它背书也不回滚它。
-- -----------------------------------------------------------------------------

do $pwstate$
declare
  r record;
begin
  -- 双保险：即使 §0 / §1 的检查因调用方式被绕过，这里也不会继续。
  if nullif(pg_catalog.current_setting('prh.migrator_password', true), '') is not null
     or nullif(pg_catalog.current_setting('prh.authenticator_password', true), '') is not null then
    raise exception 'PRH bootstrap · 拒绝：会话中存在口令类 GUC，本文件不处理会话内口令'
      using errcode = 'PRH02';
  end if;

  for r in
    select a.rolname, (a.rolpassword is not null) as has_password
      from pg_catalog.pg_authid a
     where a.rolname in ('prh_migrator', 'authenticator')
     order by a.rolname
  loop
    raise notice 'PRH bootstrap · 口令状态 %：%', r.rolname,
      case when r.has_password
           then '已设置（由操作者通过 password 元命令设置；本文件不读取其内容）'
           else '无口令（socket/peer 路径，推荐）'
      end;
  end loop;

  raise notice 'PRH bootstrap · 本文件未向会话写入任何口令，故事务回滚不涉及口令残留';
end
$pwstate$;


-- -----------------------------------------------------------------------------
-- 6. 交付前回读自检
--    不依赖上面的计数器，而是直接读系统目录复核关键不变量；任一不符即回滚。
--    这一步让"基座已就绪"成为被查询验证过的结论，而不是脚本的自我陈述。
-- -----------------------------------------------------------------------------

-- 6.1 角色属性
do $verify_roles$
declare
  v_ok int;
begin
  select count(*) into v_ok
    from pg_catalog.pg_roles
   where rolname in ('anon', 'authenticated', 'service_role', 'authenticator', 'prh_migrator');
  if v_ok <> 5 then
    raise exception 'PRH bootstrap · 回读失败：角色数 % ≠ 5', v_ok using errcode = 'PRH01';
  end if;

  if exists (select 1 from pg_catalog.pg_roles
              where rolname in ('anon', 'authenticated', 'service_role', 'authenticator', 'prh_migrator')
                and rolsuper) then
    raise exception 'PRH bootstrap · 回读失败：应用/迁移角色中出现 superuser' using errcode = 'PRH01';
  end if;

  if not exists (select 1 from pg_catalog.pg_roles
                  where rolname = 'prh_migrator' and rolcanlogin and rolcreaterole
                    and not rolcreatedb and not rolreplication and not rolbypassrls) then
    raise exception 'PRH bootstrap · 回读失败：prh_migrator 属性不符（需 LOGIN CREATEROLE 且非 SUPERUSER/CREATEDB/REPLICATION/BYPASSRLS）'
      using errcode = 'PRH01';
  end if;

  if not exists (select 1 from pg_catalog.pg_roles
                  where rolname = 'authenticator' and rolcanlogin and not rolinherit and not rolsuper) then
    raise exception 'PRH bootstrap · 回读失败：authenticator 属性不符（需 LOGIN NOINHERIT 且非 superuser）'
      using errcode = 'PRH01';
  end if;

  if exists (select 1 from pg_catalog.pg_roles
              where rolname in ('anon', 'authenticated', 'service_role') and rolcanlogin) then
    raise exception 'PRH bootstrap · 回读失败：anon/authenticated/service_role 必须 NOLOGIN'
      using errcode = 'PRH01';
  end if;

  if not exists (select 1 from pg_catalog.pg_roles
                  where rolname = 'service_role' and rolbypassrls) then
    raise exception 'PRH bootstrap · 回读失败：service_role 需要 BYPASSRLS（与 L1 基座一致）'
      using errcode = 'PRH01';
  end if;

  raise notice 'PRH bootstrap · 6.1 角色属性：5/5 符合设计';
end
$verify_roles$;


-- 6.2 成员关系矩阵（谁能成为谁的成员、带不带 ADMIN、能不能 SET / 能不能继承）
--     直接读 pg_auth_members（PG16+ 有 inherit_option / set_option），再用
--     pg_has_role 的 MEMBER / USAGE / SET 三种语义复验，避免只看标志位而漏掉真实能力。
do $verify_membership$
declare
  v_bad     text[] := array[]::text[];
  v_set     text[];
  v_actual  text[];
  r         record;
  v_element text;
  v_roles   constant text[] := array['anon', 'authenticated', 'service_role'];
begin
  -- 6.2.1 authenticator 的成员关系必须**恰好**是三个应用角色（多一个都算失败）
  select coalesce(pg_catalog.array_agg(pg_catalog.pg_get_userbyid(am.roleid)::text
                                       order by pg_catalog.pg_get_userbyid(am.roleid)::text), array[]::text[])
    into v_actual
    from pg_catalog.pg_auth_members am
   where am.member = 'authenticator'::pg_catalog.regrole;

  if v_actual is distinct from v_roles then
    raise exception 'PRH bootstrap · 6.2 失败：authenticator 的成员关系不是预期的三个应用角色'
      using errcode = 'PRH01',
            detail  = pg_catalog.format('实际：%s；期望：%s',
                                        coalesce(pg_catalog.array_to_string(v_actual, ', '), '（空）'),
                                        pg_catalog.array_to_string(v_roles, ', ')),
            hint    = '多余成员关系可能来自重复执行时的历史授权；本文件不自动回收，交由人工确认。';
  end if;

  -- 6.2.2 语义复验：SET 可以，继承（USAGE）不可以，且不得带 ADMIN 之外的额外权限位
  if not (pg_catalog.pg_has_role('authenticator', 'anon', 'SET')
          and pg_catalog.pg_has_role('authenticator', 'authenticated', 'SET')
          and pg_catalog.pg_has_role('authenticator', 'service_role', 'SET')) then
    raise exception 'PRH bootstrap · 6.2 失败：authenticator 无法 SET ROLE 到应用角色'
      using errcode = 'PRH01';
  end if;

  if pg_catalog.pg_has_role('authenticator', 'anon', 'USAGE')
     or pg_catalog.pg_has_role('authenticator', 'authenticated', 'USAGE')
     or pg_catalog.pg_has_role('authenticator', 'service_role', 'USAGE') then
    raise exception 'PRH bootstrap · 6.2 失败：authenticator 能"继承"应用角色（NOINHERIT 未生效）'
      using errcode = 'PRH01',
            hint    = 'NOINHERIT 失效会让 SET ROLE 的隔离性被静默绕过，S06 双会话对照将失去意义。';
  end if;

  -- 6.2.3 ADMIN 选项：bootstrap 的授权一律不带 ADMIN，带 ADMIN 即视为越权
  select coalesce(pg_catalog.array_agg(pg_catalog.format('%s ← %s', 
                                        pg_catalog.pg_get_userbyid(am.member),
                                        pg_catalog.pg_get_userbyid(am.roleid)) order by 1), array[]::text[])
    into v_set
    from pg_catalog.pg_auth_members am
   where am.roleid in (select oid from pg_catalog.pg_roles where rolname in ('anon','authenticated','service_role'))
     and am.admin_option;

  if coalesce(pg_catalog.array_length(v_set, 1), 0) > 0 then
    v_bad := v_bad || pg_catalog.format('带 ADMIN 的成员关系：%s', pg_catalog.array_to_string(v_set, '; '));
  end if;

  -- 6.2.4 陌生角色不得成为这 5 个角色的成员（authenticator / 应用角色 / prh_migrator
  --       三类由 6.2.1、6.2.5、6.2.6 各管一段，这里只负责"其余一切"）
  for r in
    select pg_catalog.pg_get_userbyid(am.member) as member_role,
           pg_catalog.pg_get_userbyid(am.roleid) as granted_role
      from pg_catalog.pg_auth_members am
     where am.roleid in (select oid from pg_catalog.pg_roles
                          where rolname in ('anon','authenticated','service_role',
                                            'authenticator','prh_migrator'))
       -- 已由 6.2.1/6.2.5/6.2.6 专门处理的三类成员（authenticator、应用角色自身、
       -- prh_migrator）在这里排除，避免同一问题被报成两条不同措辞。
       and am.member not in ('authenticator'::pg_catalog.regrole,
                             'prh_migrator'::pg_catalog.regrole,
                             'anon'::pg_catalog.regrole,
                             'authenticated'::pg_catalog.regrole,
                             'service_role'::pg_catalog.regrole)
  loop
    v_bad := v_bad || pg_catalog.format('%s 是 %s 的成员（多余）', r.member_role, r.granted_role);
  end loop;

  -- 6.2.5 三个应用角色互不成员（横切越权的一道闸）
  for r in
    select a.rolname as a_name, b.rolname as b_name
      from pg_catalog.pg_roles a
      cross join pg_catalog.pg_roles b
     where a.rolname in ('anon','authenticated','service_role')
       and b.rolname in ('anon','authenticated','service_role')
       and a.rolname <> b.rolname
  loop
    if pg_catalog.pg_has_role(r.a_name, r.b_name, 'MEMBER') then
      v_bad := v_bad || pg_catalog.format('%s 是 %s 的成员（应用角色互相嵌套）', r.a_name, r.b_name);
    end if;
  end loop;

  -- 6.2.6 prh_migrator 不得借成员关系拿到任何应用角色能力
  foreach v_element in array array['anon', 'authenticated', 'service_role', 'authenticator'] loop
    if pg_catalog.pg_has_role('prh_migrator', v_element, 'MEMBER') then
      v_bad := v_bad || pg_catalog.format('prh_migrator 是 %s 的成员（迁移者不得借用应用角色）', v_element);
    end if;
  end loop;

  if coalesce(pg_catalog.array_length(v_bad, 1), 0) > 0 then
    raise exception 'PRH bootstrap · 6.2 失败：成员关系矩阵不符（% 处）',
                    coalesce(pg_catalog.array_length(v_bad, 1), 0)
      using errcode = 'PRH01',
            detail  = pg_catalog.array_to_string(v_bad, chr(10));
  end if;

  raise notice 'PRH bootstrap · 6.2 成员关系：authenticator→3 应用角色（可 SET、不可继承、无 ADMIN），其余为空';
end
$verify_membership$;


-- 6.3 精确 ACL 断言：连"必须为假"的权限也写成断言
--     这是"重复执行是否会累积意外授权"的答案：不看 GRANT 语句，只看最终能力。
--     注意 has_*_privilege 会把 **PUBLIC 的隐式权限**算进来（例如新建函数默认对 PUBLIC
--     授予 EXECUTE），所以这里的断言同时覆盖了"没人显式授过"的默认授权。
--
--     R6：普通权限与 grant option 是两件事。has_table_privilege / has_schema_privilege /
--     has_function_privilege 都支持在权限名后加 `WITH GRANT OPTION`，此时返回的是
--     "该权限连同转授资格是否一并持有"。只断言 `USAGE` / `EXECUTE` 为真，无法区分
--     "能自己用"与"能转授给别人"；因此 §4 新增的两条 GRANT OPTION 授权各有独立的
--     `WITH GRANT OPTION` 断言，不与普通权限合并。
--     当前共 47 条：原 R5 的 38 条主体权限断言 + R6 新增 3 条主体权限断言
--     + R7 新增 1 条（public CREATE WITH GRANT OPTION）
--     + 1 条库级 CREATE 正期望 + 4 条库级 CREATE 拒绝 = 47。
--     expected-false 为 31 条（原 32 条中的 prh_migrator EXECUTE 已按授权改为真），
--     expected-true 为 16 条。
do $verify_acl$
declare
  chk     record;
  v_bad   text[] := array[]::text[];
  v_actual boolean;
  v_n     int := 0;
  v_false int := 0;
  v_element text;
begin
  for chk in
    select * from (values
      -- 主体,      对象种类,  对象,            权限,        期望
      ('anon',         'schema',   'auth',           'USAGE',    true),
      ('anon',         'schema',   'auth',           'CREATE',   false),
      ('anon',         'function', 'auth.uid()',     'EXECUTE',  true),
      ('anon',         'table',    'auth.users',     'SELECT',   false),
      ('anon',         'table',    'auth.users',     'INSERT',   false),
      ('anon',         'table',    'auth.users',     'UPDATE',   false),
      ('anon',         'table',    'auth.users',     'DELETE',   false),
      ('anon',         'table',    'auth.users',     'REFERENCES', false),
      ('anon',         'schema',   'public',         'CREATE',   false),

      ('authenticated','schema',   'auth',           'USAGE',    true),
      ('authenticated','schema',   'auth',           'CREATE',   false),
      ('authenticated','function', 'auth.uid()',     'EXECUTE',  true),
      ('authenticated','table',    'auth.users',     'SELECT',   false),
      ('authenticated','table',    'auth.users',     'INSERT',   false),
      ('authenticated','table',    'auth.users',     'UPDATE',   false),
      ('authenticated','table',    'auth.users',     'DELETE',   false),
      ('authenticated','schema',   'public',         'CREATE',   false),

      ('service_role', 'schema',   'auth',           'USAGE',    true),
      ('service_role', 'schema',   'auth',           'CREATE',   false),
      ('service_role', 'function', 'auth.uid()',     'EXECUTE',  true),
      ('service_role', 'table',    'auth.users',     'SELECT',   false),
      ('service_role', 'table',    'auth.users',     'INSERT',   false),
      ('service_role', 'schema',   'public',         'CREATE',   false),

      ('authenticator','schema',   'auth',           'USAGE',    false),
      ('authenticator','schema',   'auth',           'CREATE',   false),
      ('authenticator','function', 'auth.uid()',     'EXECUTE',  false),
      ('authenticator','table',    'auth.users',     'SELECT',   false),
      ('authenticator','schema',   'public',         'CREATE',   false),

      ('prh_migrator', 'schema',   'auth',           'USAGE',    true),
      ('prh_migrator', 'schema',   'auth',           'CREATE',   false),
      -- R6：本次授权后 prh_migrator 确实持有 auth.uid() 的 EXECUTE，故期望由假改为真。
      --     拒绝面由下面 authenticator 的 EXECUTE=false 继续守住（PUBLIC 若仍带
      --     隐式 EXECUTE，authenticator 会变真），另外再用一条 WITH GRANT OPTION
      --     正期望把"能自己用"与"能转授"分开断言。
      ('prh_migrator', 'function', 'auth.uid()',     'EXECUTE',  true),
      -- R6 新增 3 条：只有"普通权限"存在不够，grant option 必须单独断言。
      ('prh_migrator', 'table',    'auth.users',     'TRIGGER',  true),
      ('prh_migrator', 'schema',   'auth',           'USAGE WITH GRANT OPTION',      true),
      ('prh_migrator', 'function', 'auth.uid()',     'EXECUTE WITH GRANT OPTION',    true),
      ('prh_migrator', 'table',    'auth.users',     'REFERENCES', true),
      ('prh_migrator', 'table',    'auth.users',     'SELECT',   false),
      ('prh_migrator', 'table',    'auth.users',     'INSERT',   false),
      ('prh_migrator', 'table',    'auth.users',     'UPDATE',   false),
      ('prh_migrator', 'table',    'auth.users',     'DELETE',   false),
      ('prh_migrator', 'schema',   'public',         'USAGE',    true),
      ('prh_migrator', 'schema',   'public',         'CREATE',   true),
      -- R7 新增：public 的 CREATE 必须带 grant option（0005 要把它转授给 writer）。
      --             USAGE 不要求 grant option，故这里只断言 CREATE 一项。
      ('prh_migrator', 'schema',   'public',         'CREATE WITH GRANT OPTION', true)
    ) as t(role_name, kind, object_name, privilege, expected)
  loop
    v_n := v_n + 1;
    if chk.expected is false then v_false := v_false + 1; end if;
    v_actual := case chk.kind
                  when 'schema'   then pg_catalog.has_schema_privilege(chk.role_name, chk.object_name, chk.privilege)
                  when 'table'    then pg_catalog.has_table_privilege(chk.role_name, chk.object_name, chk.privilege)
                  when 'function' then pg_catalog.has_function_privilege(chk.role_name, chk.object_name, chk.privilege)
                end;

    if v_actual is distinct from chk.expected then
      v_bad := v_bad || pg_catalog.format('%s 在 %s 上的 %s：实际=%s，期望=%s',
                                          chk.role_name, chk.object_name, chk.privilege,
                                          v_actual, chk.expected);
    end if;
  end loop;

  -- 数据库级 CREATE：只有 prh_migrator 该有（0005 要建 prh_internal）
  v_n := v_n + 1;
  if not pg_catalog.has_database_privilege('prh_migrator', pg_catalog.current_database(), 'CREATE') then
    v_bad := v_bad || 'prh_migrator 在当前库上缺少 CREATE（0005 无法建 prh_internal）';
  end if;

  foreach v_element in array array['anon', 'authenticated', 'service_role', 'authenticator'] loop
    v_n := v_n + 1;
    v_false := v_false + 1;
    if pg_catalog.has_database_privilege(v_element, pg_catalog.current_database(), 'CREATE') then
      v_bad := v_bad || pg_catalog.format('%s 在当前库上有 CREATE（越权）', v_element);
    end if;
  end loop;

  if coalesce(pg_catalog.array_length(v_bad, 1), 0) > 0 then
    raise exception 'PRH bootstrap · 6.3 失败：ACL 与期望不符（% 处）',
                    coalesce(pg_catalog.array_length(v_bad, 1), 0)
      using errcode = 'PRH01',
            detail  = pg_catalog.array_to_string(v_bad, chr(10)),
            hint    = '含"必须为假"的权限；重复执行若累积了额外授权，会在这里暴露。';
  end if;

  raise notice 'PRH bootstrap · 6.3 ACL：% 条精确断言全部符合（其中 % 条为"必须为假"，含 PUBLIC 隐式授权）', v_n, v_false;
end
$verify_acl$;


-- 6.4 CREATEROLE 隐式成员关系——阶段识别 + 残值形状断言
--
--     实测事实（PG 17.12，R7 真实执行）：非 superuser 的 CREATEROLE 角色执行 CREATE ROLE 时，
--     PostgreSQL 会给创建者留下一条**隐式成员关系**：grantor=**bootstrap superuser**
--     （本环境为 postgres，即 pg_get_userbyid(10)），admin_option=true,
--     inherit_option=false, set_option=false。它满足 MEMBER、不满足 SET，所以 0005 的
--     `alter function ... owner to prh_resource_writer` 必须靠显式
--     `grant prh_resource_writer to prh_migrator with set true` 才能通过；而那条是**临时的**
--     ——0005 在属主转移之后立刻 revoke 掉它（源码 L264 授予 / L273 收回），因此 post-0005
--     的残值必然是 set_option=false，且只剩上面那条由 bootstrap superuser 授出的隐式 ADMIN。
--
--     §6.4 分两个维度判定，缺一不可：
--       A) 阶段声明：调用方必须显式给出 prh_phase=pre|post-0005|post-cleanup，再与观测状态
--          交叉验证；**没有 auto、没有默认值**——缺少声明或值非法一律 PRH03。
--          声明与观测不属于同一阶段同样 PRH03（阶段/环境不匹配）。
--          理由：`writer 存在但关系记录为 0` 既可能是"清理后"，也可能是"0005 没授成"，
--          自动推断会把后者记成通过；这条边界必须由调用方用声明钉死，脚本只做交叉验证。
--       B) 残值形状断言：关系存在时，admin_option / inherit_option / set_option 与 grantor
--          必须与"CREATEROLE 隐式 ADMIN + 0005 已收回临时 SET"这一模型一致。R6/R7 曾要求
--          此处 set=true、grantor=创建者，与 0005 的实际行为相反（也会与 0005 自己的注释
--          冲突），R8 按实测改正：grantor 是 bootstrap superuser，不是创建者；SET 已被收回。
--
--     三个时点的期望（S01 各跑一次，每次都带 -v prh_phase=…）：
--       pre           writer 不存在，迁移者无 MEMBER/SET
--       post-0005     恰好 1 条记录：admin=true（隐式 ADMIN 残留，**P3 清理对象**）、
--                     inherit=false、set=false、grantor=bootstrap superuser（postgres）、
--                     MEMBER=true、USAGE=false、SET=false；
--                     另断言 public.create_resource_v2(...) 存在、属主已转给
--                     prh_resource_writer、prosecdef=true —— 这是属主转移的**结果**，
--                     不用来证明"临时 SET 授权曾经发生"。
--       post-cleanup  记录为 0，且 MEMBER/SET 全为假（含间接链）
--
--     清理阶段的命令（由具备足够权限的管理员单独执行；本文件不执行、也不代劳）：
--         revoke prh_resource_writer from prh_migrator;     -- 整段回收（推荐）
--      只回收 ADMIN 而保留 SET 的形态不被接受为终态：若确需临时保留 SET，必须在场景报告里
--      写成显式例外，而不是让它悄悄留在集群上。
do $verify_createrole$
declare
  -- 没有默认值：未声明时保持 NULL，由下面的校验直接拒绝。
  v_declared text := nullif(pg_catalog.current_setting('prh.phase', true), '');
  v_writer   pg_catalog.regrole := pg_catalog.to_regrole('prh_resource_writer');
  v_rows     int := 0;
  v_admin    boolean;
  v_inherit  boolean;
  v_set      boolean;
  v_grantors text[];
  v_grantor  text;
  v_others   int := 0;
  v_can_mem  boolean;
  v_can_set  boolean;
  -- R8：属主转移结果断言用。签名以 text 保存、到 post-0005 分支内才解析，
  --     避免在 pre 时点（函数尚不存在）因 regprocedure 强转而抛 42883。
  v_fn_sig   constant text := 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)';
  v_fn       pg_catalog.regprocedure;
  v_owner    text;
  v_secdef   boolean;
  v_family   text;   -- pre / mid / post-cleanup：观测到的阶段族
  v_want     text;   -- 声明值映射到的阶段族
begin
  if v_declared is null then
    raise exception 'PRH bootstrap · 6.4 失败：缺少阶段声明 prh_phase'
      using errcode = 'PRH03',
            detail  = '本文件不做阶段自动推断（auto 已移除）：未声明时无法区分"清理后"与"0005 未授成"。',
            hint    = '显式传入三个值之一：psql -v prh_phase=pre|post-0005|post-cleanup；'
                      '非 psql 客户端执行 select set_config(''prh.phase'', ''pre'', true)。';
  end if;

  if v_declared not in ('pre', 'post-0005', 'post-cleanup') then
    raise exception 'PRH bootstrap · 6.4 失败：非法的阶段声明 prh_phase=%', v_declared
      using errcode = 'PRH03',
            hint    = '只接受 pre（迁移前）/ post-0005（0005 提交后）/ post-cleanup（管理员清理后），没有 auto。';
  end if;

  -- 任何时点都不允许迁移者借成员关系拿到接入层能力。
  if pg_catalog.pg_has_role('prh_migrator', 'authenticator', 'MEMBER') then
    raise exception 'PRH bootstrap · 6.4 失败：prh_migrator 是 authenticator 的成员'
      using errcode = 'PRH01';
  end if;

  -- ---- 观测 ----
  if v_writer is not null then
    select count(*),
           pg_catalog.bool_or(am.admin_option),
           pg_catalog.bool_or(am.inherit_option),
           pg_catalog.bool_or(am.set_option),
           pg_catalog.array_agg(pg_catalog.pg_get_userbyid(am.grantor)::text
                                order by pg_catalog.pg_get_userbyid(am.grantor)::text)
      into v_rows, v_admin, v_inherit, v_set, v_grantors
      from pg_catalog.pg_auth_members am
     where am.member = 'prh_migrator'::pg_catalog.regrole
       and am.roleid = v_writer;

    select count(*)
      into v_others
      from pg_catalog.pg_auth_members am
     where am.roleid = v_writer
       and am.member <> 'prh_migrator'::pg_catalog.regrole;
  end if;

  v_can_mem := case when v_writer is null then false
                    else pg_catalog.pg_has_role('prh_migrator', v_writer, 'MEMBER') end;
  v_can_set := case when v_writer is null then false
                    else pg_catalog.pg_has_role('prh_migrator', v_writer, 'SET') end;
  v_grantor := coalesce(pg_catalog.array_to_string(v_grantors, ','), '-');

  v_family := case
                when v_writer is null then 'pre'
                when v_rows >= 1     then 'mid'
                else                      'post-cleanup'
              end;

  v_want := case v_declared
              when 'pre'          then 'pre'
              when 'post-0005'    then 'mid'
              when 'post-cleanup' then 'post-cleanup'
            end;

  -- 声明与观测必须同族；三态全覆盖后再无"低置信度放行"的通道。
  if v_want is distinct from v_family then
    raise exception 'PRH bootstrap · 6.4 失败：阶段声明与观测状态不一致'
      using errcode = 'PRH03',
            detail  = pg_catalog.format(
                        '声明 prh_phase=%s（阶段族=%s），观测 阶段族=%s：writer 存在=%s，关系记录=%s，'
                        'set=%s，admin=%s，grantor=%s，MEMBER=%s，SET=%s',
                        v_declared, v_want, v_family, (v_writer is not null), v_rows,
                        v_set, v_admin, v_grantor, v_can_mem, v_can_set),
            hint    = '声明用于把"我以为在第几步"变成可证伪的断言；不一致说明调用顺序或清理步骤与预期不同。';
  end if;

  -- ---- 阶段族 pre：迁移前 ----
  if v_family = 'pre' then
    if v_can_mem or v_can_set then
      raise exception 'PRH bootstrap · 6.4 失败：writer 不存在，但 prh_migrator 仍具备其能力'
        using errcode = 'PRH01',
              detail  = pg_catalog.format('MEMBER=%s, SET=%s', v_can_mem, v_can_set);
    end if;

    raise notice 'PRH bootstrap · 6.4 时点=迁移前 phase=pre declared=% rows=0 member=f can_set=f 交叉验证=通过；'
                 '0005 之后须带 -v prh_phase=post-0005 复跑', v_declared;
    return;
  end if;

  -- ---- 阶段族 post-cleanup：管理员清理后（或 writer 由他人创建、迁移者从未持有关系）----
  if v_family = 'post-cleanup' then
    if v_can_mem or v_can_set then
      raise exception 'PRH bootstrap · 6.4 失败：成员关系记录已不存在，但 prh_migrator 仍具备 writer 的能力'
        using errcode = 'PRH01',
              detail  = pg_catalog.format('MEMBER=%s, SET=%s', v_can_mem, v_can_set),
              hint    = '能力只可能来自间接成员关系链（经其他角色传递），必须沿链回收，不能只看直接记录。';
    end if;

    raise notice 'PRH bootstrap · 6.4 时点=清理后 phase=post-cleanup declared=% rows=0 member=f can_set=f '
                 'writer_others=% 交叉验证=通过', v_declared, v_others;
    return;
  end if;

  -- ---- 阶段族 mid：0005 之后 ----
  if v_rows > 1 then
    raise exception 'PRH bootstrap · 6.4 失败：prh_migrator ← prh_resource_writer 存在 % 条成员关系记录', v_rows
      using errcode = 'PRH01',
            detail  = pg_catalog.format('grantor 列表：%s', v_grantor),
            hint    = 'GRANT 已存在的成员关系只会更新选项、不会新增记录；多条说明另有授权来源。';
  end if;

  -- 2a) 迁移所需能力：0005 临时取得 SET，完成属主转移后**立即收回**（源码 L264 / L273），
  --     所以 post-0005 的正确残值是 SET=false。R6/R7 曾要求此处为 true，与 0005 的实际
  --     行为相反，R8 按实测改正：残留 SET 才是异常（说明临时授权没被收回）。
  if coalesce(v_set, true) or coalesce(v_can_set, true) then
    raise exception 'PRH bootstrap · 6.4 失败：0005 之后仍残留 SET 能力（set_option=%，pg_has_role SET=%）',
                    v_set, v_can_set
      using errcode = 'PRH01',
            detail  = '0005 在设计上于 alter function … owner to 之后 revoke 掉临时成员关系，SET 不应残留。',
            hint    = '若 set_option=true，说明 0005 的临时 GRANT（L264）没有被它自己的 REVOKE（L273）'
                      '收回，或有人事后手工补授；两者都要在报告里说明，不能当作"迁移所需能力"放行。';
  end if;

  -- 2b) 隐式 ADMIN 残留：必须为真并留证——这正是 P3 清理阶段要回收的东西。
  if not coalesce(v_admin, false) then
    raise exception 'PRH bootstrap · 6.4 失败：成员关系缺少隐式 ADMIN 证据（admin_option=false）'
      using errcode = 'PRH01',
            hint    = 'PG16/17 由 CREATEROLE 角色创建角色时必然留下 admin_option=true；'
                      '若此处为 false，说明成员关系被部分改写。若这是"只回收 ADMIN"的清理结果，'
                      '请改为整段回收，让状态归入清理后时点。';
  end if;

  if v_inherit then
    raise exception 'PRH bootstrap · 6.4 失败：成员关系带 inherit_option=true'
      using errcode = 'PRH01',
            hint    = '隐式关系应为 inherit_option=false（可 ADMIN、不可继承），否则迁移者会隐式获得 writer 的全部权限。';
  end if;

  -- 2c) grantor 断言：CREATEROLE 的隐式 ADMIN 关系由 **bootstrap superuser** 授出，
  --     不是创建者 prh_migrator（R7 真实执行实测：grantor=postgres）。
  --     用 coalesce 包住 array_length：空数组/NULL 时它返回 NULL，而 NULL 参与 <> 比较
  --     结果也是 NULL，IF 会当成假，从而静默跳过这条断言。
  if coalesce(pg_catalog.array_length(v_grantors, 1), 0) <> 1
     or coalesce(v_grantors[1], '') <> pg_catalog.pg_get_userbyid(10) then
    raise exception 'PRH bootstrap · 6.4 失败：成员关系的 grantor 不是 bootstrap superuser'
      using errcode = 'PRH01',
            detail  = pg_catalog.format('grantor 列表：%s（记录数 %s）；bootstrap superuser = %s',
                                        v_grantor, v_rows, pg_catalog.pg_get_userbyid(10)),
            hint    = 'OID 10 = BOOTSTRAP_SUPERUSERID。CREATEROLE 的隐式 ADMIN 由 bootstrap '
                      'superuser 授出（不是创建者）；若 grantor 是别的角色，说明这条关系是人工 '
                      'GRANT 造出来的，不能当作 CREATEROLE 行为的证据。';
  end if;

  -- 2d) 属主转移的**结果**断言：0005 的 S4 把 create_resource_v2 转给 prh_resource_writer。
  --     这是"归属结果"，只说明 0005 走到了最后一步；它**不是**临时 SET 授权曾经发生过的
  --     直接证据（那一步的证据是 2a：迁移所需能力已被正确收回，且迁移无错提交）。
  v_fn := pg_catalog.to_regprocedure(v_fn_sig);
  if v_fn is null then
    raise exception 'PRH bootstrap · 6.4 失败：函数 % 不存在', v_fn_sig
      using errcode = 'PRH01',
            hint    = '0005 应在 S1 建立该 RPC；签名不符时这里不会做模糊匹配，宁可报错也不误选别的函数。';
  end if;

  select pg_catalog.pg_get_userbyid(p.proowner), p.prosecdef
    into v_owner, v_secdef
    from pg_catalog.pg_proc p
   where p.oid = v_fn;

  if v_owner is distinct from 'prh_resource_writer' then
    raise exception 'PRH bootstrap · 6.4 失败：% 的属主是 %，期望 prh_resource_writer', v_fn_sig, v_owner
      using errcode = 'PRH01',
            hint    = '0005 的 S4 在临时 SET 授权生效期间执行 alter function … owner to；'
                      '属主未转移说明该步未完成。';
  end if;

  if not coalesce(v_secdef, false) then
    raise exception 'PRH bootstrap · 6.4 失败：% 的 prosecdef=false，期望 true', v_fn_sig
      using errcode = 'PRH01',
            hint    = '0005 在同一块里 alter function … security definer / set search_path = ''''。';
  end if;

  raise notice 'PRH bootstrap · 6.4 时点=0005 之后 phase=post-0005 declared=% rows=% admin=% inherit=% set=% '
               'grantor=% member=% usage=false can_set=% fn_owner=% fn_secdef=% 交叉验证=通过；'
               '临时 SET 已被 0005 收回，残留 admin_option=true 属 P3 清理对象',
               v_declared, v_rows, v_admin, v_inherit, v_set, v_grantor, v_can_mem, v_can_set,
               v_owner, v_secdef;
end
$verify_createrole$;


-- 6.5 auth 侧
do $verify_auth$
begin
  if pg_catalog.to_regprocedure('auth.uid()') is null then
    raise exception 'PRH bootstrap · 6.5 失败：auth.uid() 不存在' using errcode = 'PRH01';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'auth' and c.relname = 'users' and c.relkind = 'r'
  ) then
    raise exception 'PRH bootstrap · 6.5 失败：auth.users 不存在' using errcode = 'PRH01';
  end if;

  raise notice 'PRH bootstrap · 6.5 auth：schema / auth.users / auth.uid() 就绪';
end
$verify_auth$;


commit;

-- -----------------------------------------------------------------------------
-- 交付摘要（写进执行日志，便于与场景报告对齐）
--   角色：anon, authenticated, service_role, authenticator, prh_migrator
--   基座：schema auth / table auth.users(id uuid pk, email text) / function auth.uid()
--   口令：本文件不设置；需要时由操作者用 psql 的 password 元命令注入，P2 收尾置 NULL
--   交给下一个阶段：migrations 0001→0005 以 prh_migrator 身份执行（S01），
--                    并在 0005 之后复跑 §6.2 / §6.3 / §6.4
-- -----------------------------------------------------------------------------
