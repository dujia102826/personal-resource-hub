-- 0004: 资源创建幂等与完整返回
-- 目标：
--   1) create_resource_v2 直接返回完整资源 JSON，避免客户端二次 SELECT；
--   2) 使用客户端 request_id + 服务端 SHA-256 参数指纹实现幂等；
--   3) 保留旧 create_resource，便于过渡兼容。
-- sha256(bytea) 自 PostgreSQL 11 起可用；整套 migration 最低要求 PostgreSQL 16，
-- 其中 0001 的 ON DELETE SET NULL (category_id) 需要 PG15，0005 的角色成员关系
-- SET 选项需要 PG16。不依赖 pgcrypto。

-- ---------------------------------------------------------------------------
-- 幂等字段
-- ---------------------------------------------------------------------------
alter table public.resources
  add column request_id uuid,
  add column request_fingerprint text;

alter table public.resources
  add constraint resources_request_pair_check
  check ((request_id is null) = (request_fingerprint is null));

-- 普通唯一索引允许旧数据的多个 NULL；新 RPC 始终写入非空 request_id。
create unique index resources_user_request_unique
  on public.resources (user_id, request_id);

-- 防止普通更新修改幂等字段；request_id 只能由创建 RPC 写入。
create or replace function public.protect_resource_request_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.request_id is distinct from old.request_id
     or new.request_fingerprint is distinct from old.request_fingerprint then
    raise exception 'resource request identity is immutable'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger resources_request_identity_immutable
  before update on public.resources
  for each row execute function public.protect_resource_request_identity();

revoke all on function public.protect_resource_request_identity() from public, anon;

-- 阻止普通客户端在 INSERT 时伪造幂等字段；只有 create_resource_v2 会设置
-- 事务级 GUC。普通资源插入（request 字段为 NULL）仍然允许。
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

create trigger resources_request_insert_guard
  before insert on public.resources
  for each row execute function public.enforce_resource_request_insert();

revoke all on function public.enforce_resource_request_insert() from public, anon;

-- ---------------------------------------------------------------------------
-- SHA-256 helper：PostgreSQL 11+ 的 pg_catalog.sha256(bytea)；整套 migration 最低 PG16
-- ---------------------------------------------------------------------------
create or replace function public.sha256_hex(value text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(value, 'UTF8')),
    'hex'
  )
$$;

