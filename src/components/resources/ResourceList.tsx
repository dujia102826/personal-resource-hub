import type { ReactNode } from 'react'
import type { Category, Resource } from '../../types/resource'
import EmptyState from '../ui/EmptyState'
import ResourceCard from './ResourceCard'

interface ResourceListProps {
  resources: Resource[]
  categories: Category[]
  onOpen: (id: string) => void
  onToggleFavorite: (id: string) => void
  emptyState?: ReactNode
  columns?: 'two' | 'three'
}

export default function ResourceList({
  resources,
  categories,
  onOpen,
  onToggleFavorite,
  emptyState,
  columns = 'three',
}: ResourceListProps) {
  const categoryById = new Map(categories.map((category) => [category.id, category]))

  if (resources.length === 0) {
    return (
      <>
        {emptyState ?? (
          <EmptyState
            seal
            title="还没有资源"
            description="点击「添加资源」，把第一条链接收进来。"
          />
        )}
      </>
    )
  }

  return (
    <div
      className={
        columns === 'two'
          ? 'grid gap-3 sm:grid-cols-2'
          : 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3'
      }
    >
      {resources.map((resource) => (
        <ResourceCard
          key={resource.id}
          resource={resource}
          category={resource.categoryId ? categoryById.get(resource.categoryId) : undefined}
          onOpen={onOpen}
          onToggleFavorite={onToggleFavorite}
        />
      ))}
    </div>
  )
}