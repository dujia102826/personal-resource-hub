import { createContext } from 'react'
import type { Category, NewCategory, NewResource, Resource } from '../types/resource'

export type DataMode = 'demo' | 'supabase'
export type DataStatus = 'loading' | 'ready' | 'error'

export interface ResourcesContextValue {
  mode: DataMode
  status: DataStatus
  error: string | null
  resources: Resource[]
  categories: Category[]
  refresh: () => Promise<void>
  addResource: (input: NewResource) => Promise<Resource>
  updateResource: (id: string, input: NewResource) => Promise<Resource>
  deleteResource: (id: string) => Promise<void>
  toggleFavorite: (id: string) => Promise<void>
  createCategory: (input: NewCategory) => Promise<Category>
  updateCategory: (id: string, input: NewCategory) => Promise<Category>
  deleteCategory: (id: string) => Promise<void>
  resetDemoData: () => void
}

export const ResourcesContext = createContext<ResourcesContextValue | null>(null)