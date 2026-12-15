import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import ResourceList from '../components/resources/ResourceList'
import EmptyState from '../components/ui/EmptyState'
import SearchField from '../components/ui/SearchField'
import StatStrip from '../components/ui/StatStrip'
import { sortByNewest } from '../lib/utils'
import type { PageId } from '../types/navigation'
import type { Category, Resource } from '../types/resource'

interface DashboardPageProps {
  resources: Resource[]
  categories: Category[]
  onOpenResource: (id: string) => void
  onToggleFavorite: (id: string) => void
  onNavigate: (page: PageId) => void
  onOpenTags?: () => void
  totalTags?: number
}

function greetingFor(hour: number) {
  if (hour < 6) return '夜深了'
  if (hour < 12) return '早上好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

/**
 * 3.2 首页：去掉欢迎大卡片与网格底纹，
 * 只保留日期、问候、一句品牌文案、独立搜索框、一条统计带和最近添加列表。
 * 添加资源的入口只有顶部加号，首页不再重复放按钮。
 */
export default function DashboardPage({
  resources,
  categories,
  onOpenResource,
  onToggleFavorite,
  onNavigate,
  onOpenTags,
  totalTags,
}: DashboardPageProps) {
  const [now] = useState(() => new Date())
  const [query, setQuery] = useState('')

  const today = new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(now)

  // 统计全部取自 Provider 的真实数据
  const favoriteCount = resources.filter((resource) => resource.favorite).length
  const tagCount = useMemo(
    () => new Set(resources.flatMap((resource) => resource.tags.map((tag) => tag.toLowerCase()))).size,
    [resources],
  )

  const keyword = query.trim().toLowerCase()
  const matched = useMemo(() => {
    const base = sortByNewest(resources)
    if (!keyword) return base.slice(0, 5)
    return base
      .filter((resource) =>
        [resource.title, resource.description, resource.note, resource.url, ...resource.tags]
          .join(' ')
          .toLowerCase()
          .includes(keyword),
      )
      .slice(0, 20)
  }, [keyword, resources])

  const isEmpty = resources.length === 0
  const searching = keyword.length > 0

  return (
    <div className="space-y-4">
      <section>
        <p className="text-[12px] leading-4 font-medium tracking-wide text-muted">{today}</p>
        <h1 className="mt-1 text-2xl leading-8 font-semibold tracking-tight text-fg">
          {greetingFor(now.getHours())}，欢迎回到 PRH
        </h1>
        <p className="mt-1 text-[13px] leading-5 text-muted">
          搜索、整理和再次访问你的资源。
        </p>
      </section>

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="搜索资源"
        label="在首页搜索资源"
      />

      <StatStrip
        items={[
          {
            key: 'resources',
            label: '资源',
            value: resources.length,
            actionLabel: '查看全部资源',
            onClick: () => onNavigate('resources'),
          },
          {
            key: 'favorites',
            label: '收藏',
            value: favoriteCount,
            actionLabel: '查看收藏',
            onClick: () => onNavigate('favorites'),
          },
          {
            key: 'categories',
            label: '分类',
            value: categories.length,
            actionLabel: '查看分类与标签',
            onClick: () => onNavigate('categories'),
          },
          { key: 'tags', label: '标签', value: totalTags ?? tagCount, onClick: onOpenTags ?? (() => onNavigate('categories')) },
        ]}
      />

      <section aria-labelledby="recent-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id="recent-heading" className="text-[15px] leading-5 font-semibold text-fg">
            {searching ? `搜索结果 · ${matched.length}` : '最近添加'}
          </h2>
          {!searching && !isEmpty && (
            <button
              type="button"
              onClick={() => onNavigate('resources')}
              className="inline-flex min-h-11 items-center gap-0.5 rounded-[10px] px-1.5 text-[12px] font-medium text-accent transition-colors hover:bg-brand-soft"
            >
              全部
              <ChevronRight className="size-3.5" strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>

        <ResourceList
          resources={matched}
          categories={categories}
          onOpen={onOpenResource}
          onToggleFavorite={onToggleFavorite}
          layout="list"
          emptyState={
            searching ? (
              <EmptyState
                title="没有找到匹配的资源"
                description="换个更短的关键词，或清空搜索看看全部资源。"
              />
            ) : (
              <EmptyState
                title="还没有资源"
                description="点右上角的加号，添加第一条资源。"
              />
            )
          }
        />
      </section>
    </div>
  )
}
