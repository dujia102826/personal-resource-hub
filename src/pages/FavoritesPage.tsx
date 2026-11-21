import { Plus, Star } from 'lucide-react'
import ResourceList from '../components/resources/ResourceList'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import PageHeader from '../components/ui/PageHeader'
import { sortByNewest } from '../lib/utils'
import type { Category, Resource } from '../types/resource'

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
  const favorites = sortByNewest(resources.filter((resource) => resource.favorite))

  return (
    <div>
      <PageHeader
        title="收藏夹"
        description={`已收藏 ${favorites.length} 条资源，取消收藏后会从列表移除。`}
        actions={
          <Button variant="secondary" onClick={onAddResource}>
            <Plus className="size-4" strokeWidth={2} />
            添加资源
          </Button>
        }
      />

      <div className="mt-5">
        <ResourceList
          resources={favorites}
          categories={categories}
          onOpen={onOpenResource}
          onToggleFavorite={onToggleFavorite}
          emptyState={
            <EmptyState
              icon={Star}
              title="收藏夹还是空的"
              description="在资源卡片上点击星标，就能把重要的资源收进这里。"
              action={
                <Button size="sm" onClick={onBrowseResources}>
                  去浏览资源
                </Button>
              }
            />
          }
        />
      </div>
    </div>
  )
}