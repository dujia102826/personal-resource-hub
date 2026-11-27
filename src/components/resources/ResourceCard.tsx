import { Clock } from 'lucide-react'
import { RESOURCE_TYPE_META } from '../../config/resourceTypes'
import { CATEGORY_ACCENTS } from '../../config/categoryAccents'
import { cn, formatDate, hostOf } from '../../lib/utils'
import type { Category, Resource } from '../../types/resource'
import FavoriteButton from './FavoriteButton'

interface ResourceCardProps {
  resource: Resource
  category?: Category
  onOpen: (id: string) => void
  onToggleFavorite: (id: string) => void
}

/**
 * 3.2 网格卡片（可选展示模式）：
 * 去掉收藏金色描边与左侧色条，只靠星标表达收藏状态；
 * 标签最多 2 个，描述一行，其余信息留给详情页。
 */
export default function ResourceCard({
  resource,
  category,
  onOpen,
  onToggleFavorite,
}: ResourceCardProps) {
  const meta = RESOURCE_TYPE_META[resource.type]
  const Icon = meta.icon
  const visibleTags = resource.tags.slice(0, 2)

  return (
    <article
      data-resource-id={resource.id}
      className="flex h-full flex-col rounded-[12px] border border-line bg-surface p-3.5 transition-colors hover:border-line-strong"
      style={{ boxShadow: 'var(--prh-shadow-card)' }}
    >
      <div className="flex items-start gap-1">
        <button
          type="button"
          onClick={() => onOpen(resource.id)}
          className="min-w-0 flex-1 rounded-[10px] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted">
            <span
              aria-hidden="true"
              className={cn('grid size-6 shrink-0 place-items-center rounded-md', meta.badgeClass)}
            >
              <Icon className="size-3.5" strokeWidth={1.8} />
            </span>
            <span className="shrink-0">{meta.label}</span>
            {category && (
              <>
                <span aria-hidden="true" className="size-0.5 shrink-0 rounded-full bg-line-strong" />
                <span className="flex min-w-0 items-center gap-1">
                  <span
                    aria-hidden="true"
                    className={cn('size-1.5 shrink-0 rounded-full', CATEGORY_ACCENTS[category.accent].dot)}
                  />
                  <span className="truncate">{category.name}</span>
                </span>
              </>
            )}
          </div>

          <h3 className="mt-2 line-clamp-2 text-[15px] leading-5 font-semibold text-fg">
            {resource.title}
          </h3>
          <p className="mt-1 line-clamp-1 text-[12px] leading-4 text-muted">
            {resource.description || hostOf(resource.url)}
          </p>
        </button>

        <FavoriteButton
          active={resource.favorite}
          onToggle={() => onToggleFavorite(resource.id)}
          className="-mt-1.5 -mr-1.5"
        />
      </div>

      {visibleTags.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-1">
          {visibleTags.map((tag) => (
            <li key={tag} className="rounded bg-subtle px-1.5 py-0.5 text-[11px] text-muted">
              {tag}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex items-center gap-1.5 pt-2.5 text-[11px] text-muted">
        <Clock className="size-3 shrink-0" strokeWidth={1.9} aria-hidden="true" />
        <span className="shrink-0 tabular-nums">{formatDate(resource.createdAt)}</span>
        <span aria-hidden="true" className="size-0.5 shrink-0 rounded-full bg-line-strong" />
        <span className="min-w-0 truncate">{hostOf(resource.url)}</span>
      </div>
    </article>
  )
}