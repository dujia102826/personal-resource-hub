import { useEffect, useState, type ReactNode } from 'react'
import AddResourceDialog from '../components/AddResourceDialog'
import CategoryDialog from '../components/CategoryDialog'
import AppShell from '../components/layout/AppShell'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import Toast from '../components/ui/Toast'
import { useAuth } from '../hooks/useAuth'
import { useResources } from '../hooks/useResources'
import { getErrorMessage } from '../services/errors'
import CategoriesPage from '../pages/CategoriesPage'
import DashboardPage from '../pages/DashboardPage'
import FavoritesPage from '../pages/FavoritesPage'
import ResourceDetailPage from '../pages/ResourceDetailPage'
import ResourcesPage from '../pages/ResourcesPage'
import SettingsPage from '../pages/SettingsPage'
import type { PageId, Route } from '../types/navigation'
import type { NewCategory, NewResource } from '../types/resource'

interface ToastState {
  message: string
  tone: 'default' | 'error'
}

export default function Workspace() {
  const {
    mode,
    status,
    error,
    resources,
    categories,
    refresh,
    addResource,
    toggleFavorite,
    createCategory,
    resetDemoData,
  } = useResources()
  const { userEmail, signOut } = useAuth()

  const [route, setRoute] = useState<Route>({ page: 'dashboard' })
  const [returnTo, setReturnTo] = useState<Route>({ page: 'resources' })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)

  const currentPage: PageId = route.page === 'detail' ? 'resources' : route.page

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [route])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const showToast = (message: string, tone: ToastState['tone'] = 'default') => {
    setToast({ message, tone })
  }

  const navigate = (page: PageId) => {
    setRoute({ page })
  }

  const openResource = (id: string) => {
    setReturnTo(route)
    setRoute({ page: 'detail', resourceId: id })
  }

  const closeDetail = () => {
    setRoute(returnTo.page === 'detail' ? { page: 'resources' } : returnTo)
  }

  const handleCreate = async (input: NewResource) => {
    const created = await addResource(input)
    setDialogOpen(false)
    showToast(`已添加「${created.title}」`)
  }

  const handleCreateCategory = async (input: NewCategory) => {
    const created = await createCategory(input)
    setCategoryDialogOpen(false)
    showToast(`已创建分类「${created.name}」`)
  }

  const handleToggleFavorite = async (id: string) => {
    try {
      await toggleFavorite(id)
    } catch (favoriteError) {
      showToast(getErrorMessage(favoriteError, '更新收藏状态失败。'), 'error')
    }
  }

  const handleSignOut = async () => {
    try {
      await signOut()
    } catch (signOutError) {
      showToast(getErrorMessage(signOutError, '退出登录失败。'), 'error')
    }
  }

  let content: ReactNode

  if (status === 'loading') {
    content = <LoadingState label="正在加载你的资源…" />
  } else if (status === 'error') {
    content = <ErrorState message={error ?? '加载数据失败。'} onRetry={() => void refresh()} />
  } else {
    switch (route.page) {
      case 'dashboard':
        content = (
          <DashboardPage
            resources={resources}
            categories={categories}
            onOpenResource={openResource}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
            onAddResource={() => setDialogOpen(true)}
            onNavigate={navigate}
          />
        )
        break

      case 'resources':
        content = (
          <ResourcesPage
            key={route.categoryId ?? 'all'}
            resources={resources}
            categories={categories}
            initialCategoryId={route.categoryId}
            onOpenResource={openResource}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
            onAddResource={() => setDialogOpen(true)}
          />
        )
        break

      case 'categories':
        content = (
          <CategoriesPage
            categories={categories}
            resources={resources}
            onOpenCategory={(categoryId) => setRoute({ page: 'resources', categoryId })}
            onNewCategory={() => setCategoryDialogOpen(true)}
          />
        )
        break

      case 'favorites':
        content = (
          <FavoritesPage
            resources={resources}
            categories={categories}
            onOpenResource={openResource}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
            onAddResource={() => setDialogOpen(true)}
            onBrowseResources={() => navigate('resources')}
          />
        )
        break

      case 'settings':
        content = (
          <SettingsPage
            mode={mode}
            userEmail={userEmail}
            onResetDemo={() => {
              resetDemoData()
              showToast('已恢复演示数据')
            }}
            onSignOut={() => void handleSignOut()}
          />
        )
        break

      case 'detail': {
        const resource = resources.find((item) => item.id === route.resourceId)
        content = resource ? (
          <ResourceDetailPage
            resource={resource}
            category={categories.find((category) => category.id === resource.categoryId)}
            onBack={closeDetail}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
          />
        ) : (
          <div className="mx-auto max-w-md py-16 text-center">
            <h1 className="text-lg font-semibold text-slate-900">资源不存在</h1>
            <p className="mt-2 text-sm text-slate-500">
              这条资源可能已被删除，或不属于当前账号。
            </p>
            <div className="mt-4 flex justify-center">
              <Button onClick={() => navigate('resources')}>返回资源列表</Button>
            </div>
          </div>
        )
        break
      }
    }
  }

  return (
    <>
      <AppShell
        currentPage={currentPage}
        onNavigate={navigate}
        onAddResource={() => setDialogOpen(true)}
      >
        {content}
      </AppShell>

      {dialogOpen && (
        <AddResourceDialog
          open
          categories={categories}
          onClose={() => setDialogOpen(false)}
          onSubmit={handleCreate}
        />
      )}

      {categoryDialogOpen && (
        <CategoryDialog
          open
          onClose={() => setCategoryDialogOpen(false)}
          onSubmit={handleCreateCategory}
        />
      )}

      {toast && <Toast message={toast.message} tone={toast.tone} />}
    </>
  )
}