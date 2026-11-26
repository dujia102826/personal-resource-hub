import { ChevronRight, FolderOpen, Pencil, Plus, Tag as TagIcon, Trash2 } from 'lucide-react'
import Button from '../components/ui/Button'
import PageHeader from '../components/ui/PageHeader'
import { CATEGORY_ACCENTS } from '../config/categoryAccents'
import { cn } from '../lib/utils'
import type { Category, Resource, Tag } from '../types/resource'

interface CategoriesPageProps {
  categories: Category[]
  resources: Resource[]
  onOpenCategory: (categoryId: string) => void
  onNewCategory: () => void
  onEditCategory: (category: Category) => void
  onDeleteCategory: (category: Category) => void
  tags: Tag[]
  tagSyncError: string | null
  tagSyncRetrying: boolean
  onRetryTagSync: () => void
  onNewTag: () => void
  onRenameTag: (tag: Tag) => void
  onDeleteTag: (tag: Tag) => void
}

export default function CategoriesPage({
  categories,
  resources,
  onOpenCategory,
  onNewCategory,
  onEditCategory,
  onDeleteCategory,
  tags,
  tagSyncError,
  tagSyncRetrying,
  onRetryTagSync,
  onNewTag,
  onRenameTag,
  onDeleteTag,
}: CategoriesPageProps) {
  const uncategorized = resources.filter((resource) => !resource.categoryId).length

  return (
    <div>
      <PageHeader
        eyebrow="分类"
        title="分类与标签"
        description={`当前共 ${categories.length} 个分类、${tags.length} 个标签${uncategorized > 0 ? `，另有 ${uncategorized} 条未分类资源` : ''}。`}
        actions={
          <Button onClick={onNewCategory}>
            <Plus className="size-4" strokeWidth={2.2} />
            新建分类
          </Button>
        }
      />

      <section className="mt-5" aria-labelledby="categories-heading">
        <h2 id="categories-heading" className="sr-only">
          分类列表
        </h2>

        {categories.length === 0 ? (
          <div className="rounded-[14px] border border-dashed border-line bg-surface px-6 py-10 text-center">
            <p className="text-sm font-semibold text-fg">还没有分类</p>
            <p className="mt-1.5 text-xs text-muted">
              分类用来把资源分组，稍后可以随时调整。
            </p>
            <Button className="mt-4" size="sm" onClick={onNewCategory}>
              新建第一个分类
            </Button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {categories.map((category) => {
              const count = resources.filter((resource) => resource.categoryId === category.id).length
              const accent = CATEGORY_ACCENTS[category.accent]

              return (
                <article
                  key={category.id}
                  className="prh-card group flex h-full flex-col p-4 transition-colors hover:border-line-strong"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={cn('grid size-9 place-items-center rounded-xl', accent.surface)}
                    >
                      <FolderOpen className="size-4" strokeWidth={1.8} />
                    </span>

                    <div className="flex items-center gap-0.5">
                      <span className="mr-1 text-[11px] text-muted tabular-nums">
                        {count} 条资源
                      </span>
                      <button
                        type="button"
                        onClick={() => onEditCategory(category)}
                        aria-label={`编辑分类「${category.name}」`}
                        title="编辑分类"
                        className="grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-subtle hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <Pencil className="size-3.5" strokeWidth={1.8} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCategory(category)}
                        aria-label={`删除分类「${category.name}」`}
                        title="删除分类"
                        className="grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.8} />
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenCategory(category.id)}
                    className="mt-3 flex flex-1 flex-col rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <h3 className="text-sm font-semibold text-fg">{category.name}</h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">
                      {category.description || '暂无描述'}
                    </p>

                    <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[11px] font-medium text-accent">
                      查看资源
                      <ChevronRight className="size-3.5 transition group-hover:translate-x-0.5" />
                    </span>
                  </button>
                </article>
              )
            })}
          </div>
        )}

        <p className="mt-3 text-[11px] leading-5 text-muted">
          删除分类不会删除其中的资源；资源会保留并变为未分类。
        </p>
      </section>

      <section className="mt-8 border-t border-line pt-6" aria-labelledby="tags-heading">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h2 id="tags-heading" className="text-base font-semibold text-fg">
              标签
            </h2>
            <p className="mt-0.5 text-xs leading-5 text-muted">
              标签用于跨分类标记资源，删除标签不会删除资源。
            </p>
          </div>
          <Button variant="secondary" onClick={onNewTag}>
            <Plus className="size-4" strokeWidth={2.2} />
            新建标签
          </Button>
        </div>

        {tagSyncError && (
          <div className="mt-3 flex flex-col gap-2 rounded-xl border border-warn-line bg-warn-soft px-3 py-2.5 text-xs leading-5 text-warn sm:flex-row sm:items-center sm:justify-between">
            <p>标签列表可能不是最新：{tagSyncError}。资源数据不受影响，可以重新加载。</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={onRetryTagSync}
              disabled={tagSyncRetrying}
              className="shrink-0"
            >
              {tagSyncRetrying ? '加载中…' : '重新加载'}
            </Button>
          </div>
        )}

        {tags.length === 0 ? (
          <div className="mt-4 rounded-[14px] border border-dashed border-line bg-surface px-5 py-8 text-center">
            <p className="text-sm font-medium text-fg">还没有标签</p>
            <p className="mt-1 text-xs text-muted">可以新建标签，或在添加资源时直接输入。</p>
          </div>
        ) : (
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {tags.map((tag) => {
              const count = resources.filter((resource) => resource.tags.includes(tag.name)).length

              return (
                <article
                  key={tag.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-subtle text-muted">
                      <TagIcon className="size-3.5" strokeWidth={1.8} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-fg">#{tag.name}</p>
                      <p className="text-[11px] text-muted">{count} 条资源</p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => onRenameTag(tag)}
                      aria-label={`重命名标签「${tag.name}」`}
                      title="重命名标签"
                      className="grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-subtle hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <Pencil className="size-3.5" strokeWidth={1.8} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTag(tag)}
                      aria-label={`删除标签「${tag.name}」`}
                      title="删除标签"
                      className="grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.8} />
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}