revoke all on function public.sha256_hex(text) from public, anon;
grant execute on function public.sha256_hex(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 新创建函数：返回完整资源 JSON
-- ---------------------------------------------------------------------------
create or replace function public.create_resource_v2(
  p_title text,
  p_url text,
  p_type text default 'article',
  p_description text default '',
  p_note text default '',
  p_category_id uuid default null,
  p_tags text[] default '{}',
  p_request_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_resource public.resources%rowtype;
  v_existing public.resources%rowtype;
  v_created boolean := false;
  v_tags text[] := array[]::text[];
  v_tag_keys text[] := array[]::text[];
  v_tag_raw text;
  v_tag_name text;
  v_tag_key text;
  v_tag_id uuid;
  v_canonical jsonb;
  v_fingerprint text;
  v_tag_payload jsonb;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if p_request_id is null then
    raise exception 'request_id is required' using errcode = '22023';
  end if;

  if p_type is null or p_type not in (
    'article', 'video', 'tool', 'course', 'document', 'website', 'podcast', 'image', 'other'
  ) then
    raise exception 'invalid resource type' using errcode = '22023';
  end if;

  if p_title is null or char_length(btrim(p_title)) not between 1 and 200 then
    raise exception 'invalid resource title' using errcode = '22023';
  end if;

  if p_url is null
     or p_url !~* '^https?://\S+$'
     or char_length(btrim(p_url)) > 2048 then
    raise exception 'invalid resource url' using errcode = '22023';
  end if;

  -- 标签先规范化、校验、去重；此时不写任何表。
  if exists (
    select 1
    from unnest(coalesce(p_tags, array[]::text[])) as t(value)
    where t.value is null
  ) then
    raise exception 'tag array cannot contain null' using errcode = '22023';
  end if;

  foreach v_tag_raw in array coalesce(p_tags, array[]::text[]) loop
    v_tag_name := btrim(v_tag_raw);
    continue when v_tag_name = '';

    if char_length(v_tag_name) > 30 then
      raise exception 'tag name too long' using errcode = '22023';
    end if;

    if v_tag_name ~ '[,，、\s]' then
      raise exception 'tag name contains forbidden delimiter' using errcode = '22023';
    end if;

    v_tag_key := lower(v_tag_name);
    continue when v_tag_key = any(v_tag_keys);

    v_tag_keys := array_append(v_tag_keys, v_tag_key);
    v_tags := array_append(v_tags, v_tag_name);
  end loop;

  if cardinality(v_tags) > 20 then
    raise exception 'too many tags (max 20)' using errcode = '22023';
  end if;

  -- 统一按规范化 key 的 C collation 排序，保证并发事务以相同顺序
  -- 取得 tags 唯一索引锁；显示名称仍保留首次出现的写法。
  v_tags := array(
    select tag_value
    from unnest(v_tags) as tag_value
    order by lower(tag_value) collate "C"
  );

  -- 服务端规范化 payload + 指纹；客户端不能提供 fingerprint。
  v_canonical := jsonb_build_object(
    'v', 1,
    'title', btrim(p_title),
    'url', btrim(p_url),
    'type', p_type,
    'description', coalesce(p_description, ''),
    'note', coalesce(p_note, ''),
    'category_id', p_category_id,
    'tags', (
      select coalesce(jsonb_agg(tag_key order by tag_key collate "C"), '[]'::jsonb)
      from (
        select distinct lower(tag) as tag_key
        from unnest(v_tags) as tag
      ) s
    )
  );

  v_fingerprint := public.sha256_hex(v_canonical::text);

  -- F2：先按当前用户 + request_id 查找已有记录。预查不是并发保护；
  -- 真正的并发仍依赖下面的唯一索引与 ON CONFLICT。
  select *
    into v_existing
  from public.resources
  where user_id = v_user
    and request_id = p_request_id;

  if v_existing.id is not null then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      raise exception 'request_id already used with different payload'
        using errcode = 'PT409';
    end if;

    v_resource := v_existing;
    v_created := false;
  else
    -- 标记本事务由 v2 创建，允许写入幂等字段；事务结束自动清除。
    perform set_config('app.resource_create_v2', 'on', true);

    insert into public.resources (
      user_id, category_id, title, url, type,
      description, note, request_id, request_fingerprint
    )
    values (
      v_user,
      p_category_id,
      btrim(p_title),
      btrim(p_url),
      p_type::public.resource_type,
      coalesce(p_description, ''),
      coalesce(p_note, ''),
      p_request_id,
      v_fingerprint
    )
    on conflict (user_id, request_id) do nothing
    returning * into v_resource;

    if v_resource.id is null then
      select *
        into v_existing
      from public.resources
      where user_id = v_user
        and request_id = p_request_id;

      if v_existing.id is null then
        raise exception 'idempotent resource could not be read'
          using errcode = 'P0001';
      end if;

      if v_existing.request_fingerprint is distinct from v_fingerprint then
        raise exception 'request_id already used with different payload'
          using errcode = 'PT409';
      end if;

      v_resource := v_existing;
      v_created := false;
    else
      v_created := true;
    end if;
  end if;

  -- 仅首次插入时写标签；幂等命中完全跳过标签写入。
  if v_created then
    foreach v_tag_name in array v_tags loop
      insert into public.tags (user_id, name)
      values (v_user, v_tag_name)
      on conflict (user_id, lower(btrim(name))) do nothing;

      select t.id
        into v_tag_id
      from public.tags t
      where t.user_id = v_user
        and lower(btrim(t.name)) = lower(v_tag_name);

      insert into public.resource_tags (resource_id, tag_id)
      values (v_resource.id, v_tag_id)
      on conflict (resource_id, tag_id) do nothing;
    end loop;
  end if;

  select coalesce(jsonb_agg(t.name order by lower(t.name) collate "C"), '[]'::jsonb)
    into v_tag_payload
  from public.resource_tags rt
  join public.tags t on t.id = rt.tag_id
  where rt.resource_id = v_resource.id;

  return jsonb_build_object(
    'id', v_resource.id,
    'user_id', v_resource.user_id,
    'type', v_resource.type,
    'title', v_resource.title,
    'url', v_resource.url,
    'description', v_resource.description,
    'note', v_resource.note,
    'is_favorite', v_resource.is_favorite,
    'category_id', v_resource.category_id,
    'created_at', v_resource.created_at,
    'updated_at', v_resource.updated_at,
    'tags', v_tag_payload
  );
end;
$$;

comment on function public.create_resource_v2(text, text, text, text, text, uuid, text[], uuid)
  is '创建资源并返回完整 JSON；request_id + 服务端 fingerprint 保证幂等。';

revoke all on function public.create_resource_v2(text, text, text, text, text, uuid, text[], uuid)
  from public, anon;
grant execute on function public.create_resource_v2(text, text, text, text, text, uuid, text[], uuid)
  to authenticated;
