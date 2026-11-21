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
  children: ReactNode
}

export default function AppShell({
  currentPage,
  onNavigate,
  onAddResource,
  children,
}: AppShellProps) {
  const { mode } = useResources()

  return (
    <div className="min-h-dvh bg-slate-50">
      <Sidebar currentPage={currentPage} onNavigate={onNavigate} onAddResource={onAddResource} />

      <div className="lg:pl-64">
        <MobileTopBar onAddResource={onAddResource} />
        <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8 lg:pb-16">
          {mode === 'demo' && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
              演示模式：未配置 Supabase，数据仅保存在当前页面，刷新后会恢复初始内容。
            </div>
          )}
          {children}
        </main>
      </div>

      <BottomNav currentPage={currentPage} onNavigate={onNavigate} />
    </div>
  )
}