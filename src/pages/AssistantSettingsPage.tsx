import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Copy, Plus } from 'lucide-react'
import Button from '../components/ui/Button'
import { Field, Input } from '../components/ui/Field'
import { useAuth } from '../hooks/useAuth'
import { assistantManagementOrigin as origin } from '../config/assistantManagement'
const endpoint = '/v1/account/assistant-connections'
const availableScopes = [
  ['categories:read', '读取已有分类'],
  ['resources:create', '保存资源'],
  ['resources:organize:preview', '预览整理建议'],
] as const

interface Connection {
  id: string
  name: string
  scopes: string[]
  expiresAt: number
  revokedAt?: number | null
}

export default function AssistantSettingsPage({ onBack }: { onBack: () => void }) {
  const { session } = useAuth()
  const accessToken = session?.access_token
  const [connections, setConnections] = useState<Connection[]>([])
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>(['categories:read', 'resources:create'])
  const [issuedToken, setIssuedToken] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const request = useCallback(async (path: string, init?: RequestInit) => {
    if (!origin || !accessToken) throw Error('需要登录')
    const headers = new Headers(init?.headers)
    headers.set('authorization', 'Bearer ' + accessToken)
    const response = await fetch(origin + path, { ...init, headers, redirect: 'error' })
    if (!response.ok) throw Error('请求失败')
    return response
  }, [accessToken])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    void request(endpoint, { signal: controller.signal }).then(r => r.json()).then(body => {
      if (active) { setConnections(body.connections); setLoading(false); setError('') }
    }).catch(() => {
      if (active) { setError('加载助手连接失败，请返回后重试。'); setLoading(false) }
    })
    return () => { active = false; controller.abort() }
  }, [request])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || !name.trim() || !scopes.length) return
    setSubmitting(true); setError(''); setStatus(''); setIssuedToken('')
    try {
      const response = await request(endpoint, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), scopes }),
      })
      const { token, ...connection } = await response.json()
      setConnections(current => [connection, ...current])
      setIssuedToken(token)
      setName('')
    } catch { setError('无法创建助手连接，请稍后重试。') }
    finally { setSubmitting(false) }
  }

  async function revoke(id: string) {
    if (submitting || !window.confirm('撤销后，这个助手将无法访问你的资源库。确定撤销？')) return
    setSubmitting(true); setError(''); setStatus(''); setIssuedToken('')
    try {
      await request(endpoint + '/' + encodeURIComponent(id), { method: 'DELETE' })
      setConnections(current => current.map(row => row.id === id ? { ...row, revokedAt: Date.now() } : row))
      setStatus('已撤销授权。')
    } catch { setError('撤销失败，请刷新后重试。') }
    finally { setSubmitting(false) }
  }

  return (
    <section className="space-y-4">
      <Button variant="ghost" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" />返回</Button>
      <h1 className="text-2xl font-semibold text-fg">AI 助手</h1>
      <form onSubmit={create} className="prh-card space-y-4 p-4">
        <Field label="助手名称" htmlFor="assistant-name" required>
          <Input id="assistant-name" value={name} onChange={event => setName(event.target.value)} maxLength={60} required />
        </Field>
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium text-fg">允许这个助手执行</legend>
          {availableScopes.map(([scope, label]) => (
            <label className="flex min-h-11 items-center gap-3 text-sm text-fg" key={scope}>
              <input type="checkbox" checked={scopes.includes(scope)} onChange={event => {
                setScopes(current => event.target.checked ? [...current, scope] : current.filter(item => item !== scope))
              }} />
              {label}
            </label>
          ))}
        </fieldset>
        <Button type="submit" disabled={submitting || !name.trim() || !scopes.length}>
          <Plus size={18} aria-hidden="true" />创建连接
        </Button>
      </form>
      {issuedToken && (
        <section className="prh-card space-y-3 p-4">
          <h2 className="font-semibold">连接凭据</h2>
          <p className="text-sm text-muted">只显示一次。请填入你信任的助手的凭据设置。</p>
          <code className="block break-all text-sm">{issuedToken}</code>
          <Button variant="secondary" onClick={async () => {
            try {
              await navigator.clipboard.writeText(issuedToken)
              setStatus('凭据已复制。')
            } catch { setError('无法自动复制，请手动选择并复制。') }
          }}><Copy size={16} aria-hidden="true" />复制凭据</Button>
        </section>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {status && <p role="status" className="text-sm text-muted">{status}</p>}
      <h2 className="font-semibold">已创建的连接</h2>
      {loading ? <p role="status" className="text-sm text-muted">正在加载连接…</p> :
        connections.length === 0 ? <p className="text-sm text-muted">还没有助手连接。</p> :
          <ul className="space-y-2">{connections.map(connection => {
            const expired = connection.expiresAt <= now
            return (
              <li key={connection.id} className="prh-card flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="break-words font-medium">{connection.name}</p>
                  <p className="text-sm text-muted">{connection.revokedAt ? '已撤销' : expired ? '已到期' :
                    '到期 ' + new Date(connection.expiresAt).toLocaleDateString('zh-CN')}</p>
                  <p className="text-xs text-muted">{availableScopes.filter(([scope]) => connection.scopes.includes(scope))
                    .map(([, label]) => label).join('、')}</p>
                </div>
                {!connection.revokedAt && !expired &&
                  <Button variant="secondary" onClick={() => void revoke(connection.id)} disabled={submitting}>撤销授权</Button>}
              </li>
            )
          })}</ul>}
    </section>
  )
}
