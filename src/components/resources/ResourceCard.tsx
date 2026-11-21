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
    <article className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 hover:shadow-sm">
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => onOpen(resource.id)}
          className="min-w-0 flex-1 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <TypeBadge type={resource.type} />
            {category && (
              <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-slate-500">
                <span
                  aria-hidden="true"
                  className={cn('size-1.5 shrink-0 rounded-full', CATEGORY_ACCENTS[category.accent].dot)}
                />
                <span className="truncate">{category.name}</span>
              </span>
            )}
          </div>

          <h3 className="mt-2 truncate text-sm font-semibold text-slate-900">
            {resource.title}
          </h3>
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">
            {resource.description || '暂无描述'}
          </p>
        </button>

        <FavoriteButton
          active={resource.favorite}
          onToggle={() => onToggleFavorite(resource.id)}
        />
      </div>

      {visibleTags.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {visibleTags.map((tag) => (
            <li
              key={tag}
              className="rounded-md bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-500"
            >
              {tag}
            </li>
          ))}
          {hiddenTagCount > 0 && (
            <li className="rounded-md px-1.5 py-0.5 text-[11px] text-slate-400">
              +{hiddenTagCount}
            </li>
          )}
        </ul>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 pt-3 text-[11px] text-slate-400">
        <span className="inline-flex shrink-0 items-center gap-1">
          <Clock className="size-3" strokeWidth={1.8} />
          {formatDate(resource.createdAt)}
        </span>
        <span className="min-w-0 truncate text-right">{hostOf(resource.url)}</span>
      </div>
    </article>
  )
}