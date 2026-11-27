import type { ReactNode } from 'react'
import { useResources } from '../../hooks/useResources'
import type { PageId } from '../../types/navigation'
import BottomNav from './BottomNav'
import MobileTopBar from './MobileTopBar'
import Sidebar from './Sidebar'

interface AppShellProps {
  currentPage: PageId
  onNavigate: (page: PageId) => void
  onAddResource: () => void
  /** 退出登录：与「我的」页共用同一处理流程，失败时由上层统一提示错误 */
  onSignOut: () => void
  children: ReactNode
}

export default function AppShell({
  currentPage,
  onNavigate,
  onAddResource,
  onSignOut,
  children,
}: AppShellProps) {
  const { mode } = useResources()

  return (
    <div className="min-h-dvh bg-bg">
      <Sidebar
        currentPage={currentPage}
        onNavigate={onNavigate}
        onAddResource={onAddResource}
        onSignOut={onSignOut}
      />

      <div className="lg:pl-64">
        <MobileTopBar onAddResource={onAddResource} />
        <main className="prh-main-bottom mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8">
          {mode === 'demo' && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-warn-line bg-warn-soft px-3 py-2.5 text-xs leading-5 text-warn">
              <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warn" />
              <span>
                演示模式：未配置 Supabase 连接，数据仅保存在当前页面，刷新后会恢复初始内容。
              </span>
            </div>
          )}
          {children}
        </main>
      </div>

      <BottomNav currentPage={currentPage} onNavigate={onNavigate} />
    </div>
  )
}