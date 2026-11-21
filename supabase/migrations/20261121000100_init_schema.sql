-- 0001: 基础表结构、约束与索引
-- 所有用户数据通过 user_id 关联 auth.users，由 RLS 保证隔离（见 0002）。
-- 注意：不需要 pgcrypto 扩展，gen_random_uuid() 自 PostgreSQL 13 起为内置函数。

-- ---------------------------------------------------------------------------
-- 资源类型：九种
-- ---------------------------------------------------------------------------
create type public.resource_type as enum (
  'article',
  'video',
  'tool',
  'course',
  'document',
  'website',
  'podcast',
  'image',
  'other'
);

-- ---------------------------------------------------------------------------
-- updated_at 触发器
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles：与 auth.users 一对一
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  email text,
  display_name text check (display_name is null or char_length(display_name) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is '用户资料，随 auth.users 创建，仅本人可读写。';

-- ---------------------------------------------------------------------------
-- categories：用户自定义分类
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  description text not null default '' check (char_length(description) <= 200),
  accent text not null default 'indigo'
    check (accent in ('indigo', 'emerald', 'amber', 'sky', 'rose', 'violet')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.categories is '用户自定义分类，名称在同一用户下不区分大小写唯一。';

-- 名称去除首尾空白后仍不区分大小写唯一，避免 "设计" 与 " 设计 " 并存。
create unique index categories_user_name_unique
  on public.categories (user_id, lower(btrim(name)));

create index categories_user_created_idx
  on public.categories (user_id, created_at);

-- 供 resources 的复合外键引用，保证资源与分类属于同一用户。
create unique index categories_id_user_unique
  on public.categories (id, user_id);

-- ---------------------------------------------------------------------------
-- resources：收藏的资源
-- ---------------------------------------------------------------------------
create table public.resources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  url text not null check (url ~* '^https?://\S+$' and char_length(url) <= 2048),
  type public.resource_type not null default 'article',
  description text not null default '' check (char_length(description) <= 2000),
  note text not null default '' check (char_length(note) <= 2000),
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 复合外键在数据库层强制分类与资源同属一人；删除分类只置空 category_id。
  constraint resources_category_owner_fk
    foreign key (category_id, user_id)
    references public.categories (id, user_id)
    on delete set null (category_id)
);

comment on table public.resources is '用户收藏的资源，删除分类时 category_id 置空而不是删除资源。';

create index resources_user_created_idx
  on public.resources (user_id, created_at desc);

create index resources_user_category_idx
  on public.resources (user_id, category_id);

create index resources_user_favorite_idx
  on public.resources (user_id)
  where is_favorite;

-- 分类必须属于同一用户，避免通过外键引用他人的分类。
create or replace function public.ensure_resource_category_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category_id is not null and not exists (
    select 1
    from public.categories c
    where c.id = new.category_id
      and c.user_id = new.user_id
  ) then
    raise exception 'category does not belong to the current user'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger resources_category_owner_check
  before insert or update of category_id, user_id on public.resources
  for each row execute function public.ensure_resource_category_owner();

-- ---------------------------------------------------------------------------
-- tags：用户标签
-- ---------------------------------------------------------------------------
create table public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.tags is '用户标签，同一用户下名称不区分大小写唯一。';

-- 与分类一致：去除首尾空白后仍不区分大小写唯一。
create unique index tags_user_name_unique
  on public.tags (user_id, lower(btrim(name)));

create index tags_user_created_idx
  on public.tags (user_id, created_at);

-- ---------------------------------------------------------------------------
-- resource_tags：资源与标签的多对多关系
-- 归属通过 resources.user_id 与 tags.user_id 共同判定，不额外冗余 user_id。
-- ---------------------------------------------------------------------------
create table public.resource_tags (
  resource_id uuid not null references public.resources (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (resource_id, tag_id)
);

comment on table public.resource_tags is '资源与标签的关联，双方必须属于同一用户。';

create index resource_tags_tag_idx
  on public.resource_tags (tag_id);

-- ---------------------------------------------------------------------------
-- attachments：资源附件元数据（Storage 上传在后续阶段实现）
-- ---------------------------------------------------------------------------
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  resource_id uuid not null references public.resources (id) on delete cascade,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  storage_path text not null check (char_length(storage_path) between 1 and 512),
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.attachments is '资源附件元数据，文件本体存放于 Supabase Storage（后续阶段）。';

create unique index attachments_user_storage_path_unique
  on public.attachments (user_id, storage_path);

create index attachments_resource_idx
  on public.attachments (resource_id);

create index attachments_user_created_idx
  on public.attachments (user_id, created_at desc);

-- 附件必须挂在当前用户自己的资源下。
create or replace function public.ensure_attachment_resource_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.resources r
    where r.id = new.resource_id
      and r.user_id = new.user_id
  ) then
    raise exception 'resource does not belong to the current user'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger attachments_resource_owner_check
  before insert or update of resource_id, user_id on public.attachments
  for each row execute function public.ensure_attachment_resource_owner();

-- 附件路径必须以当前用户 UUID 开头，禁止路径穿越；为后续 Storage bucket 策略预留约束。
create or replace function public.ensure_attachment_storage_path()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.storage_path is null
     or not starts_with(new.storage_path, new.user_id::text || '/')
     or position('..' in new.storage_path) > 0 then
    raise exception 'attachment storage path must be scoped to the current user'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger attachments_storage_path_check
  before insert or update of storage_path, user_id on public.attachments
  for each row execute function public.ensure_attachment_storage_path();

-- 关联表的双方必须属于同一用户，作为 RLS 之外的兜底。
create or replace function public.ensure_resource_tag_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  resource_owner uuid;
  tag_owner uuid;
begin
  select r.user_id into resource_owner from public.resources r where r.id = new.resource_id;
  select t.user_id into tag_owner from public.tags t where t.id = new.tag_id;

  if resource_owner is null or tag_owner is null or resource_owner <> tag_owner then
    raise exception 'resource and tag must belong to the same user'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger resource_tags_owner_check
  before insert or update on public.resource_tags
  for each row execute function public.ensure_resource_tag_owner();

-- ---------------------------------------------------------------------------
-- updated_at 触发器（所有表）
-- ---------------------------------------------------------------------------
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

create trigger resources_set_updated_at
  before update on public.resources
  for each row execute function public.set_updated_at();

create trigger tags_set_updated_at
  before update on public.tags
  for each row execute function public.set_updated_at();

create trigger resource_tags_set_updated_at
  before update on public.resource_tags
  for each row execute function public.set_updated_at();

create trigger attachments_set_updated_at
  before update on public.attachments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 新用户自动创建 profile
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

revoke all on function public.handle_new_user() from public, anon;
revoke all on function public.ensure_resource_category_owner() from public, anon;
revoke all on function public.ensure_attachment_resource_owner() from public, anon;
revoke all on function public.ensure_resource_tag_owner() from public, anon;
revoke all on function public.ensure_attachment_storage_path() from public, anon;