import { Clock } from 'lucide-react'
import { CATEGORY_ACCENTS } from '../../config/categoryAccents'
import { cn, formatDate, hostOf } from '../../lib/utils'
import type { Category, Resource } from '../../types/resource'
import FavoriteButton from './FavoriteButton'
import TypeBadge from './TypeBadge'

interface ResourceCardProps {
  resource: Resource
  category?: Category
  onOpen: (id: string) => void
  onToggleFavorite: (id: string) => void
}

export default function ResourceCard({
  resource,
  category,
  onOpen,
  onToggleFavorite,
}: ResourceCardProps) {
  const visibleTags = resource.tags.slice(0, 3)
  const hiddenTagCount = resource.tags.length - visibleTags.length

  return (
    <article
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-[14px] border bg-surface p-4 transition-colors',
        resource.favorite ? 'border-favorite-soft' : 'border-line',
        'hover:border-line-strong',
      )}
      style={{ boxShadow: 'var(--prh-shadow-card)' }}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-0 left-0 w-[3px]',
          resource.favorite ? 'bg-favorite/70' : 'bg-transparent',
        )}
      />

      <div className="flex items-start gap-1">
        <button
          type="button"
          onClick={() => onOpen(resource.id)}
          className="min-w-0 flex-1 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <TypeBadge type={resource.type} />
            {category && (
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted">
                <span
                  aria-hidden="true"
                  className={cn('size-1.5 shrink-0 rounded-full', CATEGORY_ACCENTS[category.accent].dot)}
                />
                <span className="truncate">{category.name}</span>
              </span>
            )}
          </div>

          <h3 className="mt-2.5 line-clamp-2 text-[15px] leading-6 font-semibold text-fg">
            {resource.title}
          </h3>
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">
            {resource.description || '暂无描述'}
          </p>
        </button>

        <FavoriteButton
          active={resource.favorite}
          onToggle={() => onToggleFavorite(resource.id)}
          className="-mt-2 -mr-2"
        />
      </div>

      {visibleTags.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {visibleTags.map((tag) => (
            <li key={tag} className="rounded-md bg-subtle px-1.5 py-0.5 text-[11px] text-muted">
              {tag}
            </li>
          ))}
          {hiddenTagCount > 0 && (
            <li className="rounded-md px-1.5 py-0.5 text-[11px] text-muted">+{hiddenTagCount}</li>
          )}
        </ul>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-3 text-[11px] text-muted">
        <span className="inline-flex shrink-0 items-center gap-1">
          <Clock className="size-3" strokeWidth={1.9} aria-hidden="true" />
          {formatDate(resource.createdAt)}
        </span>
        <span className="min-w-0 truncate text-right">{hostOf(resource.url)}</span>
      </div>
    </article>
  )
}