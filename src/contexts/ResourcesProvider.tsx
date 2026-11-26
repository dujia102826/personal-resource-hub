import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { categories as demoCategories } from '../data/categories'
import { initialResources } from '../data/resources'
import {
  createCategory as createCategoryRecord,
  deleteCategory as deleteCategoryRecord,
  listCategories,
  updateCategory as updateCategoryRecord,
} from '../services/categoriesService'
import {
  createTag as createTagRecord,
  deleteTag as deleteTagRecord,
  listTags,
  renameTag as renameTagRecord,
} from '../services/tagsService'
import { MAX_RESOURCE_TAGS, getTagNameError } from '../lib/utils'
import { getErrorMessage, toDataServiceError } from '../services/errors'
import {
  createResource as createResourceRecord,
  deleteResource as deleteResourceRecord,
  listResources,
  setResourceFavorite,
  updateResource as updateResourceRecord,
} from '../services/resourcesService'
import type { Category, NewCategory, NewResource, Resource, Tag } from '../types/resource'
import {
  ResourcesContext,
  type AddResourceResult,
  type DataMode,
  type DataStatus,
  type ResourcesContextValue,
} from './resourcesContext'

function createId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `local-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

const demoTags: Tag[] = [...new Set(initialResources.flatMap((resource) => resource.tags))]
  .map((name, index) => ({ id: `demo-tag-${index}`, name }))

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
  const [tags, setTags] = useState<Tag[]>(mode === 'demo' ? demoTags : [])
  const [tagSyncError, setTagSyncError] = useState<string | null>(null)
  const [tagSyncRetrying, setTagSyncRetrying] = useState(false)
  const [status, setStatus] = useState<DataStatus>(mode === 'demo' ? 'ready' : 'loading')
  const [error, setError] = useState<string | null>(null)
  const favoritePending = useRef(new Set<string>())

  const fetchSupabaseData = useCallback(async () => {
    try {
      const [nextResources, nextCategories, nextTags] = await Promise.all([
        listResources(),
        listCategories(),
        listTags(),
      ])
      setResources(nextResources)
      setCategories(nextCategories)
      setTags(nextTags)
      setTagSyncError(null)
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
      setTags(demoTags)
      setTagSyncError(null)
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
    async (input: NewResource, requestId: string): Promise<AddResourceResult> => {
      if (input.tags.length > MAX_RESOURCE_TAGS) {
        throw new Error(`最多只能添加 ${MAX_RESOURCE_TAGS} 个标签`)
      }

      for (const tagName of input.tags) {
        const nameError = getTagNameError(tagName)
        if (nameError) throw new Error(nameError)
      }

      if (mode === 'demo') {
        const canonicalNames = new Map(tags.map((tag) => [tag.name.toLowerCase(), tag.name]))
        const seen = new Set<string>()
        const normalizedTags: string[] = []

        for (const rawName of input.tags) {
          const canonicalName = canonicalNames.get(rawName.toLowerCase()) ?? rawName.trim()
          const key = canonicalName.toLowerCase()
          if (seen.has(key)) continue
          seen.add(key)
          normalizedTags.push(canonicalName)
        }

        const resource: Resource = {
          ...input,
          tags: normalizedTags,
          id: createId(),
          createdAt: new Date().toISOString(),
          favorite: false,
        }
        setResources((prev) => [resource, ...prev])
        setTags((prev) => {
          const existing = new Set(prev.map((tag) => tag.name.toLowerCase()))
          const newTags = normalizedTags
            .filter((name) => !existing.has(name.toLowerCase()))
            .map((name) => ({ id: createId(), name }))
          return [...prev, ...newTags]
        })
        setTagSyncError(null)
        return { resource, tagsSynced: true }
      }

      const created = await createResourceRecord({ ...input, requestId })
      setResources((prev) => {
        const existing = prev.find((resource) => resource.id === created.id)
        if (existing) {
          return prev.map((resource) => (resource.id === created.id ? created : resource))
        }
        return [created, ...prev]
      })

      try {
        const nextTags = await listTags()
        setTags(nextTags)
        setTagSyncError(null)
        return { resource: created, tagsSynced: true }
      } catch (tagError) {
        // 资源已经保存成功，标签列表同步失败不能反过来判定创建失败。
        setTagSyncError(getErrorMessage(tagError, '标签列表刷新失败。'))
        return { resource: created, tagsSynced: false }
      }
    },
    [mode, tags],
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

  const reloadTags = useCallback(async () => {
    if (mode === 'demo') {
      setTagSyncError(null)
      return
    }

    setTagSyncRetrying(true)
    try {
      setTags(await listTags())
      setTagSyncError(null)
    } catch (reloadError) {
      setTagSyncError(getErrorMessage(reloadError, '标签列表刷新失败。'))
    } finally {
      setTagSyncRetrying(false)
    }
  }, [mode])

  const createTag = useCallback(
    async (name: string) => {
      const nameError = getTagNameError(name)
      if (nameError) throw new Error(nameError)

      const normalized = name.trim()

      if (mode === 'demo') {
        if (tags.some((tag) => tag.name.toLowerCase() === normalized.toLowerCase())) {
          throw new Error('已存在同名标签，请换一个名称。')
        }

        const tag: Tag = { id: createId(), name: normalized }
        setTags((prev) => [...prev, tag])
        return tag
      }

      const created = await createTagRecord(normalized)
      setTags((prev) => [...prev, created])
      return created
    },
    [mode, tags],
  )

  const renameTag = useCallback(
    async (id: string, name: string) => {
      const nameError = getTagNameError(name)
      if (nameError) throw new Error(nameError)

      const normalized = name.trim()

      const target = tags.find((tag) => tag.id === id)
      if (!target) throw new Error('标签不存在。')

      if (mode === 'demo') {
        if (
          tags.some(
            (tag) => tag.id !== id && tag.name.toLowerCase() === normalized.toLowerCase(),
          )
        ) {
          throw new Error('已存在同名标签，请换一个名称。')
        }

        const updated: Tag = { ...target, name: normalized }
        setTags((prev) => prev.map((tag) => (tag.id === id ? updated : tag)))
        setResources((prev) =>
          prev.map((resource) => ({
            ...resource,
            tags: resource.tags.map((tagName) =>
              tagName === target.name ? normalized : tagName,
            ),
          })),
        )
        return updated
      }

      const updated = await renameTagRecord(id, normalized)
      setTags((prev) => prev.map((tag) => (tag.id === id ? updated : tag)))
      setResources((prev) =>
        prev.map((resource) => ({
          ...resource,
          tags: resource.tags.map((tagName) =>
            tagName === target.name ? updated.name : tagName,
          ),
        })),
      )
      return updated
    },
    [mode, tags],
  )

  const deleteTag = useCallback(
    async (id: string) => {
      const target = tags.find((tag) => tag.id === id)
      if (!target) throw new Error('标签不存在。')

      if (mode === 'demo') {
        setTags((prev) => prev.filter((tag) => tag.id !== id))
        setResources((prev) =>
          prev.map((resource) => ({
            ...resource,
            tags: resource.tags.filter((name) => name !== target.name),
          })),
        )
        return
      }

      await deleteTagRecord(id)
      setTags((prev) => prev.filter((tag) => tag.id !== id))
      setResources((prev) =>
        prev.map((resource) => ({
          ...resource,
          tags: resource.tags.filter((name) => name !== target.name),
        })),
      )
    },
    [mode, tags],
  )

  const resetDemoData = useCallback(() => {
    if (mode !== 'demo') return
    setResources(initialResources)
    setCategories(demoCategories)
    setTags(demoTags)
    setTagSyncError(null)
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
      tags,
      tagSyncError,
      tagSyncRetrying,
      reloadTags,
      refresh: load,
      addResource,
      updateResource,
      deleteResource,
      toggleFavorite,
      createCategory,
      updateCategory,
      deleteCategory,
      createTag,
      renameTag,
      deleteTag,
      resetDemoData,
    }),
    [
      mode,
      status,
      error,
      resources,
      categories,
      tags,
      tagSyncError,
      tagSyncRetrying,
      reloadTags,
      load,
      addResource,
      updateResource,
      deleteResource,
      toggleFavorite,
      createCategory,
      updateCategory,
      deleteCategory,
      createTag,
      renameTag,
      deleteTag,
      resetDemoData,
    ],
  )

  return <ResourcesContext.Provider value={value}>{children}</ResourcesContext.Provider>
}