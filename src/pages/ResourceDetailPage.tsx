import { ArrowLeft, Clock, ExternalLink, Pencil, Star, Trash2 } from 'lucide-react'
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
        className="inline-flex items-center gap-1.5 rounded-lg py-1 text-sm text-slate-500 transition hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none"
      >
        <ArrowLeft className="size-4" strokeWidth={1.8} />
        返回
      </button>

      <article className="mt-3 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <TypeBadge type={resource.type} />
              {category && (
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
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
            <h1 className="mt-2 text-xl font-semibold tracking-tight break-words text-slate-900 sm:text-2xl">
              {resource.title}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => onToggleFavorite(resource.id)}
            aria-pressed={resource.favorite}
            aria-label={resource.favorite ? '取消收藏' : '加入收藏'}
            className={cn(
              'grid size-9 shrink-0 place-items-center rounded-lg transition focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none',
              resource.favorite
                ? 'text-amber-500 hover:bg-amber-50'
                : 'text-slate-300 hover:bg-slate-100 hover:text-slate-500',
            )}
          >
            <Star
              className="size-5"
              fill={resource.favorite ? 'currentColor' : 'none'}
              strokeWidth={1.8}
            />
          </button>
        </div>

        <p className="mt-3 text-sm leading-7 text-slate-600">
          {resource.description || '暂无描述'}
        </p>

        {resource.tags.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-1.5">
            {resource.tags.map((tag) => (
              <li
                key={tag}
                className="rounded-md bg-slate-50 px-2 py-0.5 text-xs text-slate-600"
              >
                {tag}
              </li>
            ))}
          </ul>
        )}

        <dl className="mt-5 grid gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-xs text-slate-400">添加时间</dt>
            <dd className="mt-0.5 inline-flex items-center gap-1 text-slate-700">
              <Clock className="size-3.5 text-slate-400" strokeWidth={1.8} />
              {formatDateLong(resource.createdAt)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-slate-400">来源</dt>
            <dd className="mt-0.5 truncate text-slate-700">{hostOf(resource.url)}</dd>
          </div>
        </dl>

        <div className="mt-4 rounded-lg bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-500">资源网址</p>
          <a
            href={resource.url}
            target="_blank"
            rel="noreferrer"
            className="mt-1 flex items-start gap-1 text-sm break-all text-indigo-600 hover:underline"
          >
            <span className="min-w-0">{resource.url}</span>
            <ExternalLink className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} />
          </a>
        </div>

        <section className="mt-4 rounded-lg border border-slate-100 p-3">
          <h2 className="text-xs font-medium text-slate-500">个人备注</h2>
          <p className="mt-1 text-sm leading-6 whitespace-pre-line text-slate-700">
            {resource.note || '暂无备注'}
          </p>
        </section>

        <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <a
            href={resource.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none"
          >
            <ExternalLink className="size-4" strokeWidth={1.8} />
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
            variant="secondary"
            className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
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