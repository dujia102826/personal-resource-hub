import { Search, X } from 'lucide-react'
import { cn } from '../../lib/utils'

interface SearchFieldProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  /** 无障碍标签，默认「搜索资源」 */
  label?: string
}

/** 3.2：输入框保持 44px 触控高度，图标与内边距收紧 */
export default function SearchField({
  value,
  onChange,
  placeholder = '搜索',
  className = '',
  label = '搜索资源',
}: SearchFieldProps) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
      />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-11 w-full appearance-none rounded-[10px] border border-line bg-surface pr-10 pl-9 text-sm text-fg transition-colors placeholder:text-muted/80 focus:border-primary focus:outline-2 focus:outline-offset-1 focus:outline-accent [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="清空搜索"
          className="absolute top-1/2 right-0.5 grid size-11 -translate-y-1/2 place-items-center rounded-[10px] text-muted transition-colors hover:bg-subtle hover:text-fg"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  )
}