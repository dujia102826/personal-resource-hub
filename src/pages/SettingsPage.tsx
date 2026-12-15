import { useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  Download,
  Info,
  LogOut,
  MonitorSmartphone,
  Moon,
  RotateCcw,
  ShieldCheck,
  Bot,
  Sun,
  UserRound,
} from 'lucide-react'
import Button from '../components/ui/Button'
import PageHeader from '../components/ui/PageHeader'
import { PROJECT } from '../config/project'
import type { DataMode } from '../contexts/resourcesContext'
import type { ThemePreference } from '../contexts/themeContext'
import { initialResources } from '../data/resources'
import { useTheme } from '../hooks/useTheme'
import { cn } from '../lib/utils'
import { promptInstall, useInstallState } from '../pwa'
import AssistantSettingsPage from './AssistantSettingsPage'
import { assistantManagementOrigin } from '../config/assistantManagement'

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

type Section = 'account' | 'data' | 'about' | 'assistants' | null

/**
 * 3.2 我的：账号卡片 + 分组设置列表。
 * 技术性说明（数据库模式、版本、技术栈、临时资源）移入二级页面，
 * 一级页面只保留能直接操作或一跳可达的条目。
 */
export default function SettingsPage({ mode, userEmail, onResetDemo, onSignOut }: SettingsPageProps) {
  const isDemo = mode === 'demo'
  const { preference, resolved, setPreference } = useTheme()
  const [section, setSection] = useState<Section>(null)

  if (section === 'assistants') return <AssistantSettingsPage onBack={() => setSection(null)} />

  if (section) {
    return (
      <SectionPage
        section={section}
        isDemo={isDemo}
        userEmail={userEmail}
        resolved={resolved}
        onResetDemo={onResetDemo}
        onBack={() => setSection(null)}
      />
    )
  }

  return (
    <div className="space-y-3">
      <PageHeader title="我的" subtitle={isDemo ? '演示模式 · 无需登录' : '账号与偏好设置'} />

      <section className="prh-card flex items-center gap-3 p-3.5">
        <img src="/brand/xiaobai-default.png" alt="" width={56} height={56} className="size-14 rounded-2xl bg-brand-soft object-contain" />
        <div className="min-w-0 flex-1">
          <p className="break-all text-[15px] leading-5 font-semibold text-fg">
            {userEmail ?? '演示访客'}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[12px] leading-4 text-muted">
            <span
              aria-hidden="true"
              className={cn(
                'size-1.5 rounded-full',
                userEmail ? 'bg-brand' : 'bg-muted/60',
              )}
            />
            {userEmail ? '已登录 · Supabase Auth' : '本地演示数据'}
          </p>
        </div>
        {userEmail && (
          <Button variant="secondary" size="sm" aria-label="退出登录" onClick={onSignOut}>
            <LogOut className="size-4" strokeWidth={1.8} aria-hidden="true" />
            退出
          </Button>
        )}
      </section>

      <SectionGroup title="账号">
        <NavRow
          icon={UserRound}
          label="账号与资料"
          description={userEmail ?? '演示模式没有真实账号'}
          onClick={() => setSection('account')}
        />
      </SectionGroup>

      {!isDemo && userEmail && assistantManagementOrigin && (
        <SectionGroup title="AI 助手">
          <NavRow icon={Bot} label="AI 助手" description="管理助手连接与授权" onClick={() => setSection('assistants')} />
        </SectionGroup>
      )}
      <SectionGroup title="主题与外观" id="theme-heading">
        <div className="px-3.5 pt-2.5 pb-3">
          <div
            role="radiogroup"
            aria-label="主题偏好"
            className="grid grid-cols-3 gap-1 rounded-[10px] bg-subtle p-1"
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
                    'flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-[8px] text-[12px] font-medium transition-colors',
                    active
                      ? 'bg-surface text-accent shadow-sm'
                      : 'text-muted hover:text-fg',
                  )}
                >
                  <Icon className="size-4" strokeWidth={1.9} aria-hidden="true" />
                  {label}
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-[12px] leading-4 text-muted">
            当前生效：{resolved === 'dark' ? '深色' : '浅色'} · 偏好只保存在本设备。
          </p>
        </div>
      </SectionGroup>

      <SectionGroup title="安全与隐私">
        <NavRow
          icon={ShieldCheck}
          label="安全与隐私"
          description="登录状态、本地数据与演示数据重置"
          onClick={() => setSection('data')}
        />
      </SectionGroup>

      <SectionGroup title="关于">
        <NavRow
          icon={Info}
          label="关于 PRH"
          description={`版本 ${PROJECT.version} · ${PROJECT.stage}`}
          onClick={() => setSection('about')}
        />
      </SectionGroup>

      <p className="pt-1 text-center text-[11px] leading-4 text-muted">
        {PROJECT.fullName} · {PROJECT.subName}
      </p>
    </div>
  )
}

function SectionGroup({
  title,
  id,
  children,
}: {
  title: string
  id?: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-1.5 px-1 text-[12px] font-medium text-muted">
        {title}
      </h2>
      <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-surface">
        {children}
      </div>
    </section>
  )
}

