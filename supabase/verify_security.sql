-- 阶段 2.6 安全加固验证脚本（只读）
-- 在 Supabase Dashboard → SQL Editor 或 psql 中执行；不会修改数据或结构。
-- 预期结果见每条查询后的注释。

-- 1) 六张表都已启用 RLS，期望 6 行且 relrowsecurity 全为 true
select c.relname, c.relrowsecurity
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relname in (
    'profiles', 'categories', 'resources', 'tags', 'resource_tags', 'attachments'
  )
order by c.relname;

-- 2) 策略总览，期望 21 条：profiles 2、categories 4、resources 4、tags 4、
--    resource_tags 3、attachments 4
select tablename, count(*) as policy_count
from pg_policies
where schemaname = 'public'
group by tablename
order by tablename;

select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
order by tablename, policyname;

-- 3) anon 不应有任何表权限；authenticated 只应拥有业务所需权限
select
  has_table_privilege('anon', 'public.resources', 'select') as anon_can_select_resources,
  has_table_privilege('anon', 'public.profiles', 'select') as anon_can_select_profiles,
  has_table_privilege('authenticated', 'public.resources', 'select') as auth_can_select_resources;

-- 4) profiles 的列权限：不能更新 email，但可以更新 display_name
select
  has_column_privilege('authenticated', 'public.profiles', 'email', 'update') as can_update_email,
  has_column_privilege('authenticated', 'public.profiles', 'display_name', 'update') as can_update_display_name,
  has_column_privilege('authenticated', 'public.profiles', 'id', 'update') as can_update_id;

-- 5) create_resource 必须是 security invoker，且 anon 不能执行
select
  p.proname,
  p.prosecdef as is_security_definer,
  p.proconfig as function_settings,
  pg_get_userbyid(p.proowner) as owner,
  has_function_privilege(
    'anon',
    'public.create_resource(text,text,text,text,text,uuid,text[])',
    'execute'
  ) as anon_can_execute
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname = 'create_resource';

-- 6) 注册触发器函数必须是 security definer，且 search_path 已清空
select
  p.proname,
  p.prosecdef as is_security_definer,
  p.proconfig as function_settings
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname = 'handle_new_user';

-- 7) 资源分类的复合外键与列级 SET NULL 行为
select
  conname,
  pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.resources'::regclass
  and contype = 'f';

-- 8) 附件路径约束触发器存在
select tgname, tgenabled
from pg_trigger
where tgrelid = 'public.attachments'::regclass
  and not tgisinternal
order by tgname;

-- 9) 关联表没有 UPDATE 策略（期望 0）
select count(*) as resource_tags_update_policies
from pg_policies
where schemaname = 'public'
  and tablename = 'resource_tags'
  and cmd = 'UPDATE';

-- 10) 可选：检查 authenticated / anon 是否拥有 public schema 的 CREATE 权限
select
  has_schema_privilege('anon', 'public', 'create') as anon_can_create_in_public,
  has_schema_privilege('authenticated', 'public', 'create') as auth_can_create_in_public;

-- 跨用户隔离无法用纯 SQL 单连接验证；部署后用两个真实账号分别执行
-- REST/客户端请求，确认 B 访问 A 的资源返回空数组或 42501。详见 README 第 6 节。