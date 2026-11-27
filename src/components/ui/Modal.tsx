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

const FOCUSABLE_SELECTOR =
  'a[href], button, textarea, input, select, [tabindex]'

/**
 * 收集「实际可聚焦」的元素。
 *
 * 只看选择器不够：`<fieldset disabled>` 会连带禁用内部所有控件，
 * 而 disabled 控件的 offsetParent 依然存在，用 offsetParent 过滤会把它们当作可聚焦，
 * 导致焦点循环停在无法聚焦的元素上（提交中/待确认冻结状态就会这样）。
 *
 * 同理 `visibility: hidden` / `visibility: collapse` 的元素仍然保留布局盒
 * （getClientRects 非空），只靠布局判断会漏掉，必须读计算样式显式排除。
 */
function collectFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((node) => {
    // 覆盖 disabled 属性与 disabled fieldset 后代（:disabled 对两者都成立）
    if (node.matches(':disabled')) return false
    if (node.tabIndex < 0) return false
    if (node.getAttribute('aria-hidden') === 'true') return false
    if (node.closest('[inert]')) return false
    if (node.closest('[aria-hidden="true"]')) return false
    // display:none / 零尺寸元素没有布局盒
    if (node.getClientRects().length === 0) return false
    // visibility: hidden / collapse 有布局盒但不可见，也不参与焦点
    const visibility = window.getComputedStyle(node).visibility
    if (visibility === 'hidden' || visibility === 'collapse') return false
    return true
  })
}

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
      const items = collectFocusable(surface)
      if (items.length === 0) return

      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement as HTMLElement | null
      // 焦点掉到弹窗之外（例如刚被禁用的提交按钮失焦）时也要收回弹窗内
      const outside = !active || !surface.contains(active)

      if (event.shiftKey) {
        if (outside || active === first) {
          event.preventDefault()
          last.focus()
        }
        return
      }

      if (outside || active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)

    // 弹窗打开期间焦点必须留在弹窗内：控件被禁用（如提交中/待确认冻结）会让焦点掉回 body
    const handleFocusIn = (event: FocusEvent) => {
      const surface = surfaceRef.current
      if (!surface) return
      const target = event.target as Node | null
      if (target && (target === surface || surface.contains(target))) return
      collectFocusable(surface)[0]?.focus()
    }
    document.addEventListener('focusin', handleFocusIn, true)

    // 控件被禁用（提交中/待确认冻结）会让已经聚焦的元素失焦并回落到 body：
    // 此时没有 focusin 事件，需要在 focusout 之后把焦点收回弹窗内的首个可聚焦元素。
    let disposed = false
    const handleFocusOut = (event: FocusEvent) => {
      const surface = surfaceRef.current
      if (!surface) return
      const next = event.relatedTarget as Node | null
      if (next && surface.contains(next)) return
      window.setTimeout(() => {
        if (disposed) return
        const current = surfaceRef.current
        if (!current) return
        const active = document.activeElement
        if (active && current.contains(active)) return
        collectFocusable(current)[0]?.focus()
      }, 0)
    }
    document.addEventListener('focusout', handleFocusOut, true)

    // 兜底：控件被禁用时浏览器不一定派发 focusout（例如 focused 按钮被 toggle disabled），
    // 用属性观察者感知 disabled / hidden / inert 变化后再校正一次焦点。
    const scheduleRecover = () => {
      window.setTimeout(() => {
        if (disposed) return
        const current = surfaceRef.current
        if (!current) return
        const active = document.activeElement
        if (active && current.contains(active) && !active.matches?.(':disabled')) return
        collectFocusable(current)[0]?.focus()
      }, 0)
    }
    const observer = new MutationObserver(scheduleRecover)
    const observed = surfaceRef.current
    if (observed) {
      observer.observe(observed, {
        attributes: true,
        attributeFilter: ['disabled', 'hidden', 'inert', 'aria-hidden'],
        subtree: true,
      })
    }

    // 初始焦点优先级：显式 autoFocus > 内容区首个可聚焦元素 > 底部操作区首个按钮 > 关闭按钮
    const timer = window.setTimeout(() => {
      const surface = surfaceRef.current
      if (!surface) return
      const focusable = collectFocusable(surface)
      if (focusable.length === 0) return
      const body = surface.querySelector<HTMLElement>('[data-modal-body]')
      const footer = surface.querySelector<HTMLElement>('[data-modal-footer]')
      const explicit = focusable.find((node) =>
        node.matches('[data-autofocus="true"], [autofocus]'),
      )
      const bodyFirst = body ? focusable.find((node) => body.contains(node)) : undefined
      const footerFirst = footer ? focusable.find((node) => footer.contains(node)) : undefined
      const target = explicit ?? bodyFirst ?? footerFirst ?? focusable[0]
      // preventScroll：避免浏览器把聚焦元素居中而把标题标签滚出可见区域
      target?.focus({ preventScroll: true })
      if (body) body.scrollTop = 0
    }, 0)

    // Android 软键盘弹出时收缩 visualViewport：让弹窗高度跟随可视区，避免底部按钮被遮挡
    const viewport = window.visualViewport
    const syncViewport = () => {
      const node = surfaceRef.current
      if (!node) return
      if (!viewport) {
        node.style.removeProperty('--prh-modal-max')
        return
      }
      node.style.setProperty('--prh-modal-max', `${Math.round(viewport.height)}px`)
    }
    syncViewport()
    viewport?.addEventListener('resize', syncViewport)
    viewport?.addEventListener('scroll', syncViewport)

    return () => {
      disposed = true
      observer.disconnect()
      window.clearTimeout(timer)
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown, true)
      document.removeEventListener('focusin', handleFocusIn, true)
      document.removeEventListener('focusout', handleFocusOut, true)
      viewport?.removeEventListener('resize', syncViewport)
      viewport?.removeEventListener('scroll', syncViewport)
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
        className={`flex max-h-[min(var(--prh-modal-max,92dvh),92dvh)] w-full flex-col overflow-hidden rounded-t-[14px] border border-line bg-surface sm:rounded-[12px] ${
          size === 'md' ? 'sm:max-w-2xl' : 'sm:max-w-xl'
        }`}
        style={{ boxShadow: 'var(--prh-shadow-raised)' }}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[16px] leading-6 font-semibold text-fg">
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
            className="-my-1 -mr-1 grid size-11 shrink-0 place-items-center rounded-[10px] text-muted transition-colors hover:bg-subtle hover:text-fg"
          >
            <X className="size-4" />
          </button>
        </header>

        <div
          data-modal-body
          className="min-h-0 flex-1 scroll-py-4 overflow-y-auto overscroll-contain px-4 py-3.5"
        >
          {children}
        </div>

        {footer && (
          <div
            data-modal-footer
            className="prh-safe-bottom shrink-0 border-t border-line bg-surface px-4 pt-2.5"
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
