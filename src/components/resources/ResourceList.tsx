import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import type { Category, Resource } from '../../types/resource'
import ResourceCard from './ResourceCard'
import ResourceRow from './ResourceRow'

export type ResourceLayout = 'list' | 'grid'

interface ResourceListProps {
  resources: Resource[]
  categories: Category[]
  onOpen: (id: string) => void
  onToggleFavorite: (id: string) => void
  /** 3.2：默认紧凑列表，网格作为可选模式 */
  layout?: ResourceLayout
  /** 网格模式下的列数（桌面端） */
  columns?: 'two' | 'three'
  /** 列表为空时的替代内容 */
  emptyState?: ReactNode
  className?: string
}

/**
 * 3.2 统一资源列表组件：首页、资源页、收藏页共用。
 * list 模式是一体化紧凑列表（单容器 + 分隔线），grid 模式复用精简卡片。
 */
export default function ResourceList({
  resources,
  categories,
  onOpen,
  onToggleFavorite,
  layout = 'list',
  columns = 'three',
  emptyState,
  className,
}: ResourceListProps) {
  if (resources.length === 0) {
    return <>{emptyState ?? null}</>
  }

  if (layout === 'grid') {
    return (
      <div
        className={cn(
          'grid gap-2.5 sm:grid-cols-2',
          columns === 'three' && 'xl:grid-cols-3',
          className,
        )}
      >
        {resources.map((resource) => (
          <ResourceCard
            key={resource.id}
            resource={resource}
            category={categories.find((category) => category.id === resource.categoryId)}
            onOpen={onOpen}
            onToggleFavorite={onToggleFavorite}
          />
        ))}
      </div>
    )
  }

  return (
    <ul
      className={cn(
        'divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-surface',
        className,
      )}
    >
      {resources.map((resource) => (
        <ResourceRow
          key={resource.id}
          resource={resource}
          category={categories.find((category) => category.id === resource.categoryId)}
          onOpen={onOpen}
          onToggleFavorite={onToggleFavorite}
        />
      ))}
    </ul>
  )
}