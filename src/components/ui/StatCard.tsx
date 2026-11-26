import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/utils'

type StatTone = 'brand' | 'neutral' | 'favorite' | 'subtle'

interface StatCardProps {
  label: string
  value: number | string
  caption?: string
  icon: LucideIcon
  tone?: StatTone
  /** 点击后跳转到对应页面（可选的快捷入口） */
  onClick?: () => void
}

const ICON_TONES: Record<StatTone, string> = {
  brand: 'bg-brand-soft text-accent',
  neutral: 'bg-subtle text-fg',
  favorite: 'bg-favorite-soft text-favorite-text',
  subtle: 'bg-subtle text-muted',
}

export default function StatCard({
  label,
  value,
  caption,
  icon: Icon,
  tone = 'neutral',
  onClick,
}: StatCardProps) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-wide text-muted">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-fg tabular-nums">
            {value}
          </p>
        </div>
        <span
          className={cn('grid size-9 shrink-0 place-items-center rounded-xl', ICON_TONES[tone])}
        >
          <Icon className="size-4" strokeWidth={1.9} aria-hidden="true" />
        </span>
      </div>
      {caption && <p className="mt-2 truncate text-[11px] text-muted">{caption}</p>}
    </>
  )

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="prh-card block w-full p-3.5 text-left transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:p-4"
      >
        {body}
      </button>
    )
  }

  return <div className="prh-card p-3.5 sm:p-4">{body}</div>
}