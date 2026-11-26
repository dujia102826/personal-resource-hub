import { Search, X } from 'lucide-react'

interface SearchFieldProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  /** 无障碍标签，默认「搜索资源」 */
  label?: string
}

export default function SearchField({
  value,
  onChange,
  placeholder = '搜索资源…',
  className = '',
  label = '搜索资源',
}: SearchFieldProps) {
  return (
    <div className={`relative min-w-0 ${className}`}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted"
      />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-11 w-full appearance-none rounded-xl border border-line bg-surface pr-10 pl-10 text-sm text-fg transition-colors placeholder:text-muted/80 focus:border-primary focus:outline-2 focus:outline-offset-1 focus:outline-accent [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="清空搜索"
          className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted transition-colors hover:bg-subtle hover:text-fg"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}