import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react'
import { cn } from '../../lib/utils'

const FIELD_BASE =
  'w-full rounded-xl border border-line-strong bg-surface text-sm text-fg placeholder:text-muted/80 transition-colors focus:border-primary focus:outline-2 focus:outline-offset-1 focus:outline-accent disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted'

interface FieldProps {
  label: string
  htmlFor: string
  required?: boolean
  hint?: string
  error?: string
  className?: string
  children: ReactNode
}

/**
 * 3.2：标签与控件间距收紧到 4px，整块允许换行；
 * scroll-mt 保证软键盘弹出时聚焦字段不会被弹窗头部遮住。
 */
export function Field({
  label,
  htmlFor,
  required,
  hint,
  error,
  className,
  children,
}: FieldProps) {
  return (
    <div className={cn('min-w-0 scroll-mt-24', className)}>
      <label htmlFor={htmlFor} className="mb-1 block text-[12px] font-medium text-muted">
        {label}
        {required && (
          <span className="ml-0.5 text-danger" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-[12px] leading-4 text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[12px] leading-4 text-muted">{hint}</p>
      ) : null}
    </div>
  )
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(FIELD_BASE, 'h-12 px-3', className)} {...props} />
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(FIELD_BASE, 'h-12 px-2.5', className)} {...props} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(FIELD_BASE, 'resize-none px-3 py-2 leading-5', className)}
      {...props}
    />
  )
}