import { Moon, Plus, Sun } from 'lucide-react'
import BrandMark from '../brand/BrandMark'
import { PROJECT } from '../../config/project'
import { useTheme } from '../../hooks/useTheme'

interface MobileTopBarProps {
  onAddResource: () => void
}

/**
 * 3.2 手机顶栏：品牌收敛为「PRH」+ 辅助名称「个人资源中心」，
 * 右侧只保留主题切换与唯一的添加加号，两个按钮都是 44×44 触控区。
 */
export default function MobileTopBar({ onAddResource }: MobileTopBarProps) {
  const { resolved, setPreference } = useTheme()

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-line bg-surface/94 px-3 backdrop-blur lg:hidden">
      <div className="flex min-w-0 items-center gap-2">
        <BrandMark size={26} />
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="text-[15px] leading-5 font-semibold tracking-tight text-fg">
            {PROJECT.shortName}
          </span>
          <span className="truncate text-[12px] leading-4 text-muted">{PROJECT.subName}</span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => setPreference(resolved === 'dark' ? 'light' : 'dark')}
          aria-label={resolved === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          className="grid size-11 place-items-center rounded-[10px] text-muted transition-colors hover:bg-subtle hover:text-fg"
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
          className="grid size-11 place-items-center rounded-[10px] bg-primary text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Plus className="size-[18px]" strokeWidth={2.2} />
        </button>
      </div>
    </header>
  )
}