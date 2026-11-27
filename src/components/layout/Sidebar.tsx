import { Moon, Plus, Sun } from 'lucide-react'
import BrandMark from '../brand/BrandMark'
import { NAV_ITEMS } from '../../config/navigation'
import { PROJECT } from '../../config/project'
import { useAuth } from '../../hooks/useAuth'
import { useResources } from '../../hooks/useResources'
import { useTheme } from '../../hooks/useTheme'
import { cn } from '../../lib/utils'
import type { PageId } from '../../types/navigation'

interface SidebarProps {
  currentPage: PageId
  onNavigate: (page: PageId) => void
  onAddResource: () => void
  onSignOut: () => void
}

export default function Sidebar({
  currentPage,
  onNavigate,
  onAddResource,
  onSignOut,
}: SidebarProps) {
  const { userEmail } = useAuth()
  const { mode } = useResources()
  const { resolved, setPreference } = useTheme()

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-surface lg:flex">
      <div className="flex h-[68px] shrink-0 items-center gap-3 border-b border-line px-5">
        <BrandMark size={34} />
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold tracking-tight text-fg">
            {PROJECT.shortName}
          </p>
          <p className="truncate text-[11px] text-muted">{PROJECT.subName}</p>
        </div>
      </div>

      <nav aria-label="主导航" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {NAV_ITEMS.map(({ page, label, icon: Icon, hint }) => {
          const active = page === currentPage
          return (
            <button
              key={page}
              type="button"
              onClick={() => onNavigate(page)}
              aria-current={active ? 'page' : undefined}
              title={hint}
              className={cn(
                'flex h-11 w-full items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition-colors',
                active
                  ? 'bg-brand-soft text-accent'
                  : 'text-muted hover:bg-subtle hover:text-fg',
              )}
            >
              <Icon className="size-4 shrink-0" strokeWidth={active ? 2.1 : 1.8} />
              <span className="truncate">{label}</span>
              {active && (
                <span aria-hidden="true" className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" />
              )}
            </button>
          )
        })}
      </nav>

      <div className="shrink-0 space-y-2 border-t border-line p-3">
        <div className="flex items-center gap-2 rounded-xl bg-subtle px-2.5 py-2">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-[11px] font-semibold text-accent"
          >
            {userEmail?.[0]?.toUpperCase() ?? 'D'}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-medium text-fg">{userEmail ?? '演示模式'}</p>
            <p className="truncate text-[10px] text-muted">
              {mode === 'demo' ? '本地演示数据' : 'Supabase 已连接'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPreference(resolved === 'dark' ? 'light' : 'dark')}
            aria-label={resolved === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
            title={resolved === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-fg"
          >
            {resolved === 'dark' ? (
              <Sun className="size-4" strokeWidth={1.8} />
            ) : (
              <Moon className="size-4" strokeWidth={1.8} />
            )}
          </button>
          {userEmail && (
            <button
              type="button"
              onClick={onSignOut}
              aria-label="退出登录"
              title="退出登录"
              className="grid size-11 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-fg"
            >
              <svg
                className="size-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M15 17l5-5-5-5M20 12H9M12 19H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6" />
              </svg>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onAddResource}
          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-[10px] bg-primary text-sm font-medium text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Plus className="size-4" strokeWidth={2.2} />
          添加资源
        </button>
        <p className="px-1 text-[11px] leading-4 text-muted">{PROJECT.stage}</p>
      </div>
    </aside>
  )
}