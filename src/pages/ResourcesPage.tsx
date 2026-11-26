import { useMemo, useState } from 'react'
import { Plus, SlidersHorizontal, X } from 'lucide-react'
import ResourceList from '../components/resources/ResourceList'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import PageHeader from '../components/ui/PageHeader'
import SearchField from '../components/ui/SearchField'
import { Select } from '../components/ui/Field'
import { resourceTypeOptions } from '../config/resourceTypes'
import { cn } from '../lib/utils'
import type { Category, Resource, ResourceType } from '../types/resource'

type SortMode = 'newest' | 'oldest' | 'title' | 'favorite'

const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: 'newest', label: '最新添加' },
  { value: 'oldest', label: '最早添加' },
  { value: 'title', label: '按标题' },
  { value: 'favorite', label: '收藏优先' },
]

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
  const [tag, setTag] = useState<string>('all')
  const [sort, setSort] = useState<SortMode>('newest')

  // 标签候选来自真实资源数据，按使用频次排序
  const tagOptions = useMemo(() => {
    const counter = new Map<string, number>()
    for (const resource of resources) {
      for (const name of resource.tags) counter.set(name, (counter.get(name) ?? 0) + 1)
    }
    return [...counter.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [resources])

  const filteredResources = useMemo(() => {
    const keyword = query.trim().toLowerCase()

    const matched = resources.filter((resource) => {
      if (categoryId !== 'all' && resource.categoryId !== categoryId) return false
      if (type !== 'all' && resource.type !== type) return false
      if (tag !== 'all' && !resource.tags.includes(tag)) return false
      if (!keyword) return true

      return [resource.title, resource.description, resource.note, resource.url, ...resource.tags]
        .join(' ')
        .toLowerCase()
        .includes(keyword)
    })

    const byNewest = (a: Resource, b: Resource) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()

    switch (sort) {
      case 'oldest':
        return [...matched].sort((a, b) => byNewest(b, a))
      case 'title':
        return [...matched].sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'))
      case 'favorite':
        return [...matched].sort(
          (a, b) => Number(b.favorite) - Number(a.favorite) || byNewest(a, b),
        )
      default:
        return [...matched].sort(byNewest)
    }
  }, [resources, query, type, categoryId, tag, sort])

  const hasFilters = query.trim() !== '' || type !== 'all' || categoryId !== 'all' || tag !== 'all'

  const clearFilters = () => {
    setQuery('')
    setType('all')
    setCategoryId('all')
    setTag('all')
  }

  return (
    <div>
      <PageHeader
        eyebrow="资源"
        title="全部资源"
        description={`共 ${resources.length} 条资源，可按标题、描述、备注、标签或网址搜索。`}
        actions={
          <Button onClick={onAddResource}>
            <Plus className="size-4" strokeWidth={2.2} />
            添加资源
          </Button>
        }
      />

      <div className="prh-card mt-5 p-3.5 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder="搜索标题、标签或网址…"
            className="sm:flex-1"
          />
          <div className="flex gap-2">
            <Select
              aria-label="按类型筛选"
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
              aria-label="排序方式"
              value={sort}
              onChange={(event) => setSort(event.target.value as SortMode)}
              className="flex-1 sm:w-32"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-2">
          <SlidersHorizontal
            className="mt-2 size-3.5 shrink-0 text-muted"
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <div className="flex min-w-0 flex-wrap gap-1.5">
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

        {tagOptions.length > 0 && (
          <div className="mt-2.5 flex min-w-0 flex-wrap gap-1.5 pl-[22px]">
            <FilterChip active={tag === 'all'} onClick={() => setTag('all')}>
              全部标签
            </FilterChip>
            {tagOptions.slice(0, 12).map(([name, count]) => (
              <FilterChip key={name} active={tag === name} onClick={() => setTag(name)}>
                {`${name} · ${count}`}
              </FilterChip>
            ))}
          </div>
        )}
      </div>

      <div className="mt-3 mb-3 flex items-center justify-between gap-3">
        <p className="text-xs text-muted" aria-live="polite">
          显示 {filteredResources.length} / {resources.length} 条
        </p>
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-subtle hover:text-fg"
          >
            <X className="size-3" strokeWidth={2} />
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
            seal
            title={resources.length === 0 ? '还没有资源' : '没有找到匹配的资源'}
            description={
              resources.length === 0
                ? '先添加第一条资源，之后就能在这里按分类、标签和关键词筛选。'
                : '换个关键词，或者清除当前的筛选条件再试一次。'
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  清除筛选
                </Button>
              ) : (
                <Button size="sm" onClick={onAddResource}>
                  添加资源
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
        'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        active
          ? 'border-primary bg-primary text-white'
          : 'border-line bg-surface text-muted hover:border-line-strong hover:text-fg',
      )}
    >
      {children}
    </button>
  )
}