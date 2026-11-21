import { cn } from '../../lib/utils'

interface ToastProps {
  message: string
  tone?: 'default' | 'error'
}

export default function Toast({ message, tone = 'default' }: ToastProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:bottom-6"
    >
      <div
        className={cn(
          'max-w-full rounded-full px-4 py-2 text-xs font-medium text-white shadow-lg',
          tone === 'error' ? 'bg-rose-600' : 'bg-slate-900',
        )}
      >
        {message}
      </div>
    </div>
  )
}