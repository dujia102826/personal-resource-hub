import { useMemo, useState } from 'react'
import { FolderTree, Library, Plus, Star, Tags, ArrowRight, Sparkles } from 'lucide-react'
import ResourceList from '../components/resources/ResourceList'
import Button from '../components/ui/Button'
import SearchField from '../components/ui/SearchField'
import StatCard from '../components/ui/StatCard'
import EmptyState from '../components/ui/EmptyState'
import { useResources } from '../hooks/useResources'
import { sortByNewest } from '../lib/utils'
import type { PageId } from '../types/navigation'
import type { Category, Resource } from '../types/resource'

interface DashboardPageProps {
  resources: Resource[]
  categories: Category[]
  onOpenResource: (id: string) => void
  onToggleFavorite: (id: string) => void
  onAddResource: () => void
  onNavigate: (page: PageId) => void
}

function greetingFor(hour: number) {
  if (hour < 6) return '夜深了'
  if (hour < 12) return '早上好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export default function DashboardPage({
  resources,
  categories,
  onOpenResource,
  onToggleFavorite,
  onAddResource,
  onNavigate,
}: DashboardPageProps) {
  const { mode } = useResources()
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
    if (!keyword) return base.slice(0, 4)
    return base
      .filter((resource) =>
        [resource.title, resource.description, resource.note, resource.url, ...resource.tags]
          .join(' ')
          .toLowerCase()
          .includes(keyword),
      )
      .slice(0, 6)
  }, [keyword, resources])

  const isEmpty = resources.length === 0

  return (
    <div className="space-y-6">
      <section className="prh-panel relative overflow-hidden p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="prh-grid-texture pointer-events-none absolute inset-y-0 right-0 w-1/2 opacity-50"
        />
        <div className="relative">
          <p className="text-[11px] font-medium tracking-[0.14em] text-accent uppercase">
            {today}
          </p>
          <h1 className="mt-2 text-xl font-semibold tracking-tight text-fg sm:text-2xl">
            {greetingFor(now.getHours())}，欢迎回到 PRH
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
            {mode === 'demo'
              ? '当前是演示模式：数据来自本地示例，未连接 Supabase。你可以直接添加一条资源体验完整流程。'
              : '已连接 Supabase。你的资源、分类与标签都保存在自己的账号下，只有你能看到。'}
          </p>

          <div className="mt-4">
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="搜索标题、描述、备注或标签…"
              label="在首页搜索资源"
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={onAddResource}>
              <Plus className="size-4" strokeWidth={2.2} />
              添加资源
            </Button>
            <Button variant="secondary" onClick={() => onNavigate('resources')}>
              浏览全部资源
            </Button>
            <Button variant="ghost" onClick={() => onNavigate('categories')}>
              管理分类与标签
            </Button>
          </div>
        </div>
      </section>

      <section aria-label="数据概览" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <StatCard
          label="资源"
          value={resources.length}
          caption="已收录的全部资源"
          icon={Library}
          tone="brand"
          onClick={() => onNavigate('resources')}
        />
        <StatCard
          label="分类"
          value={categories.length}
          caption="已建立的分类"
          icon={FolderTree}
          tone="neutral"
          onClick={() => onNavigate('categories')}
        />
        <StatCard
          label="收藏"
          value={favoriteCount}
          caption="标记为收藏的资源"
          icon={Star}
          tone="favorite"
          onClick={() => onNavigate('favorites')}
        />
        <StatCard
          label="标签"
          value={tagCount}
          caption="资源上使用到的标签"
          icon={Tags}
          tone="subtle"
          onClick={() => onNavigate('categories')}
        />
      </section>

      <section aria-labelledby="quick-heading">
        <h2 id="quick-heading" className="sr-only">
          快捷入口
        </h2>
        <div className="grid gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={onAddResource}
            className="prh-card flex min-h-[64px] items-center gap-3 px-4 py-3 text-left transition-colors hover:border-line-strong"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-accent">
              <Plus className="size-4" strokeWidth={2.2} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-fg">添加资源</span>
              <span className="block truncate text-[11px] text-muted">记录一条新的链接</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('favorites')}
            className="prh-card flex min-h-[64px] items-center gap-3 px-4 py-3 text-left transition-colors hover:border-line-strong"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-favorite-soft text-favorite-text">
              <Star className="size-4" strokeWidth={1.9} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-fg">我的收藏</span>
              <span className="block truncate text-[11px] text-muted">
                共 {favoriteCount} 条收藏
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('categories')}
            className="prh-card flex min-h-[64px] items-center gap-3 px-4 py-3 text-left transition-colors hover:border-line-strong"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-subtle text-fg">
              <Tags className="size-4" strokeWidth={1.9} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-fg">分类与标签</span>
              <span className="block truncate text-[11px] text-muted">
                {categories.length} 个分类 · {tagCount} 个标签
              </span>
            </span>
          </button>
        </div>
      </section>

      <section aria-labelledby="recent-heading">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 id="recent-heading" className="text-base font-semibold text-fg">
              {keyword ? '搜索结果' : '最近添加'}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {keyword
                ? `匹配「${query.trim()}」的资源，共展示前 ${matched.length} 条。`
                : '按添加时间倒序展示最近 4 条资源。'}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => onNavigate('resources')}>
            查看全部
            <ArrowRight className="size-3.5" strokeWidth={2} />
          </Button>
        </div>

        {isEmpty ? (
          <EmptyState
            seal
            title="从第一条资源开始"
            description="把想留住的链接放进来：标题、网址，其余信息可以之后再补。"
            action={
              <Button onClick={onAddResource}>
                <Plus className="size-4" strokeWidth={2.2} />
                添加第一条资源
              </Button>
            }
          />
        ) : matched.length === 0 ? (
          <EmptyState
            seal
            title="没有找到匹配的资源"
            description="试试更短的关键词，或清空搜索后浏览全部资源。"
            action={
              <Button variant="secondary" onClick={() => setQuery('')}>
                清空搜索
              </Button>
            }
          />
        ) : (
          <ResourceList
            resources={matched}
            categories={categories}
            columns="two"
            onOpen={onOpenResource}
            onToggleFavorite={onToggleFavorite}
          />
        )}
      </section>

      {!isEmpty && (
        <p className="flex items-center justify-center gap-1.5 pt-1 text-[11px] text-muted">
          <Sparkles className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          PRH 只做一件事：把你自己的资源收好。
        </p>
      )}
    </div>
  )
}