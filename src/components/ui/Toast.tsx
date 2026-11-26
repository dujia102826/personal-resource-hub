import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { cn } from '../../lib/utils'

interface ToastProps {
  message: string
  tone?: 'default' | 'error'
}

export default function Toast({ message, tone = 'default' }: ToastProps) {
  const isError = tone === 'error'
  const Icon = isError ? AlertCircle : CheckCircle2

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 lg:bottom-8"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div
        role={isError ? 'alert' : 'status'}
        aria-live={isError ? 'assertive' : 'polite'}
        aria-atomic="true"
        className={cn(
          'inline-flex max-w-full items-center gap-2 rounded-full border px-4 py-2.5 text-[13px] font-medium',
          isError
            ? 'border-danger-line bg-danger-soft text-danger'
            : 'border-line bg-surface text-fg',
        )}
        style={{ boxShadow: 'var(--prh-shadow-raised)' }}
      >
        <Icon className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
        <span className="min-w-0 truncate">{message}</span>
      </div>
    </div>
  )
}