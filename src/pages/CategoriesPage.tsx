import { ChevronRight, FolderOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import Button from '../components/ui/Button'
import PageHeader from '../components/ui/PageHeader'
import { CATEGORY_ACCENTS } from '../config/categoryAccents'
import { cn } from '../lib/utils'
import type { Category, Resource } from '../types/resource'

interface CategoriesPageProps {
  categories: Category[]
  resources: Resource[]
  onOpenCategory: (categoryId: string) => void
  onNewCategory: () => void
  onEditCategory: (category: Category) => void
  onDeleteCategory: (category: Category) => void
}

export default function CategoriesPage({
  categories,
  resources,
  onOpenCategory,
  onNewCategory,
  onEditCategory,
  onDeleteCategory,
}: CategoriesPageProps) {
  return (
    <div>
      <PageHeader
        title="分类管理"
        description={`当前共 ${categories.length} 个分类，点击卡片可以查看该分类下的资源。`}
        actions={
          <Button onClick={onNewCategory}>
            <Plus className="size-4" strokeWidth={2} />
            新建分类
          </Button>
        }
      />

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {categories.map((category) => {
          const count = resources.filter((resource) => resource.categoryId === category.id).length
          const accent = CATEGORY_ACCENTS[category.accent]

          return (
            <article
              key={category.id}
              className="group flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 hover:shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <span className={cn('grid size-9 place-items-center rounded-lg', accent.surface)}>
                  <FolderOpen className="size-4" strokeWidth={1.8} />
                </span>

                <div className="flex items-center gap-1">
                  <span className="mr-1 text-xs text-slate-400 tabular-nums">{count} 条资源</span>
                  <button
                    type="button"
                    onClick={() => onEditCategory(category)}
                    aria-label={`编辑分类「${category.name}」`}
                    title="编辑分类"
                    className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none"
                  >
                    <Pencil className="size-3.5" strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCategory(category)}
                    aria-label={`删除分类「${category.name}」`}
                    title="删除分类"
                    className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus-visible:ring-2 focus-visible:ring-rose-600/20 focus-visible:outline-none"
                  >
                    <Trash2 className="size-3.5" strokeWidth={1.8} />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenCategory(category.id)}
                className="mt-3 flex flex-1 flex-col rounded-lg text-left focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none"
              >
                <h2 className="text-sm font-semibold text-slate-900">{category.name}</h2>
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">
                  {category.description}
                </p>

                <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-medium text-slate-600 transition group-hover:text-slate-900">
                  查看资源
                  <ChevronRight className="size-3.5 transition group-hover:translate-x-0.5" />
                </span>
              </button>
            </article>
          )
        })}
      </div>

      <p className="mt-4 text-xs leading-5 text-slate-400">
        删除分类不会删除其中的资源；资源会保留并变为未分类。
      </p>
    </div>
  )
}