import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import {
  getFocusReturnTarget,
  installFocusReturnTracker,
  rememberFocusTarget,
} from '../../lib/focusReturn'

interface ModalProps {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  footer?: ReactNode
  children: ReactNode
  /** 弹窗最大宽度，默认 1 栏（sm） */
  size?: 'sm' | 'md'
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export default function Modal({
  open,
  title,
  description,
  onClose,
  footer,
  children,
  size = 'sm',
}: ModalProps) {
  const titleId = useId()
  const descriptionId = useId()
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const restoreRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)

  // 每次渲染同步最新的关闭回调，避免 effect 因回调身份变化而重跑
  useEffect(() => {
    onCloseRef.current = onClose
  })

  // 打开态副作用：滚动锁定、初始焦点、键盘（Esc 关闭 + Tab 焦点循环）、关闭后焦点归还
  useEffect(() => {
    if (!open) return

    installFocusReturnTracker()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    restoreRef.current = getFocusReturnTarget()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseRef.current()
        return
      }

      if (event.key !== 'Tab') return

      const surface = surfaceRef.current
      if (!surface) return
      const items = [...surface.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (node) => node.offsetParent !== null || node === document.activeElement,
      )
      if (items.length === 0) return

      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement as HTMLElement | null

      if (event.shiftKey) {
        if (active === first || !surface.contains(active)) {
          event.preventDefault()
          last.focus()
        }
        return
      }

      if (active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)

    // 初始焦点优先级：显式 autoFocus > 内容区首个可聚焦元素 > 底部操作区首个按钮 > 关闭按钮
    const timer = window.setTimeout(() => {
      const surface = surfaceRef.current
      if (!surface) return
      const autofocused = surface.querySelector<HTMLElement>('[data-autofocus="true"], [autofocus]')
      const bodyFirst = surface
        .querySelector<HTMLElement>('[data-modal-body]')
        ?.querySelector<HTMLElement>(FOCUSABLE)
      const footerFirst = surface
        .querySelector<HTMLElement>('[data-modal-footer]')
        ?.querySelector<HTMLElement>(FOCUSABLE)
      const target =
        autofocused ?? bodyFirst ?? footerFirst ?? surface.querySelector<HTMLElement>(FOCUSABLE)
      target?.focus()
    }, 0)

    return () => {
      window.clearTimeout(timer)
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown, true)
      const previous = restoreRef.current
      restoreRef.current = null
      if (!previous) return
      // 延迟到本轮提交完成后再归还焦点：弹窗子树被移除时浏览器会把焦点落到 body
      window.setTimeout(() => {
        if (!document.contains(previous)) return
        rememberFocusTarget(previous)
        previous.focus()
      }, 0)
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[color-mix(in_srgb,var(--prh-fg)_45%,transparent)] sm:items-center sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      role="presentation"
    >
      <div
        ref={surfaceRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[18px] border border-line bg-surface sm:rounded-[16px] ${
          size === 'md' ? 'sm:max-w-2xl' : 'sm:max-w-xl'
        }`}
        style={{ boxShadow: 'var(--prh-shadow-raised)' }}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-fg">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-0.5 text-xs text-muted">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="-mr-1 grid size-10 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-fg"
          >
            <X className="size-4" />
          </button>
        </header>

        <div
          data-modal-body
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4"
        >
          {children}
        </div>

        {footer && (
          <div
            data-modal-footer
            className="prh-safe-bottom shrink-0 border-t border-line bg-surface px-5 pt-3"
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
