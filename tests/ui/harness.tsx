import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import AddResourceDialog from '../../src/components/AddResourceDialog'
import { DataServiceError, ResourceCreateAmbiguousError } from '../../src/services/errors'
import type { NewResource } from '../../src/types/resource'

type Mode = 'hold' | 'resolve' | 'ambiguous' | 'definitive' | 'def-42501' | 'def-23503' | 'pt409'
type Call = { userId: string; payload: NewResource; requestId?: string }

let pendingResolve: (() => void) | null = null
let pendingReject: ((error: unknown) => void) | null = null
const calls: Call[] = []
let setModeExternal: ((mode: Mode) => void) | null = null
let setUserExternal: ((id: string) => void) | null = null

function Harness() {
  const [open, setOpen] = useState(true)
  const [mode, setMode] = useState<Mode>('hold')
  const [userId, setUserId] = useState(
    new URLSearchParams(window.location.search).get('user') ?? 'user-a',
  )
  const activeUserIdRef = useRef(userId)

  useEffect(() => {
    activeUserIdRef.current = userId
    setModeExternal = setMode
    setUserExternal = setUserId
  }, [userId])

  const closeIfCurrent = (requestUserId: string) => {
    if (activeUserIdRef.current === requestUserId) setOpen(false)
  }

  const onSubmit = (payload: NewResource, requestId?: string) => {
    calls.push({ userId, payload, requestId })
    if (mode === 'resolve') {
      return Promise.resolve()
    }
    if (mode === 'ambiguous') {
      return Promise.reject(new ResourceCreateAmbiguousError())
    }
    if (mode === 'definitive') {
      return Promise.reject(new DataServiceError('确定失败', '22023'))
    }
    if (mode === 'def-42501') {
      return Promise.reject(new DataServiceError('没有权限', '42501'))
    }
    if (mode === 'def-23503') {
      return Promise.reject(new DataServiceError('分类不存在', '23503'))
    }
    if (mode === 'pt409') {
      return Promise.reject(
        new DataServiceError('该请求标识已有不同内容的资源，请先核对已有资源，或明确放弃本次创建。', 'PT409'),
      )
    }
    return new Promise<void>((resolve, reject) => {
      pendingResolve = () => {
        resolve()
      }
      pendingReject = reject
    })
  }

  return (
    <div>
      <div id="status">{open ? 'open' : 'closed'}</div>
      {!open && (
        <button id="reopen" type="button" onClick={() => setOpen(true)}>
          reopen
        </button>
      )}
      {open && (
        <AddResourceDialog
          key={`${userId}:create`}
          open
          userId={userId}
          categories={[]}
          onClose={() => closeIfCurrent(userId)}
          onSubmit={onSubmit}
        />
      )}
      <button id="set-user-b" type="button" onClick={() => setUserId('user-b')}>
        user-b
      </button>
      <button id="set-mode-hold" type="button" onClick={() => setMode('hold')}>
        hold
      </button>
      <button id="set-mode-resolve" type="button" onClick={() => setMode('resolve')}>
        resolve
      </button>
      <button id="set-mode-ambiguous" type="button" onClick={() => setMode('ambiguous')}>
        ambiguous
      </button>
      <button id="set-mode-definitive" type="button" onClick={() => setMode('definitive')}>
        definitive
      </button>
      <button id="set-mode-def-42501" type="button" onClick={() => setMode('def-42501')}>
        42501
      </button>
      <button id="set-mode-def-23503" type="button" onClick={() => setMode('def-23503')}>
        23503
      </button>
      <button id="set-mode-pt409" type="button" onClick={() => setMode('pt409')}>
        PT409
      </button>
      <button
        id="disable-crypto"
        type="button"
        onClick={() => {
          Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true })
        }}
      >
        disable crypto
      </button>
    </div>
  )
}

export default Harness

const root = createRoot(document.getElementById('root')!)
root.render(<Harness />)

;(window as unknown as { __harness: unknown }).__harness = {
  calls,
  resolve: () => pendingResolve?.(),
  reject: () => pendingReject?.(new Error('rejected')),
  setMode: (mode: Mode) => setModeExternal?.(mode),
  setUser: (id: string) => setUserExternal?.(id),
}
