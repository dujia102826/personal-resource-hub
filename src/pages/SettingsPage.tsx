import {
  Check,
  Database,
  Info,
  LogOut,
  MonitorSmartphone,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  UserRound,
} from 'lucide-react'
import type { ReactNode } from 'react'
import BrandMark from '../components/brand/BrandMark'
import Button from '../components/ui/Button'
import PageHeader from '../components/ui/PageHeader'
import { PROJECT } from '../config/project'
import type { DataMode } from '../contexts/resourcesContext'
import type { ThemePreference } from '../contexts/themeContext'
import { initialResources } from '../data/resources'
import { useTheme } from '../hooks/useTheme'
import { cn } from '../lib/utils'

interface SettingsPageProps {
  mode: DataMode
  userEmail: string | null
  onResetDemo: () => void
  onSignOut: () => void
}

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: '跟随系统', icon: MonitorSmartphone },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
]

export default function SettingsPage({ mode, userEmail, onResetDemo, onSignOut }: SettingsPageProps) {
  const isDemo = mode === 'demo'
  const { preference, resolved, setPreference } = useTheme()

  return (
    <div>
      <PageHeader
        eyebrow="我的"
        title="账号与设置"
        description={
          isDemo
            ? '当前是演示模式，未连接数据库；配置 Supabase 后即可注册登录。'
            : '账号、外观、安全与关于信息。'
        }
      />

      <div className="mt-5 max-w-3xl space-y-4">
        <section className="prh-card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-line px-4 py-4">
            <BrandMark size={44} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-fg">
                {userEmail ?? '演示访客'}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted">
                {isDemo ? '演示模式 · 无需登录' : '已登录 · Supabase Auth'}
              </p>
            </div>
          </div>
          <dl className="divide-y divide-line">
            <Row label="登录邮箱" description={userEmail ?? '演示模式没有真实账号'}>
              <span
                className={cn(
                  'rounded-full px-2.5 py-1 text-[11px] font-medium',
                  userEmail ? 'bg-brand-soft text-accent' : 'bg-subtle text-muted',
                )}
              >
                {userEmail ? '已登录' : '未登录'}
              </span>
            </Row>
            <Row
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
                <span className="text-xs text-muted">—</span>
              )}
            </Row>
          </dl>
        </section>

        <section className="prh-card overflow-hidden" aria-labelledby="theme-heading">
          <SectionHeader icon={Sun} title="主题" id="theme-heading" />
          <div className="px-4 py-3.5">
            <p className="text-xs leading-5 text-muted">
              选择界面外观。偏好只保存在本设备，不做跨设备同步。当前生效：
              {resolved === 'dark' ? '深色' : '浅色'}。
            </p>
            <div
              role="radiogroup"
              aria-label="主题偏好"
              className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl bg-subtle p-1"
            >
              {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
                const active = preference === value
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setPreference(value)}
                    className={cn(
                      'inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                      active
                        ? 'bg-surface text-accent shadow-[var(--prh-shadow-card)]'
                        : 'text-muted hover:text-fg',
                    )}
                  >
                    <Icon className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        <section className="prh-card overflow-hidden" aria-labelledby="privacy-heading">
          <SectionHeader icon={ShieldCheck} title="安全与隐私" id="privacy-heading" />
          <dl className="divide-y divide-line">
            <Row
              label="数据可见性"
              description={
                isDemo
                  ? '演示数据不写入数据库，也不会发送到任何服务器。'
                  : '数据库已启用行级安全策略，只能读写自己账号下的资源。'
              }
            >
              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                <Check className="size-3.5 text-accent" strokeWidth={2.2} aria-hidden="true" />
                仅本人
              </span>
            </Row>
            <Row
              label="本地存储"
              description="主题偏好保存在浏览器 localStorage；未确认的提交记录临时存放在 sessionStorage，24 小时后失效。"
            >
              <span className="text-[11px] text-muted">本机</span>
            </Row>
            <Row
              label="数据存储"
              description={
                isDemo
                  ? PROJECT.dataMode
                  : 'Supabase PostgreSQL，新增资源与收藏状态立即写入数据库。'
              }
            >
              <span
                className={cn(
                  'rounded-full px-2.5 py-1 text-[11px] font-medium',
                  isDemo ? 'bg-warn-soft text-warn' : 'bg-brand-soft text-accent',
                )}
              >
                {isDemo ? 'Mock' : 'Supabase'}
              </span>
            </Row>
            {isDemo && (
              <Row
                label="恢复演示数据"
                description={`清空本次会话的修改，回到初始的 ${initialResources.length} 条演示数据。`}
              >
                <Button variant="secondary" size="sm" onClick={onResetDemo}>
                  <RotateCcw className="size-3.5" strokeWidth={1.8} />
                  恢复
                </Button>
              </Row>
            )}
          </dl>
        </section>

        <section className="prh-card overflow-hidden" aria-labelledby="about-heading">
          <SectionHeader icon={Info} title="关于" id="about-heading" />
          <dl className="divide-y divide-line">
            <Row label="项目" description={PROJECT.summary}>
              <span className="text-[11px] text-muted">v{PROJECT.version}</span>
            </Row>
            <Row label="当前阶段" description={PROJECT.stage}>
              <span className="text-[11px] text-muted">UI 升级</span>
            </Row>
            <Row label="技术栈" description={PROJECT.stack.join(' · ')}>
              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                <Database className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                本地运行
              </span>
            </Row>
            <Row label="品牌" description="PRH 小海豹团子 · 白色小海豹 + 科技蓝">
              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                <UserRound className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                PRH
              </span>
            </Row>
          </dl>
        </section>

        {userEmail && (
          <div className="pt-1">
            <Button variant="secondary" block onClick={onSignOut}>
              <LogOut className="size-4" strokeWidth={1.8} />
              退出登录
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

function SectionHeader({
  icon: Icon,
  title,
  id,
}: {
  icon: typeof Sun
  title: string
  id?: string
}) {
  return (
    <div className="flex items-center gap-2 border-b border-line px-4 py-3">
      <Icon className="size-4 text-muted" strokeWidth={1.8} aria-hidden="true" />
      <h2 id={id} className="text-sm font-semibold text-fg">
        {title}
      </h2>
    </div>
  )
}

interface RowProps {
  label: string
  description: string
  children: ReactNode
}

function Row({ label, description, children }: RowProps) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <dt className="text-sm font-medium text-fg">{label}</dt>
        <dd className="mt-0.5 text-xs leading-5 text-muted">{description}</dd>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}