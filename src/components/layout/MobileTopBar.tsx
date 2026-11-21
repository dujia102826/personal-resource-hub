import { Plus } from 'lucide-react'
import { PROJECT } from '../../config/project'

interface MobileTopBarProps {
  onAddResource: () => void
}

export default function MobileTopBar({ onAddResource }: MobileTopBarProps) {
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:hidden">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-900 text-[11px] font-semibold text-white"
        >
          {PROJECT.shortName}
        </span>
        <p className="truncate text-sm font-semibold text-slate-900">{PROJECT.name}</p>
      </div>

      <button
        type="button"
        onClick={onAddResource}
        aria-label="添加资源"
        className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-900 text-white transition hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none"
      >
        <Plus className="size-4" strokeWidth={2} />
      </button>
    </header>
  )
}