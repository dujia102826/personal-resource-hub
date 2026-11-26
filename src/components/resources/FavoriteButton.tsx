import { Star } from 'lucide-react'
import { cn } from '../../lib/utils'

interface FavoriteButtonProps {
  active: boolean
  onToggle: () => void
  className?: string
}

export default function FavoriteButton({ active, onToggle, className }: FavoriteButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      aria-label={active ? '取消收藏' : '加入收藏'}
      title={active ? '取消收藏' : '加入收藏'}
      className={cn(
        'grid size-11 shrink-0 place-items-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        active
          ? 'text-favorite-text hover:bg-favorite-soft'
          : 'text-muted hover:bg-subtle hover:text-fg',
        className,
      )}
    >
      <Star className="size-[18px]" fill={active ? 'currentColor' : 'none'} strokeWidth={1.9} />
    </button>
  )
}