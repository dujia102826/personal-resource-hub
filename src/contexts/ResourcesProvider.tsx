import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { categories as demoCategories } from '../data/categories'
import { initialResources } from '../data/resources'
import {
  createCategory as createCategoryRecord,
  deleteCategory as deleteCategoryRecord,
  listCategories,
  updateCategory as updateCategoryRecord,
} from '../services/categoriesService'
import { getErrorMessage, toDataServiceError } from '../services/errors'
import {
  createResource as createResourceRecord,
  deleteResource as deleteResourceRecord,
  listResources,
  setResourceFavorite,
  updateResource as updateResourceRecord,
} from '../services/resourcesService'
import type { Category, NewCategory, NewResource, Resource } from '../types/resource'
import {
  ResourcesContext,
  type DataMode,
  type DataStatus,
  type ResourcesContextValue,
} from './resourcesContext'

function createId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `local-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

interface ResourcesProviderProps {
  mode: DataMode
  children: ReactNode
}

export default function ResourcesProvider({ mode, children }: ResourcesProviderProps) {
  const [resources, setResources] = useState<Resource[]>(
    mode === 'demo' ? initialResources : [],
  )
  const [categories, setCategories] = useState<Category[]>(
    mode === 'demo' ? demoCategories : [],
  )
  const [status, setStatus] = useState<DataStatus>(mode === 'demo' ? 'ready' : 'loading')
  const [error, setError] = useState<string | null>(null)
  const favoritePending = useRef(new Set<string>())

  const fetchSupabaseData = useCallback(async () => {
    try {
      const [nextResources, nextCategories] = await Promise.all([
        listResources(),
        listCategories(),
      ])
      setResources(nextResources)
      setCategories(nextCategories)
      setStatus('ready')
    } catch (loadError) {
      setError(getErrorMessage(loadError, '加载数据失败，请稍后重试。'))
      setStatus('error')
    }
  }, [])

  const load = useCallback(async () => {
    if (mode === 'demo') {
      setResources(initialResources)
      setCategories(demoCategories)
      setError(null)
      setStatus('ready')
      return
    }

    setStatus('loading')
    setError(null)
    await fetchSupabaseData()
  }, [mode, fetchSupabaseData])

  useEffect(() => {
    if (mode !== 'supabase') return
    // 首次进入需要从 Supabase 同步数据，属于外部系统同步。
    // oxlint-disable-next-line react/set-state-in-effect
    void fetchSupabaseData()
  }, [mode, fetchSupabaseData])

  const addResource = useCallback(
    async (input: NewResource) => {
      if (mode === 'demo') {
        const resource: Resource = {
          ...input,
          id: createId(),
          createdAt: new Date().toISOString(),
          favorite: false,
        }
        setResources((prev) => [resource, ...prev])
        return resource
      }

      const created = await createResourceRecord(input)
      setResources((prev) => [created, ...prev])
      return created
    },
    [mode],
  )

  const updateResource = useCallback(
    async (id: string, input: NewResource) => {
      if (mode === 'demo') {
        const target = resources.find((resource) => resource.id === id)
        if (!target) throw new Error('资源不存在。')

        const updated: Resource = {
          ...target,
          title: input.title,
          url: input.url,
          type: input.type,
          description: input.description,
          categoryId: input.categoryId,
          note: input.note,
        }
        setResources((prev) =>
          prev.map((resource) => (resource.id === id ? updated : resource)),
        )
        return updated
      }

      const updated = await updateResourceRecord(id, input)
      setResources((prev) =>
        prev.map((resource) => (resource.id === id ? updated : resource)),
      )
      return updated
    },
    [mode, resources],
  )

  const deleteResource = useCallback(
    async (id: string) => {
      if (mode === 'demo') {
        setResources((prev) => prev.filter((resource) => resource.id !== id))
        return
      }

      await deleteResourceRecord(id)
      setResources((prev) => prev.filter((resource) => resource.id !== id))
    },
    [mode],
  )

  const toggleFavorite = useCallback(
    async (id: string) => {
      if (favoritePending.current.has(id)) return

      const target = resources.find((resource) => resource.id === id)
      if (!target) return

      const nextFavorite = !target.favorite
      setResources((prev) =>
        prev.map((resource) =>
          resource.id === id ? { ...resource, favorite: nextFavorite } : resource,
        ),
      )

      if (mode === 'demo') return

      favoritePending.current.add(id)
      try {
        // 以数据库返回的 is_favorite 为准，同步最终状态，避免只改本地 UI。
        const persisted = await setResourceFavorite(id, nextFavorite)
        setResources((prev) =>
          prev.map((resource) =>
            resource.id === id ? { ...resource, favorite: persisted } : resource,
          ),
        )
      } catch (favoriteError) {
        setResources((prev) =>
          prev.map((resource) =>
            resource.id === id ? { ...resource, favorite: target.favorite } : resource,
          ),
        )
        throw toDataServiceError(favoriteError, '更新收藏状态失败，请稍后重试。')
      } finally {
        favoritePending.current.delete(id)
      }
    },
    [mode, resources],
  )

  const createCategory = useCallback(
    async (input: NewCategory) => {
      if (mode === 'demo') {
        const name = input.name.trim()
        if (categories.some((category) => category.name.toLowerCase() === name.toLowerCase())) {
          throw new Error('已存在同名分类，请换一个名称。')
        }

        const category: Category = {
          id: createId(),
          name,
          description: input.description.trim(),
          accent: input.accent,
        }
        setCategories((prev) => [...prev, category])
        return category
      }

      const created = await createCategoryRecord(input)
      setCategories((prev) => [...prev, created])
      return created
    },
    [mode, categories],
  )

  const updateCategory = useCallback(
    async (id: string, input: NewCategory) => {
      if (mode === 'demo') {
        const target = categories.find((category) => category.id === id)
        if (!target) throw new Error('分类不存在。')

        const name = input.name.trim()
        if (
          categories.some(
            (category) =>
              category.id !== id && category.name.toLowerCase() === name.toLowerCase(),
          )
        ) {
          throw new Error('已存在同名分类，请换一个名称。')
        }

        const updated: Category = {
          ...target,
          name,
          description: input.description.trim(),
          accent: input.accent,
        }
        setCategories((prev) =>
          prev.map((category) => (category.id === id ? updated : category)),
        )
        return updated
      }

      const updated = await updateCategoryRecord(id, input)
      setCategories((prev) =>
        prev.map((category) => (category.id === id ? updated : category)),
      )
      return updated
    },
    [mode, categories],
  )

  const deleteCategory = useCallback(
    async (id: string) => {
      if (mode === 'demo') {
        setCategories((prev) => prev.filter((category) => category.id !== id))
        setResources((prev) =>
          prev.map((resource) =>
            resource.categoryId === id ? { ...resource, categoryId: null } : resource,
          ),
        )
        return
      }

      await deleteCategoryRecord(id)
      setCategories((prev) => prev.filter((category) => category.id !== id))
      setResources((prev) =>
        prev.map((resource) =>
          resource.categoryId === id ? { ...resource, categoryId: null } : resource,
        ),
      )
    },
    [mode],
  )

  const resetDemoData = useCallback(() => {
    if (mode !== 'demo') return
    setResources(initialResources)
    setCategories(demoCategories)
    setError(null)
    setStatus('ready')
  }, [mode])

  const value = useMemo<ResourcesContextValue>(
    () => ({
      mode,
      status,
      error,
      resources,
      categories,
      refresh: load,
      addResource,
      updateResource,
      deleteResource,
      toggleFavorite,
      createCategory,
      updateCategory,
      deleteCategory,
      resetDemoData,
    }),
    [
      mode,
      status,
      error,
      resources,
      categories,
      load,
      addResource,
      updateResource,
      deleteResource,
      toggleFavorite,
      createCategory,
      updateCategory,
      deleteCategory,
      resetDemoData,
    ],
  )

  return <ResourcesContext.Provider value={value}>{children}</ResourcesContext.Provider>
}