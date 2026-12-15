import { requireSupabase } from '../lib/supabase'
import type { Database, ResourceRow } from '../types/database'
import { isResourceType, type NewResource, type Resource, type ResourceType } from '../types/resource'
import { mapCreatedResourcePayload } from '../lib/createdResource'
import {
  DataServiceError,
  ResourceCreateAmbiguousError,
  isDefinitiveResourceCreateError,
  toDataServiceError,
} from './errors'

const RESOURCE_SELECT = `
  id,
  title,
  url,
  type,
  description,
  note,
  is_favorite,
  created_at,
  category_id,
  resource_tags ( tag_id, tags ( id, name ) )
`

type ResourceTagLink = {
  tag_id: string
  tags: { id: string; name: string } | null
}

type ResourceWithTags = ResourceRow & {
  resource_tags: ResourceTagLink[] | null
}

export interface ResourceUpdateInput {
  title?: string
  url?: string
  type?: ResourceType
  description?: string
  note?: string
  categoryId?: string | null
}

function mapResource(row: ResourceWithTags): Resource {
  const tags = (row.resource_tags ?? [])
    .map((link) => link.tags?.name)
    .filter((name): name is string => Boolean(name))

  return {
    id: row.id,
    title: row.title,
    url: row.url,
    type: isResourceType(row.type) ? row.type : 'other',
    description: row.description,
    categoryId: row.category_id,
    tags,
    note: row.note,
    createdAt: row.created_at,
    favorite: row.is_favorite,
  }
}

/** 当前登录用户的全部资源，按添加时间倒序。 */
export async function listResources(): Promise<Resource[]> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('resources')
    .select(RESOURCE_SELECT)
    .order('created_at', { ascending: false })

  if (error) throw toDataServiceError(error, '加载资源失败。')
  return ((data ?? []) as unknown as ResourceWithTags[]).map(mapResource)
}

export async function getResource(id: string): Promise<Resource | null> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('resources')
    .select(RESOURCE_SELECT)
    .eq('id', id)
    .maybeSingle()

  if (error) throw toDataServiceError(error, '加载资源详情失败。')
  return data ? mapResource(data as unknown as ResourceWithTags) : null
}

/** 通过 RPC 在一个事务里创建资源并关联标签。 */
export interface CreateResourceRequest extends NewResource {
  requestId: string
}


const LEGACY_UNCERTAIN = '旧版接口的保存结果尚未确认。请先到资源列表核对，避免重复创建。'

export function legacyCreateIsUnconfirmed(requestId: string | null): boolean {
  if (!requestId) return false
  try {
    return localStorage.getItem('prh:legacy-create:' + requestId) === 'sent'
  } catch {
    return false
  }
}

