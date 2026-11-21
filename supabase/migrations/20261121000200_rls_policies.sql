-- 0002: RLS 与权限
-- 原则：
--   1. 六张表全部启用 RLS，默认拒绝。
--   2. 只授予 authenticated 角色必要的表权限，anon 不具备任何表权限。
--   3. 直接归属表以 user_id（profiles 为 id）判断；关联表通过双方父表归属判断。

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.resources enable row level security;
alter table public.tags enable row level security;
alter table public.resource_tags enable row level security;
alter table public.attachments enable row level security;

-- ---------------------------------------------------------------------------
-- profiles：由 auth.users 触发器创建；客户端只读自己的资料，且只能修改 display_name。
-- 不开放 INSERT / DELETE，避免伪造邮箱或删除 profile。
-- ---------------------------------------------------------------------------
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ---------------------------------------------------------------------------
-- categories
-- ---------------------------------------------------------------------------
create policy "categories_select_own"
  on public.categories for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "categories_insert_own"
  on public.categories for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "categories_update_own"
  on public.categories for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "categories_delete_own"
  on public.categories for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- resources
-- ---------------------------------------------------------------------------
create policy "resources_select_own"
  on public.resources for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "resources_insert_own"
  on public.resources for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "resources_update_own"
  on public.resources for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "resources_delete_own"
  on public.resources for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- tags
-- ---------------------------------------------------------------------------
create policy "tags_select_own"
  on public.tags for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "tags_insert_own"
  on public.tags for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "tags_update_own"
  on public.tags for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "tags_delete_own"
  on public.tags for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- resource_tags：资源与标签都必须属于当前用户
-- ---------------------------------------------------------------------------
create policy "resource_tags_select_own"
  on public.resource_tags for select
  to authenticated
  using (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.tags t
      where t.id = tag_id and t.user_id = (select auth.uid())
    )
  );

create policy "resource_tags_insert_own"
  on public.resource_tags for insert
  to authenticated
  with check (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.tags t
      where t.id = tag_id and t.user_id = (select auth.uid())
    )
  );

create policy "resource_tags_delete_own"
  on public.resource_tags for delete
  to authenticated
  using (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.tags t
      where t.id = tag_id and t.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- attachments：user_id 与所属资源都必须是本人
-- ---------------------------------------------------------------------------
create policy "attachments_select_own"
  on public.attachments for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  );

create policy "attachments_insert_own"
  on public.attachments for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  );

create policy "attachments_update_own"
  on public.attachments for update
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  );

create policy "attachments_delete_own"
  on public.attachments for delete
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- 表权限：anon 全部收回，authenticated 按需授予
-- ---------------------------------------------------------------------------
revoke all on public.profiles from anon, authenticated;
revoke all on public.categories from anon, authenticated;
revoke all on public.resources from anon, authenticated;
revoke all on public.tags from anon, authenticated;
revoke all on public.resource_tags from anon, authenticated;
revoke all on public.attachments from anon, authenticated;

-- profiles 由触发器创建；客户端只读，并且只能更新 display_name（email 不可改写）。
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.resources to authenticated;
grant select, insert, update, delete on public.tags to authenticated;
grant select, insert, update, delete on public.attachments to authenticated;

-- 关联表只允许读取、建立和删除关联，不允许直接 UPDATE。
grant select, insert, delete on public.resource_tags to authenticated;

revoke all on function public.set_updated_at() from public, anon;