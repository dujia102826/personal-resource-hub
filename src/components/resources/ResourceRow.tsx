import { CATEGORY_ACCENTS } from '../../config/categoryAccents'
import { RESOURCE_TYPE_META } from '../../config/resourceTypes'
import { cn, hostOf } from '../../lib/utils'
import type { Category, Resource } from '../../types/resource'
import FavoriteButton from './FavoriteButton'

interface ResourceRowProps {
  resource: Resource
  category?: Category
  onOpen: (id: string) => void
  onToggleFavorite: (id: string) => void
}

/**
 * 3.2 紧凑资源行（默认展示形态）：
 * 一行内解决「类型 + 标题 + 分类/站点」，只留标题、辅助信息与收藏星标。
 * 完整描述、备注、标签与时间都留在详情页，避免列表信息过载。
 */
export default function ResourceRow({
  resource,
  category,
  onOpen,
  onToggleFavorite,
}: ResourceRowProps) {
  const meta = RESOURCE_TYPE_META[resource.type]
  const Icon = meta.icon

  return (
    <li data-resource-id={resource.id} className="flex min-h-14 items-stretch">
      <button
        type="button"
        onClick={() => onOpen(resource.id)}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-l-[10px] px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      >
        <span
          aria-hidden="true"
          className={cn('grid size-9 shrink-0 place-items-center rounded-[10px]', meta.badgeClass)}
        >
          <Icon className="size-4" strokeWidth={1.8} />
        </span>

        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-[15px] leading-[22px] font-semibold text-fg">
            {resource.title}
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-muted">
            <span className="truncate">{resource.categoryId ? (category?.name ?? '未分类') : '未分类'}</span>
            <span aria-hidden="true" className="size-0.5 shrink-0 rounded-full bg-line-strong" />
            <span className="truncate">{hostOf(resource.url)}</span>
            {resource.tags.length > 0 && (
              <>
                <span aria-hidden="true" className="size-0.5 shrink-0 rounded-full bg-line-strong" />
                <span className="shrink-0">{resource.tags.length} 标签</span>
              </>
            )}
          </span>
        </span>

        {category && (
          <span
            aria-hidden="true"
            className={cn('size-1.5 shrink-0 rounded-full', CATEGORY_ACCENTS[category.accent].dot)}
          />
        )}
      </button>

      <FavoriteButton
        active={resource.favorite}
        onToggle={() => onToggleFavorite(resource.id)}
        className="self-center rounded-[10px]"
      />
    </li>
  )
}