export async function createResource(input: CreateResourceRequest): Promise<Resource> {
  const client = requireSupabase()
  const key = 'prh:legacy-create:' + input.requestId
  let receipt: string | null
  try {
    receipt = localStorage.getItem(key)
  } catch {
    throw new DataServiceError('无法检查本地保存记录，请确认应用存储可用后再试。')
  }
  if (receipt === 'sent') throw new ResourceCreateAmbiguousError(LEGACY_UNCERTAIN)
  if (receipt) {
    const saved = await getResource(receipt).catch(() => null)
    if (saved) return saved
    throw new ResourceCreateAmbiguousError('资源已提交，但暂时无法读取详情。请先刷新资源列表。')
  }
  const args = {
    p_title: input.title,
    p_url: input.url,
    p_type: input.type,
    p_description: input.description,
    p_note: input.note,
    p_category_id: input.categoryId,
    p_tags: input.tags,
  }

  let response: Awaited<ReturnType<typeof client.rpc<'create_resource_v2'>>>
  try {
    response = await client.rpc('create_resource_v2', {
      ...args,
      p_request_id: input.requestId,
    })
  } catch {
    // 网络中断/超时：服务端可能已经提交，不能按确定失败处理。
    throw new ResourceCreateAmbiguousError()
  }

  if (response.status === 404 && response.error?.code === 'PGRST202') {
    try {
      // V2 did not execute. Mark the non-idempotent call before sending it.
      if (localStorage.getItem(key) !== null) throw new Error('Request already marked')
      localStorage.setItem(key, 'sent')
      if (localStorage.getItem(key) !== 'sent') throw new Error('Request marker unavailable')
    } catch {
      throw new ResourceCreateAmbiguousError(LEGACY_UNCERTAIN)
    }
    let legacy: Awaited<ReturnType<typeof client.rpc<'create_resource'>>>
    try {
      legacy = await client.rpc('create_resource', args)
    } catch {
      throw new ResourceCreateAmbiguousError(LEGACY_UNCERTAIN)
    }
    if (legacy.error && isDefinitiveResourceCreateError(legacy.error)) {
      try {
        localStorage.removeItem(key)
      } catch {
        throw new ResourceCreateAmbiguousError(LEGACY_UNCERTAIN)
      }
      throw toDataServiceError(legacy.error, '保存资源失败。')
    }
    if (legacy.error || typeof legacy.data !== 'string' || !legacy.data) {
      throw new ResourceCreateAmbiguousError(LEGACY_UNCERTAIN)
    }
    try {
      localStorage.setItem(key, legacy.data)
    } catch {
      // The preflight marker still protects this request.
    }
    const saved = await getResource(legacy.data).catch(() => null)
    if (saved) return saved
    throw new ResourceCreateAmbiguousError('资源已提交，但暂时无法读取详情。请先刷新资源列表。')
  }

  if (response.error) {
    const serviceError = toDataServiceError(response.error, '保存资源失败。')
    // 只有明确证明事务已失败的 SQLSTATE 才能释放 requestId；
    // PGRST、网关、网络和未知错误保守地保留 requestId。
    if (!isDefinitiveResourceCreateError(response.error)) {
      throw new ResourceCreateAmbiguousError(serviceError.message)
    }
    throw serviceError
  }

  if (!response.data) throw new ResourceCreateAmbiguousError()

  try {
    return mapCreatedResourcePayload(response.data)
  } catch {
    // RPC 已返回成功但没有可用的完整资源：保留 requestId，重试可幂等返回。
    throw new ResourceCreateAmbiguousError()
  }
}

export async function updateResource(
  id: string,
  input: ResourceUpdateInput,
): Promise<Resource> {
  const client = requireSupabase()
  const patch: Database['public']['Tables']['resources']['Update'] = {}

  if (input.title !== undefined) patch.title = input.title.trim()
  if (input.url !== undefined) patch.url = input.url.trim()
  if (input.type !== undefined) patch.type = input.type
  if (input.description !== undefined) patch.description = input.description
  if (input.note !== undefined) patch.note = input.note
  if (input.categoryId !== undefined) patch.category_id = input.categoryId

  const { data, error } = await client
    .from('resources')
    .update(patch)
    .eq('id', id)
    .select(RESOURCE_SELECT)
    .single()

  if (error) {
    if (error.code === 'PGRST116') {
      throw new DataServiceError('未找到资源，或没有权限更新。', error.code)
    }
    throw toDataServiceError(error, '更新资源失败。')
  }
  if (!data) throw new DataServiceError('更新资源失败：数据库未返回结果。')
  return mapResource(data as unknown as ResourceWithTags)
}

export async function setResourceFavorite(id: string, favorite: boolean): Promise<boolean> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('resources')
    .update({ is_favorite: favorite })
    .eq('id', id)
    .select('id, is_favorite')
    .single()

  if (error) {
    if (error.code === 'PGRST116') {
      throw new DataServiceError('未找到资源，或没有权限更新收藏状态。', error.code)
    }
    throw toDataServiceError(error, '更新收藏状态失败。')
  }

  if (!data) {
    throw new DataServiceError('更新收藏状态失败：数据库未返回结果。')
  }

  return data.is_favorite
}

export async function deleteResource(id: string): Promise<void> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('resources')
    .delete()
    .eq('id', id)
    .select('id')
    .single()

  if (error) {
    if (error.code === 'PGRST116') {
      throw new DataServiceError('资源不存在，或没有权限删除。', error.code)
    }
    throw toDataServiceError(error, '删除资源失败。')
  }
  if (!data) throw new DataServiceError('删除资源失败：数据库未返回被删除的行。')
}
