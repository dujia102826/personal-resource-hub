import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { applyUpdate, dismissUpdate, isInteractionBusy, useOnlineStatus, usePwaUpdateStatus } from '../../pwa'

/**
 * 新版本提示（3.2-B）
 * - 只提示，不自动刷新；
 * - 有未完成的表单（任一弹窗打开）时按钮禁用并说明原因；
 * - 更新后由 Service Worker 清理旧缓存，页面重新加载到新版本。
 */
export default function UpdateToast() {
  const status = usePwaUpdateStatus()
  const online = useOnlineStatus()
  const [busy, setBusy] = useState(() => isInteractionBusy())

  const visible = status === 'ready' || status === 'applying'

  useEffect(() => {
    if (!visible) return
    // 轮询代替 effect 内立即 setState，避免额外渲染
    const timer = window.setInterval(() => {
      setBusy(isInteractionBusy())
    }, 300)
    return () => window.clearInterval(timer)
  }, [visible])

  // 离线时不提示更新：更新需要联网拉取新资源
  if (!visible || !online) return null

  const applying = status === 'applying'

  return (
    <div
      className="fixed inset-x-0 z-50 flex justify-center px-4"
      style={{ bottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }}
    >
      <div
        role="alertdialog"
        aria-label="有新版本可用"
        aria-live="polite"
        data-pwa-update="true"
        className="w-full max-w-md rounded-[12px] border border-line bg-surface p-3.5"
        style={{ boxShadow: 'var(--prh-shadow-raised)' }}
      >
        <p className="flex items-center gap-1.5 text-[13px] leading-5 font-medium text-fg">
          <RefreshCw className="size-4 shrink-0 text-accent" strokeWidth={2} aria-hidden="true" />
          有新版本可用
        </p>
        <p className="mt-1 text-[12px] leading-5 text-muted">
          更新会在应用重新加载后生效。若正在编辑资源，请先保存或取消。
        </p>
        {busy && !applying && (
          <p className="mt-1.5 text-[12px] leading-5 text-warn" data-pwa-update-blocked="true">
            请先完成当前操作（保存或取消）后再更新。
          </p>
        )}
        {busy && applying && (
          <p className="mt-1.5 text-[12px] leading-5 text-warn" data-pwa-update-deferred="true">
            更新已就绪，但当前有未完成的操作。请先保存或取消，完成后会自动刷新，不会丢失已填写的内容。
          </p>
        )}
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void applyUpdate()}
            disabled={busy || applying}
            className="inline-flex h-11 flex-1 items-center justify-center rounded-[10px] bg-primary px-3 text-[13px] font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {applying ? '正在更新…' : '立即更新'}
          </button>
          <button
            type="button"
            onClick={dismissUpdate}
            disabled={applying}
            className="inline-flex h-11 flex-1 items-center justify-center rounded-[10px] border border-line px-3 text-[13px] font-medium text-fg transition-colors hover:bg-subtle disabled:opacity-50"
          >
            稍后
          </button>
        </div>
      </div>
    </div>
  )
}
