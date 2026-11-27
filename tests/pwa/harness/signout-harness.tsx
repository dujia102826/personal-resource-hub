/**
 * 退出登录集成测试夹具（3.2-B2.1）
 *
 * 目标：在真实 Workspace 上验证「退出登录」这条没有弹窗保护的写操作是否真的接入了
 * pending 保护机制（而不是靠测试脚本手写 dataset）。
 *
 * - 不使用真实认证：AuthContext 由本夹具提供模拟已登录会话。
 * - 不连接 Supabase：Resources/Auth 的写方法都是本地 Promise。
 * - signOut 的延迟与失败由 window.__signoutState 控制，便于观察进行中的状态。
 */
import { createRoot } from 'react-dom/client'
import Workspace from '../../../src/app/Workspace'
import { AuthContext, type AuthContextValue } from '../../../src/contexts/authContext'
import {
  ResourcesContext,
  type ResourcesContextValue,
} from '../../../src/contexts/resourcesContext'
import { isInteractionBusy } from '../../../src/pwa/updateManager'
import ThemeProvider from '../../../src/theme/ThemeProvider'
import type { Category, Resource, Tag } from '../../../src/types/resource'
import '../../../src/index.css'

interface SignOutState {
  delayMs: number
  mode: 'ok' | 'reject'
  calls: number
  pending: number
}

const state: SignOutState = { delayMs: 0, mode: 'ok', calls: 0, pending: 0 }

const session = {
  user: { id: 'test-user', email: 'tester@example.test' },
} as unknown as AuthContextValue['session']

const resource: Resource = {
  id: 'resource-1',
  title: '集成测试用资源',
  url: 'https://example.test/resource',
  type: 'article',
  description: '退出登录夹具里的示例资源',
  categoryId: 'category-1',
  tags: ['fixture'],
  note: '',
  createdAt: new Date('2026-01-01T00:00:00Z').toISOString(),
  favorite: false,
}

const category: Category = {
  id: 'category-1',
  name: '夹具分类',
  description: '退出登录夹具里的示例分类',
  accent: 'indigo',
}

const tag: Tag = { id: 'tag-1', name: 'fixture' }

const asyncNoop = () => Promise.resolve()

const resourcesValue: ResourcesContextValue = {
  mode: 'demo',
  status: 'ready',
  error: null,
  resources: [resource],
  categories: [category],
  tags: [tag],
  tagSyncError: null,
  tagSyncRetrying: false,
  reloadTags: asyncNoop,
  refresh: asyncNoop,
  addResource: () => Promise.resolve({ resource, tagsSynced: true }),
  updateResource: () => Promise.resolve(resource),
  deleteResource: asyncNoop,
  toggleFavorite: asyncNoop,
  createCategory: () => Promise.resolve(category),
  updateCategory: () => Promise.resolve(category),
  deleteCategory: asyncNoop,
  createTag: () => Promise.resolve(tag),
  renameTag: () => Promise.resolve(tag),
  deleteTag: asyncNoop,
  resetDemoData: () => {},
}

const authValue: AuthContextValue = {
  configured: false,
  initializing: false,
  session,
  userEmail: 'tester@example.test',
  setupIssues: [],
  signIn: asyncNoop,
  signUp: () => Promise.resolve({ requiresEmailConfirmation: false }),
  signOut: () =>
    new Promise<void>((resolve, reject) => {
      state.calls += 1
      state.pending += 1
      const snapshotMode = state.mode
      const delay = state.delayMs
      setTimeout(() => {
        state.pending -= 1
        if (snapshotMode === 'reject') {
          reject(new Error('模拟退出登录失败'))
          return
        }
        resolve()
      }, delay)
    }),
}

const readFlag = () => document.documentElement.dataset.prhPending ?? null

declare global {
  interface Window {
    __harness: {
      readFlag: () => string | null
      busy: () => boolean
      state: SignOutState
      setMode: (mode: 'ok' | 'reject', delayMs: number) => void
    }
  }
}

window.__harness = {
  readFlag,
  busy: () => isInteractionBusy(),
  state,
  setMode: (mode, delayMs) => {
    state.mode = mode
    state.delayMs = delayMs
  },
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <AuthContext.Provider value={authValue}>
      <ResourcesContext.Provider value={resourcesValue}>
        <Workspace />
      </ResourcesContext.Provider>
    </AuthContext.Provider>
  </ThemeProvider>,
)

window.__harnessReady = true