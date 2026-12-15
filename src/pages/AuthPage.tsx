import { useState, type FormEvent, type ReactNode } from 'react'
import { AlertCircle, Database, Eye, EyeOff, LoaderCircle, LockKeyhole } from 'lucide-react'
import BrandMark from '../components/brand/BrandMark'
import Button from '../components/ui/Button'
import { Field, Input } from '../components/ui/Field'
import { PROJECT } from '../config/project'
import { useAuth } from '../hooks/useAuth'
import { getErrorMessage } from '../services/errors'
import { requestPasswordReset, updateRecoveredPassword } from '../services/passwordRecovery'

type AuthMode = 'signin' | 'signup'

interface AuthPageProps {
  onEnterDemo?: () => void
  passwordUpdated?: boolean
}

export default function AuthPage({ onEnterDemo, passwordUpdated }: AuthPageProps) {
  const { configured, setupIssues, signIn, signUp } = useAuth()

  if (!configured) {
    return <UnconfiguredAuth onEnterDemo={onEnterDemo} issues={setupIssues} />
  }

  return <AuthForm signIn={signIn} signUp={signUp} passwordUpdated={passwordUpdated} />
}

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <BrandMark size={38} />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-fg">PRH 小海豹团子</p>
        <p className="truncate text-[11px] text-muted">{PROJECT.summary}</p>
      </div>
    </div>
  )
}

function AuthShell({ children, welcome = false }: { children: ReactNode; welcome?: boolean }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
      <div
        className="prh-panel relative w-full max-w-sm p-6 sm:p-8"
      >
        {welcome ? (
          <div className="mb-3 flex flex-col items-center text-center">
            <img src="/brand/xiaobai-welcome.png" alt="" width={120} height={120} className="size-30 object-contain" />
            <p className="text-2xl font-bold tracking-tight text-fg">PRH</p>
            <p className="text-sm text-muted">个人资源中心</p>
          </div>
        ) : <Brand />}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  )
}

interface AuthFormProps {
  passwordUpdated?: boolean
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string) => Promise<{ requiresEmailConfirmation: boolean }>
}

