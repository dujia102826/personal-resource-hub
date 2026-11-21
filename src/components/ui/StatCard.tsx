import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/utils'

type StatTone = 'slate' | 'indigo' | 'amber'

interface StatCardProps {
  label: string
  value: number | string
  caption: string
  icon: LucideIcon
  tone?: StatTone
}

const TONES: Record<StatTone, string> = {
  slate: 'bg-slate-100 text-slate-600',
  indigo: 'bg-indigo-50 text-indigo-600',
  amber: 'bg-amber-50 text-amber-600',
}

export default function StatCard({
  label,
  value,
  caption,
  icon: Icon,
  tone = 'slate',
}: StatCardProps) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-slate-500 sm:text-xs">{label}</p>
          <p className="mt-1 text-xl font-semibold tracking-tight text-slate-900 tabular-nums sm:mt-2 sm:text-2xl">
            {value}
          </p>
        </div>
        <span className={cn('hidden size-9 shrink-0 place-items-center rounded-lg sm:grid', TONES[tone])}>
          <Icon className="size-4" strokeWidth={1.8} />
        </span>
      </div>
      <p className="mt-2 hidden truncate text-xs text-slate-400 sm:block">{caption}</p>
    </div>
  )
}