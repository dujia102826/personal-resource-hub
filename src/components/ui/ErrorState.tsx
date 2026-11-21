import { AlertTriangle, RotateCcw } from 'lucide-react'
import Button from './Button'

interface ErrorStateProps {
  message: string
  onRetry?: () => void
}

export default function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-rose-100 bg-rose-50/50 px-6 py-12 text-center">
      <span className="grid size-11 place-items-center rounded-full bg-rose-100 text-rose-600">
        <AlertTriangle className="size-5" strokeWidth={1.8} />
      </span>
      <p className="mt-3 text-sm font-medium text-slate-900">加载失败</p>
      <p className="mt-1 max-w-sm text-xs leading-5 text-slate-600">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          <RotateCcw className="size-3.5" strokeWidth={1.8} />
          重试
        </Button>
      )}
    </div>
  )
}