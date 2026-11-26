import { AlertTriangle, RotateCcw } from 'lucide-react'
import Button from './Button'

interface ErrorStateProps {
  message: string
  onRetry?: () => void
}

export default function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[14px] border border-danger-line bg-danger-soft px-6 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-surface text-danger">
        <AlertTriangle className="size-5" strokeWidth={1.8} />
      </span>
      <p className="mt-4 text-sm font-semibold text-fg">加载失败</p>
      <p className="mt-1.5 max-w-sm text-xs leading-5 text-muted">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          <RotateCcw className="size-3.5" strokeWidth={1.8} />
          重试
        </Button>
      )}
    </div>
  )
}