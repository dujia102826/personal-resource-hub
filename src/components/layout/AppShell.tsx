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
        <main className="prh-main-bottom mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6 lg:px-8 lg:pt-7">
          {mode === 'demo' && (
            /* 3.2：演示提示压缩成一行，但保留「刷新后恢复初始数据」这一关键信息 */
            <p className="mb-3 flex items-center gap-1.5 text-[12px] leading-4 text-warn">
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warn" />
              <span>演示模式 · 刷新后恢复初始数据</span>
            </p>
          )}
          {children}
        </main>
      </div>

      <BottomNav currentPage={currentPage} onNavigate={onNavigate} />
    </div>
  )
}