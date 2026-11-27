import { useMemo, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { CATEGORY_ACCENTS } from '../../config/categoryAccents'
import { cn } from '../../lib/utils'
import type { Category } from '../../types/resource'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import SearchField from '../ui/SearchField'

export interface ResourceFilterValue {
  categoryId: string | 'all'
  tag: string | null
}

interface ResourceFilterSheetProps {
  categories: Category[]
  /** 全部标签及其出现次数，按次数降序 */
  tags: { name: string; count: number }[]
  value: ResourceFilterValue
  onClose: () => void
  onApply: (next: ResourceFilterValue) => void
  onReset: () => void
}

/**
 * 3.2 资源页筛选抽屉：把分类与标签从主页面收进来，
 * 支持分类单选、标签搜索、重置与应用；抽屉内使用草稿状态，点「应用」才回写。
 */
export default function ResourceFilterSheet({
  categories,
  tags,
  value,
  onClose,
  onApply,
  onReset,
}: ResourceFilterSheetProps) {
  const [draftCategory, setDraftCategory] = useState<string | 'all'>(value.categoryId)
  const [draftTag, setDraftTag] = useState<string | null>(value.tag)
  const [tagQuery, setTagQuery] = useState('')

  // 说明：父组件在打开时才挂载本组件，因此草稿直接由当前条件初始化，
  // 关闭即卸载，不会残留上次未应用的草稿。

  const visibleTags = useMemo(() => {
    const keyword = tagQuery.trim().toLowerCase()
    if (!keyword) return tags
    return tags.filter((tag) => tag.name.toLowerCase().includes(keyword))
  }, [tagQuery, tags])

  return (
    <Modal
      open
      title="筛选资源"
      description="按分类或标签收窄范围，应用后回到列表。"
      onClose={onClose}
      size="md"
      footer={
        <div className="flex items-center gap-2 pb-2.5">
          <Button
            variant="secondary"
            className="flex-1"
            onClick={() => {
              setDraftCategory('all')
              setDraftTag(null)
              setTagQuery('')
              onReset()
            }}
          >
            重置
          </Button>
          <Button
            className="flex-1"
            onClick={() => onApply({ categoryId: draftCategory, tag: draftTag })}
          >
            应用
          </Button>
        </div>
      }
    >
      <section aria-labelledby="filter-category-heading">
        <h3 id="filter-category-heading" className="mb-2 text-[12px] font-medium text-muted">
          分类
        </h3>
        <div className="flex flex-wrap gap-1.5">
          <FilterOption active={draftCategory === 'all'} onClick={() => setDraftCategory('all')}>
            全部分类
          </FilterOption>
          {categories.map((category) => (
            <FilterOption
              key={category.id}
              active={draftCategory === category.id}
              onClick={() => setDraftCategory(category.id)}
            >
              <span
                aria-hidden="true"
                className={cn('size-1.5 rounded-full', CATEGORY_ACCENTS[category.accent].dot)}
              />
              {category.name}
            </FilterOption>
          ))}
        </div>
      </section>

      <section className="mt-4" aria-labelledby="filter-tag-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="filter-tag-heading" className="text-[12px] font-medium text-muted">
            标签
          </h3>
          <span className="text-[11px] text-muted tabular-nums">共 {tags.length} 个</span>
        </div>
        <SearchField
          value={tagQuery}
          onChange={setTagQuery}
          placeholder="搜索标签"
          label="搜索标签"
        />
        <div className="mt-2 flex max-h-56 flex-wrap gap-1.5 overflow-y-auto overscroll-contain pr-0.5">
          <FilterOption active={draftTag === null} onClick={() => setDraftTag(null)}>
            全部标签
          </FilterOption>
          {visibleTags.map((tag) => (
            <FilterOption
              key={tag.name}
              active={draftTag === tag.name}
              onClick={() => setDraftTag(tag.name)}
            >
              {tag.name}
              <span className="text-[11px] text-muted tabular-nums">{tag.count}</span>
            </FilterOption>
          ))}
          {visibleTags.length === 0 && (
            <p className="py-2 text-[12px] text-muted">没有匹配的标签。</p>
          )}
        </div>
      </section>
    </Modal>
  )
}

function FilterOption({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex min-h-11 items-center gap-1 rounded-[10px] border px-2.5 text-[13px] transition-colors',
        active
          ? 'border-primary/40 bg-brand-soft font-medium text-accent'
          : 'border-line bg-surface text-fg hover:border-line-strong hover:bg-surface-muted',
      )}
    >
      {active && <Check className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />}
      {children}
    </button>
  )
}