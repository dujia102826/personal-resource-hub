import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ChevronRight,
  FolderOpen,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react'
import Button from '../components/ui/Button'
import PageHeader from '../components/ui/PageHeader'
import SearchField from '../components/ui/SearchField'
import { CATEGORY_ACCENTS } from '../config/categoryAccents'
import { cn } from '../lib/utils'
import type { Category, Resource, Tag } from '../types/resource'

interface CategoriesPageProps {
  categories: Category[]
  initialTab?: TabKey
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

type TabKey = 'categories' | 'tags'
type MenuTarget = { kind: TabKey; id: string } | null

/**
 * 3.2 分类与标签：顶部两个选项卡（带真实数量），
 * 分类与标签都改成紧凑行，编辑/删除收进行内「更多」菜单，
 * 点击分类行仍然进入该分类下的资源列表。
 */
export default function CategoriesPage({
  categories,
  initialTab = 'categories',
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
  const [tab, setTab] = useState<TabKey>(initialTab)
  const [tagQuery, setTagQuery] = useState('')
  const [menu, setMenu] = useState<MenuTarget>(null)
  const menuRootRef = useRef<HTMLDivElement | null>(null)

  const uncategorized = resources.filter((resource) => !resource.categoryId).length

  const categoryCounts = useMemo(() => {
    const counter = new Map<string, number>()
    for (const resource of resources) {
      if (!resource.categoryId) continue
      counter.set(resource.categoryId, (counter.get(resource.categoryId) ?? 0) + 1)
    }
    return counter
  }, [resources])

  const filteredTags = useMemo(() => {
    const keyword = tagQuery.trim().toLowerCase()
    if (!keyword) return tags
    return tags.filter((tag) => tag.name.toLowerCase().includes(keyword))
  }, [tagQuery, tags])

  // 菜单：点击外部或按 Esc 收起
  useEffect(() => {
    if (!menu) return
    const onPointerDown = (event: PointerEvent) => {
      if (menuRootRef.current?.contains(event.target as Node)) return
      setMenu(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menu])

  return (
    <div className="space-y-3">
      <PageHeader
        title="分类与标签"
        subtitle={`${categories.length} 个分类 · ${tags.length} 个标签`}
        action={
          tab === 'categories' ? (
            <Button size="sm" onClick={onNewCategory}>
              <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" />
              分类
            </Button>
          ) : (
            <Button size="sm" onClick={onNewTag}>
              <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" />
              标签
            </Button>
          )
        }
      />

      <div className="prh-segment w-full" role="tablist" aria-label="分类与标签切换">
        <TabButton
          id="tab-categories"
          active={tab === 'categories'}
          onClick={() => {
            setTab('categories')
            setMenu(null)
          }}
        >
          分类
          <span className="ml-1 text-[11px] text-muted tabular-nums">{categories.length}</span>
        </TabButton>
        <TabButton
          id="tab-tags"
          active={tab === 'tags'}
          onClick={() => {
            setTab('tags')
            setMenu(null)
          }}
        >
          标签
          <span className="ml-1 text-[11px] text-muted tabular-nums">{tags.length}</span>
        </TabButton>
      </div>

      {tagSyncError && (
        <div className="flex items-start gap-2 rounded-[12px] border border-warn-line bg-warn-soft px-3 py-2 text-[12px] leading-5 text-warn">
          <span className="min-w-0 flex-1">{tagSyncError}</span>
          <button
            type="button"
            onClick={onRetryTagSync}
            disabled={tagSyncRetrying}
            className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-[8px] px-2 font-medium text-warn transition-colors hover:bg-surface/60 disabled:opacity-60"
          >
            <RefreshCw
              className={cn('size-3.5', tagSyncRetrying && 'animate-spin')}
              strokeWidth={2}
              aria-hidden="true"
            />
            {tagSyncRetrying ? '重试中' : '重试'}
          </button>
        </div>
      )}

      <div ref={menuRootRef} role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'categories' ? (
          <>
            <ul className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-surface">
              {categories.map((category) => {
                const count = categoryCounts.get(category.id) ?? 0
                const accent = CATEGORY_ACCENTS[category.accent]
                const open = menu?.kind === 'categories' && menu.id === category.id

                return (
                  <li key={category.id} className="relative flex items-stretch">
                    <button
                      type="button"
                      onClick={() => onOpenCategory(category.id)}
                      className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 rounded-l-[10px] px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
                    >
                      <span
                        aria-hidden="true"
                        className={cn('grid size-9 shrink-0 place-items-center rounded-[10px]', accent.surface)}
                      >
                        <FolderOpen className="size-4" strokeWidth={1.8} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] leading-5 font-medium text-fg">
                          {category.name}
                        </span>
                        <span className="mt-0.5 block truncate text-[12px] leading-4 text-muted">
                          {count} 条资源 · {category.description || '暂无说明'}
                        </span>
                      </span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                    </button>

                    <RowMenuButton
                      open={open}
                      label={`管理分类「${category.name}」`}
                      onClick={() => setMenu(open ? null : { kind: 'categories', id: category.id })}
                    />
                    {open && (
                      <RowMenu onClose={() => setMenu(null)}>
                        <RowMenuItem
                          icon={Pencil}
                          onClick={() => {
                            setMenu(null)
                            onEditCategory(category)
                          }}
                        >
                          编辑分类
                        </RowMenuItem>
                        <RowMenuItem
                          icon={Trash2}
                          danger
                          onClick={() => {
                            setMenu(null)
                            onDeleteCategory(category)
                          }}
                        >
                          删除分类
                        </RowMenuItem>
                      </RowMenu>
                    )}
                  </li>
                )
              })}
            </ul>

            {categories.length === 0 && (
              <div className="rounded-[12px] border border-dashed border-line bg-surface px-5 py-8 text-center">
                <p className="text-sm font-medium text-fg">还没有分类</p>
                <p className="mt-1 text-[12px] text-muted">分类用来把资源分组，稍后可以随时调整。</p>
                <Button className="mt-3" size="sm" onClick={onNewCategory}>
                  新建第一个分类
                </Button>
              </div>
            )}

            <button type="button" onClick={() => onOpenCategory('uncategorized')}
              className="prh-card mt-3 flex min-h-12 w-full items-center justify-between px-4 text-sm text-fg hover:bg-surface-muted">
              <span>未分类</span><span className="tabular-nums text-muted">{uncategorized} 条资源</span>
            </button>
          </>
        ) : (
          <>
            <SearchField
              value={tagQuery}
              onChange={setTagQuery}
              placeholder="搜索标签"
              label="搜索标签"
            />

            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-surface">
              {filteredTags.map((tag) => {
                const open = menu?.kind === 'tags' && menu.id === tag.id
                return (
                  <li key={tag.id} className="relative flex items-stretch">
                    <div className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 px-3.5 py-2.5">
                      <span
                        aria-hidden="true"
                        className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-subtle text-muted"
                      >
                        <TagIcon className="size-4" strokeWidth={1.8} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[15px] leading-5 font-medium text-fg">
                        {tag.name}
                      </span>
                    </div>

                    <RowMenuButton
                      open={open}
                      label={`管理标签「${tag.name}」`}
                      onClick={() => setMenu(open ? null : { kind: 'tags', id: tag.id })}
                    />
                    {open && (
                      <RowMenu onClose={() => setMenu(null)}>
                        <RowMenuItem
                          icon={Pencil}
                          onClick={() => {
                            setMenu(null)
                            onRenameTag(tag)
                          }}
                        >
                          重命名标签
                        </RowMenuItem>
                        <RowMenuItem
                          icon={Trash2}
                          danger
                          onClick={() => {
                            setMenu(null)
                            onDeleteTag(tag)
                          }}
                        >
                          删除标签
                        </RowMenuItem>
                      </RowMenu>
                    )}
                  </li>
                )
              })}
            </ul>

            {filteredTags.length === 0 && (
              <div className="mt-2 rounded-[12px] border border-dashed border-line bg-surface px-5 py-8 text-center">
                <p className="text-sm font-medium text-fg">
                  {tags.length === 0 ? '还没有标签' : '没有匹配的标签'}
                </p>
                <p className="mt-1 text-[12px] text-muted">
                  {tags.length === 0
                    ? '添加资源时填写标签，就会自动出现在这里。'
                    : '换一个关键词，或清空搜索查看全部标签。'}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function TabButton({
  id,
  active,
  onClick,
  children,
}: {
  id: string
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 flex-1 items-center justify-center rounded-[8px] px-3 text-[13px] font-medium transition-colors',
        active ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg',
      )}
    >
      {children}
    </button>
  )
}

function RowMenuButton({
  open,
  label,
  onClick,
}: {
  open: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      className={cn(
        'my-auto mr-1 grid size-11 shrink-0 place-items-center rounded-[10px] transition-colors',
        open ? 'bg-subtle text-fg' : 'text-muted hover:bg-subtle hover:text-fg',
      )}
    >
      <MoreHorizontal className="size-4" strokeWidth={2} aria-hidden="true" />
    </button>
  )
}

function RowMenu({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div
      role="menu"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
      className="absolute top-12 right-2 z-20 w-40 rounded-[10px] border border-line bg-surface p-1"
      style={{ boxShadow: 'var(--prh-shadow-raised)' }}
    >
      {children}
    </div>
  )
}

function RowMenuItem({
  icon: Icon,
  danger = false,
  onClick,
  children,
}: {
  icon: typeof Pencil
  danger?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        'flex min-h-11 w-full items-center gap-2 rounded-[8px] px-2.5 text-left text-[13px] transition-colors',
        danger
          ? 'text-danger hover:bg-danger-soft'
          : 'text-fg hover:bg-subtle',
      )}
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      {children}
    </button>
  )
}
