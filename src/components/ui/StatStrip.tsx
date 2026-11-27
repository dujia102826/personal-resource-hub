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
      className={`grid grid-cols-4 divide-x divide-line rounded-[12px] border border-line bg-surface ${className}`}
    >
      {items.map((item) => {
        const content = (
          <>
            <span className="block text-[18px] leading-6 font-semibold text-fg tabular-nums">
              {item.value}
            </span>
            <span className="mt-0.5 block truncate text-[12px] leading-4 text-muted">
              {item.label}
            </span>
          </>
        )

        if (!item.onClick) {
          return (
            <div key={item.key} className="px-2 py-2.5 text-center">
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
            className="group flex min-h-14 flex-col items-center justify-center rounded-[10px] px-2 py-2.5 transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
          >
            {content}
            <ArrowRight
              aria-hidden="true"
              className="mt-0.5 size-3 text-muted opacity-0 transition-opacity group-hover:opacity-100"
              strokeWidth={1.8}
            />
          </button>
        )
      })}
    </div>
  )
}