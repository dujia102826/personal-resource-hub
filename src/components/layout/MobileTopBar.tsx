import { Moon, Plus, Sun } from 'lucide-react'
import BrandMark from '../brand/BrandMark'
import { PROJECT } from '../../config/project'
import { useTheme } from '../../hooks/useTheme'

interface MobileTopBarProps {
  onAddResource: () => void
}

export default function MobileTopBar({ onAddResource }: MobileTopBarProps) {
  const { resolved, setPreference } = useTheme()

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-line bg-surface/92 px-4 backdrop-blur lg:hidden">
      <div className="flex min-w-0 items-center gap-2.5">
        <BrandMark size={28} />
        <p className="truncate text-sm font-semibold tracking-tight text-fg">{PROJECT.name}</p>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => setPreference(resolved === 'dark' ? 'light' : 'dark')}
          aria-label={resolved === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          className="grid size-11 place-items-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-fg"
        >
          {resolved === 'dark' ? (
            <Sun className="size-[18px]" strokeWidth={1.8} />
          ) : (
            <Moon className="size-[18px]" strokeWidth={1.8} />
          )}
        </button>
        <button
          type="button"
          onClick={onAddResource}
          aria-label="添加资源"
          className="grid size-11 place-items-center rounded-xl bg-primary text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Plus className="size-[18px]" strokeWidth={2.2} />
        </button>
      </div>
    </header>
  )
}