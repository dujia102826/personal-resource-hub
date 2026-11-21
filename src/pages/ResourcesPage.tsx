import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import ResourceList from '../components/resources/ResourceList'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import PageHeader from '../components/ui/PageHeader'
import SearchField from '../components/ui/SearchField'
import { Select } from '../components/ui/Field'
import { resourceTypeOptions } from '../config/resourceTypes'
import { cn, sortByNewest } from '../lib/utils'
import type { Category, Resource, ResourceType } from '../types/resource'

interface ResourcesPageProps {
  resources: Resource[]
  categories: Category[]
  initialCategoryId?: string
  onOpenResource: (id: string) => void
  onToggleFavorite: (id: string) => void
  onAddResource: () => void
}

export default function ResourcesPage({
  resources,
  categories,
  initialCategoryId,
  onOpenResource,
  onToggleFavorite,
  onAddResource,
}: ResourcesPageProps) {
  const [query, setQuery] = useState('')
  const [type, setType] = useState<ResourceType | 'all'>('all')
  const [categoryId, setCategoryId] = useState<string>(initialCategoryId ?? 'all')

  const filteredResources = useMemo(() => {
    const keyword = query.trim().toLowerCase()

    return sortByNewest(
      resources.filter((resource) => {
        if (categoryId !== 'all' && resource.categoryId !== categoryId) return false
        if (type !== 'all' && resource.type !== type) return false
        if (!keyword) return true

        return [resource.title, resource.description, resource.url, ...resource.tags]
          .join(' ')
          .toLowerCase()
          .includes(keyword)
      }),
    )
  }, [resources, query, type, categoryId])

  const hasFilters = query.trim() !== '' || type !== 'all' || categoryId !== 'all'

  const clearFilters = () => {
    setQuery('')
    setType('all')
    setCategoryId('all')
  }

  return (
    <div>
      <PageHeader
        title="全部资源"
        description={`共 ${resources.length} 条资源，可按标题、描述、标签或网址搜索。`}
        actions={
          <Button onClick={onAddResource}>
            <Plus className="size-4" strokeWidth={2} />
            添加资源
          </Button>
        }
      />

      <div className="mt-5 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder="搜索标题、标签或网址…"
            className="sm:max-w-sm"
          />
          <Select
            aria-label="按类型筛选"
            value={type}
            onChange={(event) => setType(event.target.value as ResourceType | 'all')}
            className="sm:w-32"
          >
            <option value="all">全部类型</option>
            {resourceTypeOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <FilterChip active={categoryId === 'all'} onClick={() => setCategoryId('all')}>
            全部分类
          </FilterChip>
          {categories.map((category) => (
            <FilterChip
              key={category.id}
              active={categoryId === category.id}
              onClick={() => setCategoryId(category.id)}
            >
              {category.name}
            </FilterChip>
          ))}
        </div>
      </div>

      <div className="mt-4 mb-3 flex items-center justify-between gap-3">
        <p className="text-xs text-slate-400">显示 {filteredResources.length} 条</p>
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs font-medium text-slate-500 transition hover:text-slate-900"
          >
            清除筛选
          </button>
        )}
      </div>

      <ResourceList
        resources={filteredResources}
        categories={categories}
        onOpen={onOpenResource}
        onToggleFavorite={onToggleFavorite}
        emptyState={
          <EmptyState
            title="没有找到匹配的资源"
            description="换个关键词，或者清除当前的筛选条件再试一次。"
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  清除筛选
                </Button>
              ) : (
                <Button size="sm" onClick={onAddResource}>
                  添加第一条资源
                </Button>
              )
            }
          />
        }
      />
    </div>
  )
}

interface FilterChipProps {
  active: boolean
  onClick: () => void
  children: string
}

function FilterChip({ active, onClick, children }: FilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'rounded-full border px-3 py-1 text-xs font-medium transition focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none',
        active
          ? 'border-slate-900 bg-slate-900 text-white'
          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
      )}
    >
      {children}
    </button>
  )
}