import { useMemo, useState, type ReactNode } from 'react'
import { LayoutGrid, List, SlidersHorizontal, X } from 'lucide-react'
import ResourceFilterSheet, {
  type ResourceFilterValue,
} from '../components/resources/ResourceFilterSheet'
import ResourceList, { type ResourceLayout } from '../components/resources/ResourceList'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import { Select } from '../components/ui/Field'
import PageHeader from '../components/ui/PageHeader'
import SearchField from '../components/ui/SearchField'
import { resourceTypeOptions } from '../config/resourceTypes'
import { RESOURCE_TYPE_META } from '../config/resourceTypes'
import { cn, sortByNewest } from '../lib/utils'
import type { Category, Resource, ResourceType } from '../types/resource'

const SORT_OPTIONS = [
  { value: 'newest', label: '最新添加' },
  { value: 'oldest', label: '最早添加' },
  { value: 'title', label: '按标题' },
  { value: 'favorite', label: '收藏优先' },
] as const

type SortValue = (typeof SORT_OPTIONS)[number]['value']

interface ResourcesPageProps {
  resources: Resource[]
  categories: Category[]
  /** 从「分类」页点进来的初始分类 */
  initialCategoryId?: string
  onAdd?: () => void
  onOpenResource: (id: string) => void
  onToggleFavorite: (id: string) => void
}

/**
 * 3.2 资源页：顶部只放搜索 + 类型 + 排序 + 筛选入口，
 * 分类与标签收进筛选抽屉，主页面仅显示已生效的条件标签。
 */
