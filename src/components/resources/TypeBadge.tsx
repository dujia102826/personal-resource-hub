import { RESOURCE_TYPE_META } from '../../config/resourceTypes'
import { cn } from '../../lib/utils'
import type { ResourceType } from '../../types/resource'

interface TypeBadgeProps {
  type: ResourceType
  className?: string
}

export default function TypeBadge({ type, className }: TypeBadgeProps) {
  const meta = RESOURCE_TYPE_META[type]
  const Icon = meta.icon

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium',
        meta.badgeClass,
        className,
      )}
    >
      <Icon className="size-3" strokeWidth={1.8} />
      {meta.label}
    </span>
  )
}