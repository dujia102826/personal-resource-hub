import { LogOut, Plus } from 'lucide-react'
import { NAV_ITEMS } from '../../config/navigation'
import { PROJECT } from '../../config/project'
import { useAuth } from '../../hooks/useAuth'
import { useResources } from '../../hooks/useResources'
import { cn } from '../../lib/utils'
import type { PageId } from '../../types/navigation'

interface SidebarProps {
  currentPage: PageId
  onNavigate: (page: PageId) => void
  onAddResource: () => void
}

export default function Sidebar({ currentPage, onNavigate, onAddResource }: SidebarProps) {
  const { userEmail, signOut } = useAuth()
  const { mode } = useResources()

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-100 px-5">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-slate-900 text-xs font-semibold text-white"
        >
          {PROJECT.shortName}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold tracking-tight text-slate-900">{PROJECT.name}</p>
          <p className="truncate text-[11px] text-slate-500">{PROJECT.summary}</p>
        </div>
      </div>

      <nav aria-label="主导航" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {NAV_ITEMS.map(({ page, label, icon: Icon }) => {
          const active = page === currentPage
          return (
            <button
              key={page}
              type="button"
              onClick={() => onNavigate(page)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none',
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
              )}
            >
              <Icon className="size-4" strokeWidth={1.8} />
              {label}
            </button>
          )
        })}
      </nav>

      <div className="shrink-0 border-t border-slate-100 p-3">
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-[11px] font-semibold text-slate-600"
          >
            {userEmail?.[0]?.toUpperCase() ?? 'D'}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-medium text-slate-700">
              {userEmail ?? '演示模式'}
            </p>
            <p className="truncate text-[10px] text-slate-400">
              {mode === 'demo' ? '本地 Mock 数据' : 'Supabase 已连接'}
            </p>
          </div>
          {userEmail && (
            <button
              type="button"
              onClick={() => void signOut().catch(() => undefined)}
              aria-label="退出登录"
              title="退出登录"
              className="grid size-7 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-white hover:text-slate-700"
            >
              <LogOut className="size-3.5" strokeWidth={1.8} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onAddResource}
          className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 text-sm font-medium text-white transition hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none"
        >
          <Plus className="size-4" strokeWidth={2} />
          添加资源
        </button>
        <p className="mt-3 px-1 text-[11px] leading-4 text-slate-400">{PROJECT.stage}</p>
      </div>
    </aside>
  )
}