export default function ResourcesPage({
  resources,
  categories,
  initialCategoryId,
  onAdd,
  onOpenResource,
  onToggleFavorite,
}: ResourcesPageProps) {
  const [query, setQuery] = useState('')
  const [type, setType] = useState<ResourceType | 'all'>('all')
  const [categoryId, setCategoryId] = useState<string | 'all'>(initialCategoryId ?? 'all')
  const [tag, setTag] = useState<string | null>(null)
  const [sort, setSort] = useState<SortValue>('newest')
  const [layout, setLayout] = useState<ResourceLayout>('list')
  const [sheetOpen, setSheetOpen] = useState(false)

  const tagOptions = useMemo(() => {
    const counter = new Map<string, number>()
    for (const resource of resources) {
      for (const name of resource.tags) {
        counter.set(name, (counter.get(name) ?? 0) + 1)
      }
    }
    return [...counter.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'))
  }, [resources])

  const keyword = query.trim().toLowerCase()

  const filteredResources = useMemo(() => {
    const matched = resources.filter((resource) => {
      if (type !== 'all' && resource.type !== type) return false
      if (categoryId === 'uncategorized' ? Boolean(resource.categoryId) :
          categoryId !== 'all' && resource.categoryId !== categoryId) return false
      if (tag && !resource.tags.some((name) => name === tag)) return false
      if (!keyword) return true
      return [resource.title, resource.description, resource.note, resource.url, ...resource.tags]
        .join(' ')
        .toLowerCase()
        .includes(keyword)
    })

    switch (sort) {
      case 'oldest':
        return [...matched].sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        )
      case 'title':
        return [...matched].sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'))
      case 'favorite':
        return [...matched].sort((a, b) => Number(b.favorite) - Number(a.favorite))
      default:
        return sortByNewest(matched)
    }
  }, [resources, type, categoryId, tag, keyword, sort])

  const activeCategory = categories.find((category) => category.id === categoryId)
  const drawerFilterCount = (categoryId !== 'all' ? 1 : 0) + (tag ? 1 : 0)
  const hasFilters = drawerFilterCount > 0 || type !== 'all' || keyword.length > 0
  const filterValue: ResourceFilterValue = { categoryId, tag }

  const clearAll = () => {
    setQuery('')
    setType('all')
    setCategoryId('all')
    setTag(null)
  }

  return (
    <div className="space-y-3">
      <PageHeader
        title="资源"
        subtitle={`${filteredResources.length} / ${resources.length} 条`}
        action={
          <div className="prh-segment" role="group" aria-label="列表展示方式">
            <LayoutButton
              active={layout === 'list'}
              label="列表视图"
              onClick={() => setLayout('list')}
            >
              <List className="size-4" strokeWidth={2} aria-hidden="true" />
            </LayoutButton>
            <LayoutButton
              active={layout === 'grid'}
              label="网格视图"
              onClick={() => setLayout('grid')}
            >
              <LayoutGrid className="size-4" strokeWidth={2} aria-hidden="true" />
            </LayoutButton>
          </div>
        }
      />

      <div className="space-y-2">
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="搜索标题、描述或标签"
          label="搜索资源"
        />
        <div className="flex items-center gap-2">
          <Select
            aria-label="按类型筛选"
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
            aria-label="排序方式"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortValue)}
            className="min-w-0 flex-1"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <button
            type="button"
            id="open-filter-sheet"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}
            className={cn(
              'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[10px] border px-3 text-[13px] font-medium transition-colors',
              drawerFilterCount > 0
                ? 'border-primary/40 bg-brand-soft text-accent'
                : 'border-line bg-surface text-fg hover:border-line-strong hover:bg-surface-muted',
            )}
          >
            <SlidersHorizontal className="size-4" strokeWidth={1.9} aria-hidden="true" />
            筛选
            {drawerFilterCount > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-[11px] leading-4 text-on-primary tabular-nums">
                {drawerFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {hasFilters && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="已选筛选条件">
          {activeCategory && (
            <ActiveChip onRemove={() => setCategoryId('all')}>分类：{activeCategory.name}</ActiveChip>
          )}
          {categoryId === 'uncategorized' && (
            <ActiveChip onRemove={() => setCategoryId('all')}>未分类</ActiveChip>
          )}
          {tag && <ActiveChip onRemove={() => setTag(null)}>标签：{tag}</ActiveChip>}
          {type !== 'all' && (
            <ActiveChip onRemove={() => setType('all')}>
              类型：{RESOURCE_TYPE_META[type].label}
            </ActiveChip>
          )}
          {keyword.length > 0 && <ActiveChip onRemove={() => setQuery('')}>关键词：{query}</ActiveChip>}
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex min-h-9 items-center rounded-[10px] px-2 text-[12px] font-medium text-muted transition-colors hover:bg-subtle hover:text-fg"
          >
            清除全部
          </button>
        </div>
      )}

      <ResourceList
        resources={filteredResources}
        categories={categories}
        onOpen={onOpenResource}
        onToggleFavorite={onToggleFavorite}
        layout={layout}
        emptyState={
          activeCategory && !keyword && type === 'all' && !tag &&
          !resources.some((resource) => resource.categoryId === activeCategory.id) ? (
            <EmptyState illustration="welcome" title="这个分类还没有资源"
              description="添加资源，把相关内容归到这里。"
              action={onAdd && <Button onClick={onAdd}>添加资源</Button>} />
          ) : hasFilters ? (
            <EmptyState
              illustration={keyword ? "search-empty" : undefined}
              title="没有符合条件的资源"
              description="试着放宽筛选条件，或清除全部条件重新查看。"
              action={
                <Button variant="secondary" size="sm" onClick={clearAll}>
                  清除全部条件
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="还没有资源"
              description="点右上角的加号，添加第一条资源。"
            />
          )
        }
      />

      {sheetOpen && (
        <ResourceFilterSheet
          categories={categories}
          tags={tagOptions}
          value={filterValue}
          onClose={() => setSheetOpen(false)}
          onApply={(next) => {
            setCategoryId(next.categoryId)
            setTag(next.tag)
            setSheetOpen(false)
          }}
          onReset={() => {
            setCategoryId('all')
            setTag(null)
            setSheetOpen(false)
          }}
        />
      )}
    </div>
  )
}

function LayoutButton({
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

function ActiveChip({ children, onRemove }: { children: ReactNode; onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label="移除该筛选条件"
      className="inline-flex min-h-11 items-center gap-1 rounded-[10px] border border-line bg-surface pr-2 pl-2.5 text-[12px] text-fg transition-colors hover:border-line-strong hover:bg-surface-muted"
    >
      {children}
      <X className="size-3.5 shrink-0 text-muted" strokeWidth={2} aria-hidden="true" />
    </button>
  )
}

