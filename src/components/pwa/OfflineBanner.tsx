import { WifiOff } from 'lucide-react'
import { useOnlineStatus } from '../../pwa'

/**
 * 断网提示（3.2-B）
 * 只在浏览器报告离线时出现：明确说明「不能新建或修改」，避免任何“已保存”的误解。
 * 不发起任何探测请求，只读 navigator.onLine。
 */
export default function OfflineBanner() {
  const online = useOnlineStatus()
  if (online) return null

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4"
      style={{
        bottom: 'calc(5.5rem + env(safe-area-inset-bottom))',
      }}
    >
      <div
        role="status"
        aria-live="assertive"
        aria-atomic="true"
        data-pwa-offline="true"
        className="flex w-full max-w-md items-start gap-2 rounded-[12px] border border-warn-line bg-warn-soft px-3.5 py-2.5 text-[12px] leading-5 text-warn"
        style={{ boxShadow: 'var(--prh-shadow-raised)' }}
      >
        <WifiOff className="mt-0.5 size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
        <span>
          网络不可用 · 已缓存的界面可以浏览，但新建、修改和删除都不会生效，请恢复网络后重试。
        </span>
      </div>
    </div>
  )
}