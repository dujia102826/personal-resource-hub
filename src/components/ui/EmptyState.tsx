import { Inbox, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { SealEmptyArt } from '../brand/BrandMark'

interface EmptyStateProps {
  title: string
  description?: string
  icon?: LucideIcon
  action?: ReactNode
  /** 使用小海豹插画替代图标（首页/收藏/搜索无结果等主空态） */
  seal?: boolean
}

export default function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  seal = false,
}: EmptyStateProps) {
  return (
    <div className="relative flex flex-col items-center justify-center overflow-hidden rounded-[14px] border border-dashed border-line bg-surface px-6 py-12 text-center">
      {seal && (
        <div
          aria-hidden="true"
          className="prh-grid-texture pointer-events-none absolute inset-0 opacity-40"
        />
      )}
      <div className="relative flex flex-col items-center">
        {seal ? (
          <SealEmptyArt size={132} />
        ) : (
          <span className="grid size-12 place-items-center rounded-2xl bg-subtle text-muted">
            <Icon className="size-5" strokeWidth={1.8} />
          </span>
        )}
        <p className="mt-4 text-sm font-semibold text-fg">{title}</p>
        {description && (
          <p className="mt-1.5 max-w-[19rem] text-xs leading-5 text-muted">{description}</p>
        )}
        {action && <div className="mt-5">{action}</div>}
      </div>
    </div>
  )
}