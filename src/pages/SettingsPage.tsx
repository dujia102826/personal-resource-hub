import { Database, Info, LogOut, Palette, RotateCcw, UserRound } from 'lucide-react'
import type { ReactNode } from 'react'
import Button from '../components/ui/Button'
import PageHeader from '../components/ui/PageHeader'
import { PROJECT } from '../config/project'
import type { DataMode } from '../contexts/resourcesContext'
import { initialResources } from '../data/resources'

interface SettingsPageProps {
  mode: DataMode
  userEmail: string | null
  onResetDemo: () => void
  onSignOut: () => void
}

export default function SettingsPage({ mode, userEmail, onResetDemo, onSignOut }: SettingsPageProps) {
  const isDemo = mode === 'demo'

  return (
    <div>
      <PageHeader
        title="设置"
        description={
          isDemo
            ? '当前是演示模式，未连接数据库；配置 Supabase 后即可注册登录。'
            : '账号、数据与外观设置。'
        }
      />

      <div className="mt-5 max-w-3xl space-y-4">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <SectionHeader icon={UserRound} title="账户" />
          <dl className="divide-y divide-slate-100">
            <SettingsRow label="登录邮箱" description={userEmail ?? '演示模式，无需登录'}>
              <span className="text-xs text-slate-500">{userEmail ? '已登录' : '未登录'}</span>
            </SettingsRow>
            <SettingsRow
              label="身份认证"
              description={
                isDemo
                  ? '演示模式没有真实账号，数据只存在于当前页面。'
                  : '由 Supabase Auth 管理，登录状态会自动恢复。'
              }
            >
              {userEmail ? (
                <Button variant="secondary" size="sm" onClick={onSignOut}>
                  <LogOut className="size-3.5" strokeWidth={1.8} />
                  退出登录
                </Button>
              ) : (
                <span className="text-xs text-slate-400">—</span>
              )}
            </SettingsRow>
          </dl>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <SectionHeader icon={Palette} title="外观" />
          <dl className="divide-y divide-slate-100">
            <SettingsRow label="主题" description="当前固定为浅色主题，跟随设备不会切换。">
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                浅色
              </span>
            </SettingsRow>
            <SettingsRow label="界面密度" description="列表与卡片使用统一的间距规范。">
              <span className="text-xs text-slate-500">标准</span>
            </SettingsRow>
          </dl>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <SectionHeader icon={Database} title="数据" />
          <dl className="divide-y divide-slate-100">
            <SettingsRow
              label="存储方式"
              description={
                isDemo
                  ? PROJECT.dataMode
                  : 'Supabase PostgreSQL，已启用行级安全（RLS），数据随账号持久保存。'
              }
            >
              <span
                className={
                  isDemo
                    ? 'rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700'
                    : 'rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700'
                }
              >
                {isDemo ? 'Mock' : 'Supabase'}
              </span>
            </SettingsRow>

            {isDemo ? (
              <SettingsRow
                label="恢复演示数据"
                description={`清空本次会话的修改，回到初始的 ${initialResources.length} 条演示数据。`}
              >
                <Button variant="secondary" size="sm" onClick={onResetDemo}>
                  <RotateCcw className="size-3.5" strokeWidth={1.8} />
                  恢复
                </Button>
              </SettingsRow>
            ) : (
              <SettingsRow
                label="数据同步"
                description="新增资源与收藏状态会立即写入数据库，刷新页面或更换设备后仍然存在。"
              >
                <span className="text-xs text-slate-500">自动</span>
              </SettingsRow>
            )}
          </dl>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <SectionHeader icon={Info} title="关于" />
          <dl className="divide-y divide-slate-100">
            <SettingsRow label="项目" description={PROJECT.summary}>
              <span className="text-xs text-slate-500">v{PROJECT.version}</span>
            </SettingsRow>
            <SettingsRow label="当前阶段" description={PROJECT.stage}>
              <span className="text-xs text-slate-500">数据持久化</span>
            </SettingsRow>
            <SettingsRow label="技术栈" description={PROJECT.stack.join(' · ')}>
              <span className="text-xs text-slate-500">本地运行</span>
            </SettingsRow>
          </dl>
        </section>
      </div>
    </div>
  )
}

function SectionHeader({ icon: Icon, title }: { icon: typeof Palette; title: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
      <Icon className="size-4 text-slate-500" strokeWidth={1.8} />
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
    </div>
  )
}

interface SettingsRowProps {
  label: string
  description: string
  children: ReactNode
}

function SettingsRow({ label, description, children }: SettingsRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <dt className="text-sm font-medium text-slate-800">{label}</dt>
        <dd className="mt-0.5 text-xs leading-5 text-slate-500">{description}</dd>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}