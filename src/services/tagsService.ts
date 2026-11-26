import { requireSupabase } from '../lib/supabase'
import type { TagRow } from '../types/database'
import type { Tag } from '../types/resource'
import { DataServiceError, toDataServiceError } from './errors'

function mapTag(row: TagRow): Tag {
  return { id: row.id, name: row.name }
}

export async function listTags(): Promise<Tag[]> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('tags')
    .select('id, name')
    .order('name', { ascending: true })

  if (error) throw toDataServiceError(error, '加载标签失败。')
  return ((data ?? []) as TagRow[]).map(mapTag)
}

export async function createTag(name: string): Promise<Tag> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('tags')
    .insert({ name: name.trim() })
    .select('id, name')
    .single()

  if (error) throw toDataServiceError(error, '创建标签失败。')
  return mapTag(data as TagRow)
}

export async function renameTag(id: string, name: string): Promise<Tag> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('tags')
    .update({ name: name.trim() })
    .eq('id', id)
    .select('id, name')
    .single()

  if (error) {
    if (error.code === 'PGRST116') {
      throw new DataServiceError('标签不存在，或没有权限重命名。', error.code)
    }
    throw toDataServiceError(error, '更新标签失败。')
  }
  if (!data) throw new DataServiceError('更新标签失败：数据库未返回结果。')
  return mapTag(data as TagRow)
}

export async function deleteTag(id: string): Promise<void> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('tags')
    .delete()
    .eq('id', id)
    .select('id')
    .single()

  if (error) {
    if (error.code === 'PGRST116') {
      throw new DataServiceError('标签不存在，或没有权限删除。', error.code)
    }
    throw toDataServiceError(error, '删除标签失败。')
  }
  if (!data) throw new DataServiceError('删除标签失败：数据库未返回被删除的行。')
}