import { requireSupabase } from '../lib/supabase'
import type { CategoryRow } from '../types/database'
import { isCategoryAccent, type Category, type NewCategory } from '../types/resource'
import { toDataServiceError } from './errors'

function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    accent: isCategoryAccent(row.accent) ? row.accent : 'indigo',
  }
}

export async function listCategories(): Promise<Category[]> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('categories')
    .select('id, name, description, accent, created_at')
    .order('created_at', { ascending: true })

  if (error) throw toDataServiceError(error, '加载分类失败。')
  return ((data ?? []) as CategoryRow[]).map(mapCategory)
}

export async function createCategory(input: NewCategory): Promise<Category> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('categories')
    .insert({
      name: input.name.trim(),
      description: input.description.trim(),
      accent: input.accent,
    })
    .select('id, name, description, accent, created_at')
    .single()

  if (error) throw toDataServiceError(error, '创建分类失败。')
  return mapCategory(data as CategoryRow)
}

export async function updateCategory(
  id: string,
  input: Partial<NewCategory>,
): Promise<Category> {
  const client = requireSupabase()
  const patch: { name?: string; description?: string; accent?: NewCategory['accent'] } = {}

  if (input.name !== undefined) patch.name = input.name.trim()
  if (input.description !== undefined) patch.description = input.description.trim()
  if (input.accent !== undefined) patch.accent = input.accent

  const { data, error } = await client
    .from('categories')
    .update(patch)
    .eq('id', id)
    .select('id, name, description, accent, created_at')
    .single()

  if (error) throw toDataServiceError(error, '更新分类失败。')
  return mapCategory(data as CategoryRow)
}

export async function deleteCategory(id: string): Promise<void> {
  const client = requireSupabase()
  const { error } = await client.from('categories').delete().eq('id', id)
  if (error) throw toDataServiceError(error, '删除分类失败。')
}