import { ArrowLeft, CalendarDays, ExternalLink, Pencil, Star, Trash2 } from 'lucide-react'
import TypeBadge from '../components/resources/TypeBadge'
import Button from '../components/ui/Button'
import { CATEGORY_ACCENTS } from '../config/categoryAccents'
import { cn, formatDateLong, hostOf } from '../lib/utils'
import type { Category, Resource } from '../types/resource'

interface ResourceDetailPageProps {
  resource: Resource
  category?: Category
  onBack: () => void
  onEdit: (resource: Resource) => void
  onDelete: (resource: Resource) => void
  onToggleFavorite: (id: string) => void
}

export default function ResourceDetailPage({
  resource,
  category,
  onBack,
  onEdit,
  onDelete,
  onToggleFavorite,
}: ResourceDetailPageProps) {
  return (
    <div className="mx-auto max-w-3xl">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex h-11 items-center gap-1.5 rounded-[10px] px-2 text-sm text-muted transition-colors hover:bg-subtle hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <ArrowLeft className="size-4" strokeWidth={1.8} />
        返回
      </button>

      <article className="prh-panel mt-2 p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <TypeBadge type={resource.type} />
              {category && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-1.5 rounded-full',
                      CATEGORY_ACCENTS[category.accent].dot,
                    )}
                  />
                  {category.name}
                </span>
              )}
            </div>
            <h1 className="mt-2 text-xl font-semibold tracking-tight break-words text-fg sm:text-2xl">
              {resource.title}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => onToggleFavorite(resource.id)}
            aria-pressed={resource.favorite}
            aria-label={resource.favorite ? '取消收藏' : '加入收藏'}
            title={resource.favorite ? '取消收藏' : '加入收藏'}
            className={cn(
              'grid size-11 shrink-0 place-items-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              resource.favorite
                ? 'text-favorite-text hover:bg-favorite-soft'
                : 'text-muted hover:bg-subtle hover:text-fg',
            )}
          >
            <Star
              className="size-5"
              fill={resource.favorite ? 'currentColor' : 'none'}
              strokeWidth={1.8}
            />
          </button>
        </div>

        {/* 资源描述 */}
        <p className="mt-3 text-sm leading-7 text-muted">{resource.description || '暂无描述'}</p>

        {resource.tags.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-1.5">
            {resource.tags.map((tag) => (
              <li key={tag} className="rounded-md bg-subtle px-2 py-0.5 text-[11px] text-muted">
                {tag}
              </li>
            ))}
          </ul>
        )}

        <dl className="mt-5 grid gap-3 border-t border-line pt-4 text-sm sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-[11px] text-muted">添加时间</dt>
            <dd className="mt-0.5 inline-flex items-center gap-1 text-fg">
              <CalendarDays className="size-3.5 text-muted" strokeWidth={1.8} aria-hidden="true" />
              {formatDateLong(resource.createdAt)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[11px] text-muted">来源</dt>
            <dd className="mt-0.5 truncate text-fg">{hostOf(resource.url)}</dd>
          </div>
        </dl>

        <div className="mt-4 rounded-xl bg-subtle p-3">
          <p className="text-[11px] font-medium text-muted">资源网址</p>
          <a
            href={resource.url}
            target="_blank"
            rel="noreferrer"
            className="mt-1 flex items-start gap-1 text-sm break-all text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span className="min-w-0">{resource.url}</span>
            <ExternalLink className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          </a>
        </div>

        {/* 个人备注：与「资源描述」保持独立字段 */}
        <section className="mt-3 rounded-xl border border-line p-3.5" aria-labelledby="note-heading">
          <h2 id="note-heading" className="text-[11px] font-medium text-muted">
            个人备注
          </h2>
          <p className="mt-1 text-sm leading-6 whitespace-pre-line text-fg">
            {resource.note || '暂无备注'}
          </p>
        </section>

        <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <a
            href={resource.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ExternalLink className="size-4" strokeWidth={1.8} aria-hidden="true" />
            打开链接
          </a>
          <Button variant="secondary" onClick={() => onEdit(resource)}>
            <Pencil className="size-4" strokeWidth={1.8} />
            编辑
          </Button>
          <Button variant="secondary" onClick={() => onToggleFavorite(resource.id)}>
            <Star
              className="size-4"
              fill={resource.favorite ? 'currentColor' : 'none'}
              strokeWidth={1.8}
            />
            {resource.favorite ? '取消收藏' : '加入收藏'}
          </Button>
          <Button
            variant="ghost"
            className="text-danger hover:bg-danger-soft hover:text-danger"
            onClick={() => onDelete(resource)}
          >
            <Trash2 className="size-4" strokeWidth={1.8} />
            删除
          </Button>
        </div>
      </article>
    </div>
  )
}
