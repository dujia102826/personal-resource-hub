import { useState } from 'react'
import { FolderTree, Library, Plus, Star } from 'lucide-react'
import ResourceList from '../components/resources/ResourceList'
import Button from '../components/ui/Button'
import StatCard from '../components/ui/StatCard'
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
  const [now] = useState(() => new Date())
  const today = new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(now)
  const recentResources = sortByNewest(resources).slice(0, 4)
  const favoriteCount = resources.filter((resource) => resource.favorite).length

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-indigo-50/50 p-5 sm:p-6">
        <p className="text-xs text-slate-500">{today}</p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
          {greetingFor(now.getHours())}，欢迎回来
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
          把看过、用过、想留住的链接放在同一处。当前使用演示数据，可以直接添加一条资源试试。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={onAddResource}>
            <Plus className="size-4" strokeWidth={2} />
            添加资源
          </Button>
          <Button variant="secondary" onClick={() => onNavigate('resources')}>
            浏览全部资源
          </Button>
        </div>
      </section>

      <section aria-label="数据概览" className="grid grid-cols-3 gap-2 sm:gap-3">
        <StatCard
          label="资源总数"
          value={resources.length}
          caption="已收录的全部资源"
          icon={Library}
          tone="indigo"
        />
        <StatCard
          label="分类数量"
          value={categories.length}
          caption="已建立的分类"
          icon={FolderTree}
          tone="slate"
        />
        <StatCard
          label="收藏数量"
          value={favoriteCount}
          caption="标记为收藏的资源"
          icon={Star}
          tone="amber"
        />
      </section>

      <section aria-labelledby="recent-heading">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 id="recent-heading" className="text-base font-semibold text-slate-900">
              最近添加
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">按添加时间倒序展示最近 4 条资源。</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => onNavigate('resources')}>
            查看全部
          </Button>
        </div>
        <ResourceList
          resources={recentResources}
          categories={categories}
          columns="two"
          onOpen={onOpenResource}
          onToggleFavorite={onToggleFavorite}
        />
      </section>
    </div>
  )
}