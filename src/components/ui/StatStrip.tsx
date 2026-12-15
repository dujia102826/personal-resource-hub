import { ArrowRight } from 'lucide-react'

export interface StatItem {
  key: string
  label: string
  value: number | string
  /** 点击后的去向文案（用于无障碍标签） */
  actionLabel?: string
  onClick?: () => void
}

interface StatStripProps {
  items: StatItem[]
  className?: string
}

/**
 * 3.2 首页统计条：四项数据合并为一条横向区域，
 * 数值 18px + 标签 12px，靠细线分区，不再使用四张独立统计卡。
 */
export default function StatStrip({ items, className = '' }: StatStripProps) {
  return (
    <div
      data-prh-stats
      className={`grid grid-cols-2 gap-3 sm:grid-cols-4 ${className}`}
    >
      {items.map((item) => {
        const content = (
          <>
            <span className="block text-[28px] leading-8 font-semibold text-fg tabular-nums">
              {item.value}
            </span>
            <span className="mt-0.5 block truncate text-[12px] leading-4 text-muted">
              {item.label}
            </span>
          </>
        )

        if (!item.onClick) {
          return (
            <div key={item.key} className="prh-card px-4 py-3">
              {content}
            </div>
          )
        }

        return (
          <button
            key={item.key}
            type="button"
            onClick={item.onClick}
            aria-label={item.actionLabel ?? item.label}
            className="prh-card group relative flex min-h-20 flex-col items-start justify-center px-4 py-3 transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
          >
            {content}
            <ArrowRight
              aria-hidden="true"
              className="absolute top-3 right-3 size-4 text-accent"
              strokeWidth={1.8}
            />
          </button>
        )
      })}
    </div>
  )
}
