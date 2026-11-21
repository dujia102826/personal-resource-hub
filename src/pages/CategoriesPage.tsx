import { ChevronRight, FolderOpen, Plus } from 'lucide-react'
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
}

export default function CategoriesPage({
  categories,
  resources,
  onOpenCategory,
  onNewCategory,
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
            <button
              key={category.id}
              type="button"
              onClick={() => onOpenCategory(category.id)}
              className="group flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-slate-300 hover:shadow-sm focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none"
            >
              <div className="flex items-start justify-between gap-3">
                <span className={cn('grid size-9 place-items-center rounded-lg', accent.surface)}>
                  <FolderOpen className="size-4" strokeWidth={1.8} />
                </span>
                <span className="text-xs text-slate-400 tabular-nums">{count} 条资源</span>
              </div>

              <h2 className="mt-3 text-sm font-semibold text-slate-900">{category.name}</h2>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">
                {category.description}
              </p>

              <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-medium text-slate-600 transition group-hover:text-slate-900">
                查看资源
                <ChevronRight className="size-3.5 transition group-hover:translate-x-0.5" />
              </span>
            </button>
          )
        })}
      </div>

      <p className="mt-4 text-xs leading-5 text-slate-400">
        分类会保存到数据库；重命名与删除接口已在服务层实现，界面将在后续阶段补齐。
      </p>
    </div>
  )
}