-- 0003: 原子创建资源（含标签关联）
-- 由前端 services/resourcesService 调用，Security Invoker：仍受 RLS 与约束保护。

create or replace function public.create_resource(
  p_title text,
  p_url text,
  p_type text default 'article',
  p_description text default '',
  p_note text default '',
  p_category_id uuid default null,
  p_tags text[] default '{}'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_resource_id uuid;
  v_tag_raw text;
  v_tag_name text;
  v_tag_id uuid;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '42501';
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

  if exists (
    select 1
    from unnest(coalesce(p_tags, array[]::text[])) as t(value)
    where t.value is null
  ) then
    raise exception 'tag array cannot contain null' using errcode = '22023';
  end if;

  if coalesce(array_length(p_tags, 1), 0) > 20 then
    raise exception 'too many tags (max 20)' using errcode = '22023';
  end if;

  insert into public.resources (user_id, category_id, title, url, type, description, note)
  values (
    v_user,
    p_category_id,
    btrim(p_title),
    btrim(p_url),
    p_type::public.resource_type,
    coalesce(p_description, ''),
    coalesce(p_note, '')
  )
  returning id into v_resource_id;

  foreach v_tag_raw in array coalesce(p_tags, array[]::text[]) loop
    v_tag_name := left(btrim(v_tag_raw), 30);
    continue when v_tag_name = '';

    insert into public.tags (user_id, name)
    values (v_user, v_tag_name)
    on conflict (user_id, lower(btrim(name))) do nothing;

    select t.id into v_tag_id
    from public.tags t
    where t.user_id = v_user
      and lower(btrim(t.name)) = lower(v_tag_name);

    insert into public.resource_tags (resource_id, tag_id)
    values (v_resource_id, v_tag_id)
    on conflict (resource_id, tag_id) do nothing;
  end loop;

  return v_resource_id;
end;
$$;

comment on function public.create_resource(text, text, text, text, text, uuid, text[])
  is '创建资源并写入标签关联，返回资源 id。';

revoke all on function public.create_resource(text, text, text, text, text, uuid, text[])
  from public, anon;
grant execute on function public.create_resource(text, text, text, text, text, uuid, text[])
  to authenticated;