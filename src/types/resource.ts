export const RESOURCE_TYPES = [
  'article',
  'video',
  'tool',
  'course',
  'document',
  'website',
  'podcast',
  'image',
  'other',
] as const

export type ResourceType = (typeof RESOURCE_TYPES)[number]

export const CATEGORY_ACCENT_VALUES = [
  'indigo',
  'emerald',
  'amber',
  'sky',
  'rose',
  'violet',
] as const

export type CategoryAccent = (typeof CATEGORY_ACCENT_VALUES)[number]

export interface Category {
  id: string
  name: string
  description: string
  accent: CategoryAccent
}

export interface Tag {
  id: string
  name: string
}

export interface Attachment {
  id: string
  resourceId: string
  fileName: string
  storagePath: string
  mimeType: string
  sizeBytes: number
  createdAt: string
}

export interface Resource {
  id: string
  title: string
  url: string
  type: ResourceType
  description: string
  categoryId: string | null
  tags: string[]
  note: string
  /** ISO 时间字符串 */
  createdAt: string
  favorite: boolean
}

/** 新建资源时由表单提供的字段 */
export type NewResource = Omit<Resource, 'id' | 'createdAt' | 'favorite'>

export interface NewCategory {
  name: string
  description: string
  accent: CategoryAccent
}

export function isCategoryAccent(value: string): value is CategoryAccent {
  return (CATEGORY_ACCENT_VALUES as readonly string[]).includes(value)
}

export function isResourceType(value: string): value is ResourceType {
  return (RESOURCE_TYPES as readonly string[]).includes(value)
}