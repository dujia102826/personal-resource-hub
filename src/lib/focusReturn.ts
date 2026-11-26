/**
 * 弹窗焦点归还的触发元素追踪。
 *
 * 为什么需要它：弹窗内的 autoFocus 会在 commit 阶段抢走焦点，
 * 父组件的 effect 此时读到的 document.activeElement 已经在弹窗内部，
 * 因此改为在模块级持续记录「最后一个在弹窗之外获得焦点的元素」。
 */

let lastOutsideFocus: HTMLElement | null = null
let installed = false

export function installFocusReturnTracker() {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener(
    'focusin',
    (event) => {
      const target = event.target as HTMLElement | null
      if (!target) return
      if (target.closest?.('[role="dialog"]')) return
      lastOutsideFocus = target
    },
    true,
  )
}

export function rememberFocusTarget(element: HTMLElement | null) {
  if (!element) return
  if (element.closest('[role="dialog"]')) return
  lastOutsideFocus = element
}

export function getFocusReturnTarget(): HTMLElement | null {
  return lastOutsideFocus
}

export function clearFocusReturnTarget() {
  lastOutsideFocus = null
}