function AuthForm({ signIn, signUp, passwordUpdated }: AuthFormProps) {
  const [mode, setMode] = useState<AuthMode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(passwordUpdated ? '密码已更新，请使用新密码登录。' : null)
  const [forgot, setForgot] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const switchMode = (next: AuthMode) => {
    setShowPassword(false)
    setMode(next)
    setError(null)
    setNotice(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setNotice(null)

    if (!email.includes('@')) {
      setError('请输入有效的邮箱地址。')
      return
    }
    if (password.length < 6) {
      setError('密码至少需要 6 位。')
      return
    }
    if (mode === 'signup' && password !== confirmPassword) {
      setError('两次输入的密码不一致。')
      return
    }

    setSubmitting(true)
    try {
      if (mode === 'signup') {
        const result = await signUp(email, password)
        if (result.requiresEmailConfirmation) {
          setNotice(`注册成功。确认邮件已发送到 ${email.trim()}，点击邮件中的链接后再登录。`)
          setMode('signin')
          setPassword('')
          setConfirmPassword('')
        }
      } else {
        await signIn(email, password)
      }
    } catch (submitError) {
      setError(getErrorMessage(submitError, '操作失败，请稍后重试。'))
    } finally {
      setSubmitting(false)
    }
  }

  if (forgot) return <ForgotPassword initialEmail={email} onBack={() => setForgot(false)} />

  return (
    <AuthShell welcome>
      <h1 className="text-lg font-semibold tracking-tight text-fg">
        {mode === 'signin' ? '登录你的资源库' : '创建账号'}
      </h1>
      <p className="mt-1 text-xs leading-5 text-muted">
        账号只用于访问你自己的资源，登录状态会保存在当前浏览器。
      </p>

      <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-subtle p-1">
        <button
          type="button"
          onClick={() => switchMode('signin')}
          aria-pressed={mode === 'signin'}
          className={`rounded-lg py-2 text-xs font-medium transition ${
            mode === 'signin' ? 'bg-surface text-fg shadow-sm' : 'text-muted'
          }`}
        >
          登录
        </button>
        <button
          type="button"
          onClick={() => switchMode('signup')}
          aria-pressed={mode === 'signup'}
          className={`rounded-lg py-2 text-xs font-medium transition ${
            mode === 'signup' ? 'bg-surface text-fg shadow-sm' : 'text-muted'
          }`}
        >
          注册
        </button>
      </div>

      <form className="mt-4 space-y-3" onSubmit={handleSubmit} noValidate>
        <Field label="邮箱" htmlFor="auth-email" required>
          <Input
            id="auth-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />
        </Field>

        {mode === 'signin' && (
          <button type="button" className="text-sm font-medium text-accent underline"
            disabled={submitting} onClick={() => {
              setPassword('')
              setConfirmPassword('')
              setError(null)
              setNotice(null)
              setForgot(true)
            }}>
            忘记密码？
          </button>
        )}

        <Field label="密码" htmlFor="auth-password" required hint="至少 6 位字符">
          <div className="relative">
          <Input
            id="auth-password"
            type={showPassword ? 'text' : 'password'}
            className="pr-14"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••"
          />
          <button type="button" aria-label={showPassword ? '隐藏密码' : '显示密码'}
            aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}
            className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-muted hover:text-accent">
            {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
          </button>
          </div>
        </Field>

        {mode === 'signup' && (
          <Field label="确认密码" htmlFor="auth-confirm-password" required>
            <Input
              id="auth-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="••••••"
            />
          </Field>
        )}

        {error && (
          <p className="flex items-start gap-1.5 rounded-lg bg-danger-soft px-3 py-2 text-xs leading-5 text-danger">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} />
            {error}
          </p>
        )}

        {notice && (
          <p className="rounded-lg bg-brand-soft px-3 py-2 text-xs leading-5 text-accent">
            {notice}
          </p>
        )}

        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting && <LoaderCircle className="size-4 animate-spin" strokeWidth={2} />}
          {mode === 'signin' ? '登录' : '注册'}
        </Button>
      </form>

      <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-5 text-muted">
        <LockKeyhole className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} />
        未登录时不会加载任何私人资源；登录后只能读写自己的数据。
      </p>
    </AuthShell>
  )
}

function ForgotPassword({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    setSent(false)
    try {
      await requestPasswordReset(email)
      setSent(true)
    } catch (cause) {
      setError(getErrorMessage(cause, '暂时无法发送请求，请稍后重试。'))
    } finally {
      setSubmitting(false)
    }
  }

  return <AuthShell>
    <h1 className="text-lg font-semibold text-fg">找回密码</h1>
    <p className="mt-2 text-sm text-muted">请在发起请求的同一浏览器或 PRH 安卓应用中打开链接。</p>
    <form className="mt-4 space-y-3" onSubmit={submit}>
      <Field label="邮箱" htmlFor="recovery-email" required>
        <Input id="recovery-email" type="email" autoComplete="email" required maxLength={254}
          value={email} onChange={(event) => setEmail(event.target.value)} />
      </Field>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {sent && <p role="status" className="text-sm text-accent">请求已提交。如果该邮箱已注册且邮件可送达，你会收到重置链接。</p>}
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? '正在提交…' : '发送重置邮件'}
      </Button>
      <Button type="button" variant="secondary" className="w-full" disabled={submitting} onClick={onBack}>
        返回登录
      </Button>
    </form>
  </AuthShell>
}

