import { useMemo, useState } from 'react'
import { Plus, Star } from 'lucide-react'
import ResourceList from '../components/resources/ResourceList'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import PageHeader from '../components/ui/PageHeader'
import SearchField from '../components/ui/SearchField'
import { Select } from '../components/ui/Field'
import { resourceTypeOptions } from '../config/resourceTypes'
import { cn } from '../lib/utils'
import type { Category, Resource, ResourceType } from '../types/resource'

interface FavoritesPageProps {
  resources: Resource[]
  categories: Category[]
  onOpenResource: (id: string) => void
  onToggleFavorite: (id: string) => void
  onAddResource: () => void
  onBrowseResources: () => void
}

export default function FavoritesPage({
  resources,
  categories,
  onOpenResource,
  onToggleFavorite,
  onAddResource,
  onBrowseResources,
}: FavoritesPageProps) {
  const [query, setQuery] = useState('')
  const [type, setType] = useState<ResourceType | 'all'>('all')
  const [categoryId, setCategoryId] = useState<string>('all')

  // 与资源页共享同一份 Provider 数据：取消收藏后立即从这里消失
  const favorites = useMemo(
    () => resources.filter((resource) => resource.favorite),
    [resources],
  )

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return favorites
      .filter((resource) => {
        if (type !== 'all' && resource.type !== type) return false
        if (categoryId !== 'all' && resource.categoryId !== categoryId) return false
        if (!keyword) return true
        return [resource.title, resource.description, resource.note, resource.url, ...resource.tags]
          .join(' ')
          .toLowerCase()
          .includes(keyword)
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }, [favorites, query, type, categoryId])

  const usedCategories = useMemo(
    () => categories.filter((category) => favorites.some((item) => item.categoryId === category.id)),
    [categories, favorites],
  )

  return (
    <div>
      <PageHeader
        eyebrow="收藏"
        title="我的收藏"
        description={`已收藏 ${favorites.length} 条资源，取消收藏后会立即从列表移除。`}
        actions={
          <Button variant="secondary" onClick={onAddResource}>
            <Plus className="size-4" strokeWidth={2.2} />
            添加资源
          </Button>
        }
      />

      {favorites.length > 0 && (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder="在收藏中搜索…"
            label="在收藏中搜索"
            className="sm:flex-1"
          />
          <div className="flex gap-2">
            <Select
              aria-label="按类型筛选收藏"
              value={type}
              onChange={(event) => setType(event.target.value as ResourceType | 'all')}
              className="flex-1 sm:w-32"
            >
              <option value="all">全部类型</option>
              {resourceTypeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Select
              aria-label="按分类筛选收藏"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="flex-1 sm:w-36"
            >
              <option value="all">全部分类</option>
              {usedCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}

      <div className={cn('mt-4', favorites.length > 0 && 'mt-3')}>
        <ResourceList
          resources={filtered}
          categories={categories}
          onOpen={onOpenResource}
          onToggleFavorite={onToggleFavorite}
          emptyState={
            favorites.length === 0 ? (
              <EmptyState
                seal
                title="收藏夹还是空的"
                description="在资源卡片上点击星标，就能把重要的资源收进这里。"
                action={
                  <Button size="sm" onClick={onBrowseResources}>
                    去浏览资源
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={Star}
                title="没有匹配的收藏"
                description="换个关键词或筛选条件再试一次。"
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQuery('')
                      setType('all')
                      setCategoryId('all')
                    }}
                  >
                    清除筛选
                  </Button>
                }
              />
            )
          }
        />
      </div>
    </div>
  )
}