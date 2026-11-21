import { useState, type FormEvent, type ReactNode } from 'react'
import { AlertCircle, Database, LoaderCircle, LockKeyhole } from 'lucide-react'
import Button from '../components/ui/Button'
import { Field, Input } from '../components/ui/Field'
import { PROJECT } from '../config/project'
import { useAuth } from '../hooks/useAuth'
import { getErrorMessage } from '../services/errors'

type AuthMode = 'signin' | 'signup'

interface AuthPageProps {
  onEnterDemo?: () => void
}

export default function AuthPage({ onEnterDemo }: AuthPageProps) {
  const { configured, setupIssues, signIn, signUp } = useAuth()

  if (!configured) {
    return <UnconfiguredAuth onEnterDemo={onEnterDemo} issues={setupIssues} />
  }

  return <AuthForm signIn={signIn} signUp={signUp} />
}

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="grid size-9 place-items-center rounded-xl bg-slate-900 text-xs font-semibold text-white"
      >
        {PROJECT.shortName}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900">{PROJECT.name}</p>
        <p className="truncate text-[11px] text-slate-500">{PROJECT.summary}</p>
      </div>
    </div>
  )
}

function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-slate-50 via-white to-indigo-50/60 px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
        <Brand />
        <div className="mt-6">{children}</div>
      </div>
    </div>
  )
}

interface AuthFormProps {
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string) => Promise<{ requiresEmailConfirmation: boolean }>
}

function AuthForm({ signIn, signUp }: AuthFormProps) {
  const [mode, setMode] = useState<AuthMode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const switchMode = (next: AuthMode) => {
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

  return (
    <AuthShell>
      <h1 className="text-lg font-semibold tracking-tight text-slate-900">
        {mode === 'signin' ? '登录你的资源库' : '创建账号'}
      </h1>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        账号只用于访问你自己的资源，登录状态会保存在当前浏览器。
      </p>

      <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => switchMode('signin')}
          aria-pressed={mode === 'signin'}
          className={`rounded-md py-1.5 text-xs font-medium transition ${
            mode === 'signin' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
          }`}
        >
          登录
        </button>
        <button
          type="button"
          onClick={() => switchMode('signup')}
          aria-pressed={mode === 'signup'}
          className={`rounded-md py-1.5 text-xs font-medium transition ${
            mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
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

        <Field label="密码" htmlFor="auth-password" required hint="至少 6 位字符">
          <Input
            id="auth-password"
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••"
          />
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
          <p className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} />
            {error}
          </p>
        )}

        {notice && (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-700">
            {notice}
          </p>
        )}

        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting && <LoaderCircle className="size-4 animate-spin" strokeWidth={2} />}
          {mode === 'signin' ? '登录' : '注册'}
        </Button>
      </form>

      <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-5 text-slate-400">
        <LockKeyhole className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} />
        未登录时不会加载任何私人资源；登录后只能读写自己的数据。
      </p>
    </AuthShell>
  )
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
      <span className="grid size-10 place-items-center rounded-full bg-amber-50 text-amber-600">
        <Database className="size-5" strokeWidth={1.8} />
      </span>
      <h1 className="mt-3 text-lg font-semibold tracking-tight text-slate-900">
        尚未配置 Supabase
      </h1>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        应用没有检测到数据库配置，因此不会尝试连接或伪造数据。完成下面的步骤后即可注册登录。
      </p>

      {issues.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800">
          {issues.map((issue) => (
            <li key={issue}>· {issue}</li>
          ))}
        </ul>
      )}

      <ol className="mt-4 space-y-2 text-xs leading-5 text-slate-600">
        <li>
          1. 复制 <code className="rounded bg-slate-100 px-1 py-0.5">.env.example</code> 为{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5">.env.local</code>，填入项目 URL 与
          anon key。
        </li>
        <li>
          2. 按 <code className="rounded bg-slate-100 px-1 py-0.5">supabase/README.md</code>{' '}
          执行 Migration，并在 Authentication 中开启邮箱登录。
        </li>
        <li>3. 重启开发服务器后刷新本页。</li>
      </ol>

      <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-5 text-slate-100">
        <code>{`VITE_SUPABASE_URL=…
VITE_SUPABASE_ANON_KEY=…`}</code>
      </pre>

      {onEnterDemo && (
        <Button variant="secondary" className="mt-4 w-full" onClick={onEnterDemo}>
          以演示模式浏览
        </Button>
      )}

      <p className="mt-3 text-[11px] leading-5 text-slate-400">
        演示模式使用内置 Mock 数据，不会写入数据库，刷新页面后恢复初始内容。
      </p>
    </AuthShell>
  )
}