import { createContext } from 'react'
import type { Category, NewCategory, NewResource, Resource, Tag } from '../types/resource'

export type DataMode = 'demo' | 'supabase'
export type DataStatus = 'loading' | 'ready' | 'error'

export interface AddResourceResult {
  resource: Resource
  tagsSynced: boolean
}

export interface ResourcesContextValue {
  mode: DataMode
  status: DataStatus
  error: string | null
  resources: Resource[]
  categories: Category[]
  tags: Tag[]
  tagSyncError: string | null
  tagSyncRetrying: boolean
  reloadTags: () => Promise<void>
  refresh: () => Promise<void>
  addResource: (input: NewResource, requestId: string) => Promise<AddResourceResult>
  updateResource: (id: string, input: NewResource) => Promise<Resource>
  deleteResource: (id: string) => Promise<void>
  toggleFavorite: (id: string) => Promise<void>
  createCategory: (input: NewCategory) => Promise<Category>
  updateCategory: (id: string, input: NewCategory) => Promise<Category>
  deleteCategory: (id: string) => Promise<void>
  createTag: (name: string) => Promise<Tag>
  renameTag: (id: string, name: string) => Promise<Tag>
  deleteTag: (id: string) => Promise<void>
  resetDemoData: () => void
}

export const ResourcesContext = createContext<ResourcesContextValue | null>(null)