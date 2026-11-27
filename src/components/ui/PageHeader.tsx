import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

interface PageHeaderProps {
  title: string
  /** 一行辅助说明；移动端只在需要时出现，避免重复标题 */
  subtitle?: string
  /** 右侧操作区（按钮 / 分段切换等） */
  action?: ReactNode
  className?: string
}

/**
 * 3.2 精简页头：标题 21px、无 eyebrow、不堆叠描述。
 * 复用同一组件保证五个页面标题节奏一致。
 */
export default function PageHeader({ title, subtitle, action, className }: PageHeaderProps) {
  return (
    <div className={cn('flex items-center justify-between gap-3', className)}>
      <div className="min-w-0">
        <h1 className="truncate text-[21px] leading-7 font-semibold tracking-tight text-fg">
          {title}
        </h1>
        {subtitle && <p className="mt-0.5 truncate text-[13px] leading-5 text-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </div>
  )
}