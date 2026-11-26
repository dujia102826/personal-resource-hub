import type { CreatedResourcePayload } from '../types/database'
import { isResourceType, type Resource } from '../types/resource'

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => isString(item))
}

/** Validates the RPC payload before mapping it to the UI Resource shape. */
export function mapCreatedResourcePayload(payload: unknown): Resource {
  if (!payload || typeof payload !== 'object') {
    throw new Error('资源创建返回结构无效。')
  }

  const value = payload as Partial<CreatedResourcePayload>
  if (
    !isString(value.id) ||
    value.id.length === 0 ||
    !isString(value.title) ||
    !isString(value.url) ||
    !isString(value.type) ||
    !isResourceType(value.type) ||
    !isString(value.description) ||
    !isString(value.note) ||
    !isStringArray(value.tags) ||
    !(value.category_id === null || isString(value.category_id)) ||
    !isString(value.user_id) ||
    !isString(value.created_at) ||
    !isString(value.updated_at) ||
    typeof value.is_favorite !== 'boolean'
  ) {
    throw new Error('资源创建返回结构无效。')
  }

  return {
    id: value.id,
    title: value.title,
    url: value.url,
    type: value.type,
    description: value.description,
    categoryId: value.category_id,
    tags: value.tags,
    note: value.note,
    createdAt: value.created_at,
    favorite: value.is_favorite,
  }
}