function NavRow({
  icon: Icon,
  label,
  description,
  onClick,
}: {
  icon: typeof Sun
  label: string
  description: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-14 w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
    >
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-subtle text-muted"
      >
        <Icon className="size-4" strokeWidth={1.8} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] leading-5 font-medium text-fg">{label}</span>
        <span className="mt-0.5 block truncate text-[12px] leading-4 text-muted">{description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted" strokeWidth={1.8} aria-hidden="true" />
    </button>
  )
}

function SectionPage({
  section,
  isDemo,
  userEmail,
  resolved,
  onResetDemo,
  onBack,
}: {
  section: Exclude<Section, null | 'assistants'>
  isDemo: boolean
  userEmail: string | null
  resolved: 'light' | 'dark'
  onResetDemo: () => void
  onBack: () => void
}) {
  const installState = useInstallState()
  const installLabel =
    installState === 'standalone'
      ? '以独立窗口（standalone）运行'
      : installState === 'available'
        ? '可安装到桌面，入口在本页底部'
        : '当前环境未提供安装入口'

  const titles: Record<Exclude<Section, null | 'assistants'>, string> = {
    account: '账号与资料',
    data: '安全与隐私',
    about: '关于 PRH',
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onBack}
          aria-label="返回设置"
          className="-ml-1.5 grid size-11 shrink-0 place-items-center rounded-[10px] text-muted transition-colors hover:bg-subtle hover:text-fg"
        >
          <ArrowLeft className="size-5" strokeWidth={2} aria-hidden="true" />
        </button>
        <h1 className="truncate text-[21px] leading-7 font-semibold tracking-tight text-fg">
          {titles[section]}
        </h1>
      </div>

      <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-surface">
        {section === 'account' && (
          <>
            <InfoRow label="登录邮箱" value={userEmail ?? '演示模式没有真实账号'} />
            <InfoRow label="登录状态" value={userEmail ? '已登录' : '未登录'} />
            <InfoRow
              label="身份认证"
              value={isDemo ? '演示模式不连接 Supabase' : 'Supabase Auth，登录状态会自动恢复'}
            />
          </>
        )}

        {section === 'data' && (
          <>
            <InfoRow
              label="数据来源"
              value={
                isDemo
                  ? `演示数据（${initialResources.length} 条），只存在于当前页面`
                  : 'Supabase 数据库，按账号隔离'
              }
            />
            <InfoRow label="本地存储" value="主题偏好与待确认的创建请求保存在本设备" />
            <InfoRow label="登录状态" value={userEmail ? '已登录，可在上一页退出' : '未登录（演示模式）'} />
            <div className="p-3.5">
              <p className="text-[12px] leading-4 text-muted">
                重置会把演示数据恢复到初始状态，刷新页面也会恢复。
              </p>
              <Button variant="secondary" size="sm" className="mt-2.5" onClick={onResetDemo}>
                <RotateCcw className="size-4" strokeWidth={1.9} aria-hidden="true" />
                恢复演示数据
              </Button>
            </div>
          </>
        )}

        {section === 'about' && (
          <>
            <InfoRow label="产品" value={`${PROJECT.fullName} · ${PROJECT.subName}`} />
            <InfoRow label="版本" value={`${PROJECT.version} · ${PROJECT.stage}`} />
            <InfoRow label="数据模式" value={isDemo ? '演示模式（未连接数据库）' : '已连接 Supabase'} />
            <InfoRow label="技术栈" value={PROJECT.stack.join(' · ')} />
            <InfoRow label="当前主题" value={resolved === 'dark' ? '深色' : '浅色'} />
            <InfoRow label="安装方式" value={installLabel} />
            <InfoRow
              label="离线能力"
              value="仅缓存应用界面与静态资源，是基础离线提示，不是完整离线应用"
            />
            <div className="p-3.5">
              <p className="text-[12px] leading-4 text-muted">
                安装到桌面后可像普通 App 一样独立打开（standalone 窗口）。断网时：已打开的页面可以继续查看
                （内容可能不是最新），刷新或重新打开会回到离线提示页；
                不支持离线新建、修改、删除，也不会自动同步。
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-2.5"
                onClick={() => void promptInstall()}
                disabled={installState !== 'available'}
                data-pwa-install="true"
              >
                <Download className="size-4" strokeWidth={1.9} aria-hidden="true" />
                {installState === 'standalone'
                  ? '已在独立窗口运行'
                  : installState === 'available'
                    ? '安装到桌面'
                    : '当前浏览器未提供安装入口'}
              </Button>
              <p className="mt-1.5 text-[11px] leading-4 text-muted">
                Chrome / Edge 需通过 HTTPS 或 localhost 访问才会出现安装能力。
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-[12px] leading-4 text-muted">
                品牌图标与 favicon 仍为临时方案，尚未使用正式设计稿。
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 px-3.5 py-2.5">
      <span className="shrink-0 text-[13px] text-muted">{label}</span>
      <span className="min-w-0 text-right text-[13px] leading-5 text-fg">{value}</span>
    </div>
  )
}

