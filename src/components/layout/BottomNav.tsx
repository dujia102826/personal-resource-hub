import { NAV_ITEMS } from '../../config/navigation'
import { cn } from '../../lib/utils'
import type { PageId } from '../../types/navigation'

interface BottomNavProps {
  currentPage: PageId
  onNavigate: (page: PageId) => void
}

export default function BottomNav({ currentPage, onNavigate }: BottomNavProps) {
  return (
    <nav
      aria-label="底部导航"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <div className="grid grid-cols-5">
        {NAV_ITEMS.map(({ page, label, icon: Icon }) => {
          const active = page === currentPage
          return (
            <button
              key={page}
              type="button"
              onClick={() => onNavigate(page)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-w-0 flex-col items-center gap-1 py-2 transition focus-visible:bg-slate-50 focus-visible:outline-none',
                active ? 'text-slate-900' : 'text-slate-400',
              )}
            >
              <Icon className="size-5" strokeWidth={active ? 2.2 : 1.8} />
              <span className="max-w-full truncate px-0.5 text-[10px] font-medium">{label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}