import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

type ButtonVariant = 'primary' | 'brand' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** 占满父容器宽度（移动端表单常用） */
  block?: boolean
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-white shadow-[0_1px_2px_rgb(32_41_56/0.12)] hover:bg-primary-hover active:bg-primary',
  brand: 'bg-brand-soft text-accent hover:bg-[color-mix(in_srgb,var(--prh-brand-soft)_70%,var(--prh-brand)_10%)]',
  secondary:
    'border border-line bg-surface text-fg hover:border-line-strong hover:bg-surface-muted active:bg-subtle',
  ghost: 'text-muted hover:bg-subtle hover:text-fg',
  danger: 'bg-danger text-white hover:bg-danger-hover',
}

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-11 gap-1.5 px-3 text-[13px]',
  md: 'h-11 gap-2 px-4 text-sm',
  lg: 'h-12 gap-2 px-5 text-[15px]',
}

export default function Button({
  variant = 'primary',
  size = 'md',
  block = false,
  type = 'button',
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[10px] font-medium transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:cursor-not-allowed disabled:opacity-55',
        VARIANTS[variant],
        SIZES[size],
        block && 'w-full',
        className,
      )}
      {...props}
    />
  )
}