export function PasswordRecoveryPage({
  status, onExit,
}: { status: 'checking' | 'ready' | 'invalid'; onExit: (updated: boolean) => void }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [updatedWithoutLogout, setUpdatedWithoutLogout] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status !== 'ready' || submitting || expired || updatedWithoutLogout) return
    if (password.length < 6 || password !== confirmation) {
      setError(password.length < 6 ? '密码至少需要 6 位。' : '两次输入的密码不一致。')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const result = await updateRecoveredPassword(password)
      if (result === 'updated') onExit(true)
      if (result === 'expired') setExpired(true)
      if (result === 'signout-failed') setUpdatedWithoutLogout(true)
    } catch (cause) {
      setError(getErrorMessage(cause, '暂时无法更新密码，请稍后重试。'))
    } finally {
      setSubmitting(false)
    }
  }

  return <AuthShell>
    <h1 className="text-lg font-semibold text-fg">重置密码</h1>
    {status === 'checking' && <p role="status" className="mt-3 text-sm text-muted">正在验证重置链接…</p>}
    {(status === 'invalid' || expired) && <p role="alert" className="mt-3 text-sm text-danger">
      重置链接无效、已过期或已使用。请返回并重新申请，在发起请求的同一浏览器或安卓应用中打开。
    </p>}
    {updatedWithoutLogout && <p role="alert" className="mt-3 text-sm text-danger">
      密码已更新，但退出原登录状态失败。请返回后退出原会话，再使用新密码登录。
    </p>}
    {status === 'ready' && !expired && !updatedWithoutLogout && <form className="mt-4 space-y-3" onSubmit={submit}>
      <Field label="新密码" htmlFor="reset-password" required hint="至少 6 位字符">
        <Input id="reset-password" type="password" autoComplete="new-password" required minLength={6}
          value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <Field label="确认新密码" htmlFor="reset-confirmation" required>
        <Input id="reset-confirmation" type="password" autoComplete="new-password" required
          value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
      </Field>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" className="w-full" disabled={submitting}>{submitting ? '正在更新…' : '更新密码'}</Button>
    </form>}
    {status !== 'checking' && <Button variant="secondary" className="mt-3 w-full"
      disabled={submitting} onClick={() => onExit(updatedWithoutLogout)}>返回</Button>}
  </AuthShell>
}

function UnconfiguredAuth({
  onEnterDemo,
  issues,
}: {
  onEnterDemo?: () => void
  issues: string[]
}) {
  return (
    <AuthShell>
      <span className="grid size-10 place-items-center rounded-full bg-warn-soft text-warn">
        <Database className="size-5" strokeWidth={1.8} />
      </span>
      <h1 className="mt-3 text-lg font-semibold tracking-tight text-fg">
        尚未配置 Supabase
      </h1>
      <p className="mt-1 text-xs leading-5 text-muted">
        应用没有检测到数据库配置，因此不会尝试连接或伪造数据。完成下面的步骤后即可注册登录。
      </p>

      {issues.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg bg-warn-soft px-3 py-2 text-[11px] leading-5 text-warn">
          {issues.map((issue) => (
            <li key={issue}>· {issue}</li>
          ))}
        </ul>
      )}

      <ol className="mt-4 space-y-2 text-xs leading-5 text-muted">
        <li>
          1. 复制 <code className="rounded bg-subtle px-1 py-0.5">.env.example</code> 为{' '}
          <code className="rounded bg-subtle px-1 py-0.5">.env.local</code>，填入项目 URL 与
          anon key。
        </li>
        <li>
          2. 按 <code className="rounded bg-subtle px-1 py-0.5">supabase/README.md</code>{' '}
          执行 Migration，并在 Authentication 中开启邮箱登录。
        </li>
        <li>3. 重启开发服务器后刷新本页。</li>
      </ol>

      <pre className="mt-3 overflow-x-auto rounded-lg bg-fg p-3 text-[11px] leading-5 text-bg">
        <code>{`VITE_SUPABASE_URL=…
VITE_SUPABASE_ANON_KEY=…`}</code>
      </pre>

      {onEnterDemo && (
        <Button variant="secondary" className="mt-4 w-full" onClick={onEnterDemo}>
          以演示模式浏览
        </Button>
      )}

      <p className="mt-3 text-[11px] leading-5 text-muted">
        演示模式使用内置 Mock 数据，不会写入数据库，刷新页面后恢复初始内容。
      </p>
    </AuthShell>
  )
}
