import { useMemo, useState, type ReactNode } from 'react'
import { LayoutGrid, List } from 'lucide-react'
import ResourceList, { type ResourceLayout } from '../components/resources/ResourceList'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import { Select } from '../components/ui/Field'
import PageHeader from '../components/ui/PageHeader'
import SearchField from '../components/ui/SearchField'
import { resourceTypeOptions } from '../config/resourceTypes'
import { cn, sortByNewest } from '../lib/utils'
import type { Category, Resource, ResourceType } from '../types/resource'

interface FavoritesPageProps {
  resources: Resource[]
  categories: Category[]
  onOpenResource: (id: string) => void
  onToggleFavorite: (id: string) => void
  onBrowseResources: () => void
}

/**
 * 3.2 收藏页：复用统一资源列表，去掉金色装饰边框与冗长文案，
 * 保留星标、搜索与筛选能力；添加入口只保留顶部加号。
 */
export default function FavoritesPage({
  resources,
  categories,
  onOpenResource,
  onToggleFavorite,
  onBrowseResources,
}: FavoritesPageProps) {
  const [query, setQuery] = useState('')
  const [type, setType] = useState<ResourceType | 'all'>('all')
  const [categoryId, setCategoryId] = useState<string>('all')
  const [layout, setLayout] = useState<ResourceLayout>('list')

  // 与资源页共享同一份 Provider 数据：取消收藏后立即从这里消失
  const favorites = useMemo(() => resources.filter((resource) => resource.favorite), [resources])

  const usedCategories = useMemo(
    () => categories.filter((category) => favorites.some((item) => item.categoryId === category.id)),
    [categories, favorites],
  )

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const matched = favorites.filter((resource) => {
      if (type !== 'all' && resource.type !== type) return false
      if (categoryId !== 'all' && resource.categoryId !== categoryId) return false
      if (!keyword) return true
      return [resource.title, resource.description, resource.note, resource.url, ...resource.tags]
        .join(' ')
        .toLowerCase()
        .includes(keyword)
    })
    return sortByNewest(matched)
  }, [favorites, query, type, categoryId])

  return (
    <div className="space-y-3">
      <PageHeader
        title="收藏"
        subtitle={`已收藏 ${favorites.length} 条`}
        action={
          favorites.length > 0 ? (
            <div className="prh-segment" role="group" aria-label="列表展示方式">
              <LayoutToggle
                active={layout === 'list'}
                label="列表视图"
                onClick={() => setLayout('list')}
              >
                <List className="size-4" strokeWidth={2} aria-hidden="true" />
              </LayoutToggle>
              <LayoutToggle
                active={layout === 'grid'}
                label="网格视图"
                onClick={() => setLayout('grid')}
              >
                <LayoutGrid className="size-4" strokeWidth={2} aria-hidden="true" />
              </LayoutToggle>
            </div>
          ) : undefined
        }
      />

      {favorites.length > 0 && (
        <div className="space-y-2">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder="在收藏中搜索"
            label="在收藏中搜索"
          />
          <div className="flex items-center gap-2">
            <Select
              aria-label="按类型筛选收藏"
              value={type}
              onChange={(event) => setType(event.target.value as ResourceType | 'all')}
              className="min-w-0 flex-1"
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
              className="min-w-0 flex-1"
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

      <ResourceList
        resources={filtered}
        categories={categories}
        onOpen={onOpenResource}
        onToggleFavorite={onToggleFavorite}
        layout={layout}
        emptyState={
          favorites.length === 0 ? (
            <EmptyState
              illustration="favorite"
              title="还没有收藏"
              description="在资源上点星标，需要时常看的内容就会集中到这里。"
              action={
                <Button variant="secondary" size="sm" onClick={onBrowseResources}>
                  浏览全部资源
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="没有符合条件的收藏"
              description="换一个关键词，或把筛选条件改回全部。"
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
  )
}

function LayoutToggle({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        'grid size-11 place-items-center rounded-[8px] transition-colors',
        active ? 'bg-surface text-accent shadow-sm' : 'text-muted hover:text-fg',
      )}
    >
      {children}
    </button>
  )
}