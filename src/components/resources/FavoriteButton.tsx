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
        'grid size-8 shrink-0 place-items-center rounded-lg transition focus-visible:ring-2 focus-visible:ring-slate-900/20 focus-visible:outline-none',
        active
          ? 'text-amber-500 hover:bg-amber-50'
          : 'text-slate-300 hover:bg-slate-100 hover:text-slate-500',
        className,
      )}
    >
      <Star className="size-4" fill={active ? 'currentColor' : 'none'} strokeWidth={1.8} />
    </button>
  )
}