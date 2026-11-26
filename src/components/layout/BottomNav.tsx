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
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <div className="grid grid-cols-5">
        {NAV_ITEMS.map(({ page, label, icon: Icon, hint }) => {
          const active = page === currentPage
          return (
            <button
              key={page}
              type="button"
              onClick={() => onNavigate(page)}
              aria-current={active ? 'page' : undefined}
              aria-label={hint}
              className={cn(
                'flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-1 pt-1.5 pb-1 transition-colors',
                active ? 'text-accent' : 'text-muted',
              )}
            >
              <span
                className={cn(
                  'grid h-7 w-10 place-items-center rounded-lg transition-colors',
                  active && 'bg-brand-soft',
                )}
              >
                <Icon className="size-[18px]" strokeWidth={active ? 2.2 : 1.8} />
              </span>
              <span className="max-w-full truncate px-0.5 text-[10px] font-medium">{label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}