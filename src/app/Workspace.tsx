import { useEffect, useRef, useState, type ReactNode } from 'react'
import AddResourceDialog from '../components/AddResourceDialog'
import CategoryDialog from '../components/CategoryDialog'
import AppShell from '../components/layout/AppShell'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import Modal from '../components/ui/Modal'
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
import type { Category, NewCategory, NewResource, Resource } from '../types/resource'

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
    updateResource,
    deleteResource,
    updateCategory,
    deleteCategory,
    toggleFavorite,
    createCategory,
    resetDemoData,
  } = useResources()
  const { userEmail, signOut } = useAuth()

  const [route, setRoute] = useState<Route>({ page: 'dashboard' })
  const [returnTo, setReturnTo] = useState<Route>({ page: 'resources' })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingResource, setEditingResource] = useState<Resource | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Resource | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const deletePendingRef = useRef(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)
  const [deleteCategoryTarget, setDeleteCategoryTarget] = useState<Category | null>(null)
  const [deleteCategoryPending, setDeleteCategoryPending] = useState(false)
  const [deleteCategoryError, setDeleteCategoryError] = useState<string | null>(null)
  const deleteCategoryPendingRef = useRef(false)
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

  const handleUpdate = async (input: NewResource) => {
    if (!editingResource) return

    const updated = await updateResource(editingResource.id, input)
    setEditingResource(null)
    showToast(`已更新「${updated.title}」`)
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deletePendingRef.current) return

    deletePendingRef.current = true
    setDeletePending(true)
    setDeleteError(null)
    try {
      const deletedTitle = deleteTarget.title
      await deleteResource(deleteTarget.id)
      setDeleteTarget(null)
      setRoute({ page: 'resources' })
      showToast(`已删除「${deletedTitle}」`)
    } catch (deleteFailure) {
      setDeleteError(getErrorMessage(deleteFailure, '删除资源失败，请稍后重试。'))
    } finally {
      deletePendingRef.current = false
      setDeletePending(false)
    }
  }

  const closeDeleteDialog = () => {
    if (deletePendingRef.current) return
    setDeleteTarget(null)
    setDeleteError(null)
  }

  const handleCreateCategory = async (input: NewCategory) => {
    const created = await createCategory(input)
    setCategoryDialogOpen(false)
    showToast(`已创建分类「${created.name}」`)
  }

  const handleUpdateCategory = async (input: NewCategory) => {
    if (!editingCategory) return

    const updated = await updateCategory(editingCategory.id, input)
    setEditingCategory(null)
    showToast(`已更新分类「${updated.name}」`)
  }

  const handleConfirmDeleteCategory = async () => {
    if (!deleteCategoryTarget || deleteCategoryPendingRef.current) return

    deleteCategoryPendingRef.current = true
    setDeleteCategoryPending(true)
    setDeleteCategoryError(null)
    try {
      const deletedName = deleteCategoryTarget.name
      const deletedId = deleteCategoryTarget.id
      await deleteCategory(deletedId)
      if (route.page === 'resources' && route.categoryId === deletedId) {
        setRoute({ page: 'resources' })
      }
      setDeleteCategoryTarget(null)
      showToast(`已删除分类「${deletedName}」`)
    } catch (deleteFailure) {
      setDeleteCategoryError(
        getErrorMessage(deleteFailure, '删除分类失败，请稍后重试。'),
      )
    } finally {
      deleteCategoryPendingRef.current = false
      setDeleteCategoryPending(false)
    }
  }

  const closeDeleteCategoryDialog = () => {
    if (deleteCategoryPendingRef.current) return
    setDeleteCategoryTarget(null)
    setDeleteCategoryError(null)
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
            onEditCategory={setEditingCategory}
            onDeleteCategory={(target) => {
              setDeleteCategoryError(null)
              setDeleteCategoryTarget(target)
            }}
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
            onEdit={setEditingResource}
            onDelete={(target) => {
              setDeleteError(null)
              setDeleteTarget(target)
            }}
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

      {(dialogOpen || editingResource) && (
        <AddResourceDialog
          key={editingResource?.id ?? 'create'}
          open
          categories={categories}
          mode={editingResource ? 'edit' : 'create'}
          initialResource={editingResource ?? undefined}
          onClose={() => {
            setDialogOpen(false)
            setEditingResource(null)
          }}
          onSubmit={editingResource ? handleUpdate : handleCreate}
        />
      )}

      {deleteTarget && (
        <Modal
          open
          title="删除资源"
          description="删除后无法恢复，请确认。"
          onClose={closeDeleteDialog}
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={closeDeleteDialog} disabled={deletePending}>
                取消
              </Button>
              <Button
                className="bg-rose-600 hover:bg-rose-700"
                onClick={() => void handleConfirmDelete()}
                disabled={deletePending}
              >
                {deletePending ? '删除中…' : '确认删除'}
              </Button>
            </div>
          }
        >
          <p className="text-sm leading-6 text-slate-700">
            确定删除「<span className="font-medium">{deleteTarget.title}</span>」吗？
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            关联的标签关系和附件元数据会一并删除；标签本身会保留。
          </p>
          {deleteError && (
            <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
              {deleteError}
            </p>
          )}
        </Modal>
      )}

      {(categoryDialogOpen || editingCategory) && (
        <CategoryDialog
          key={editingCategory?.id ?? 'create'}
          open
          mode={editingCategory ? 'edit' : 'create'}
          initialCategory={editingCategory ?? undefined}
          onClose={() => {
            setCategoryDialogOpen(false)
            setEditingCategory(null)
          }}
          onSubmit={editingCategory ? handleUpdateCategory : handleCreateCategory}
        />
      )}

      {deleteCategoryTarget && (
        <Modal
          open
          title="删除分类"
          description="删除后无法恢复，请确认。"
          onClose={closeDeleteCategoryDialog}
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="secondary"
                onClick={closeDeleteCategoryDialog}
                disabled={deleteCategoryPending}
              >
                取消
              </Button>
              <Button
                className="bg-rose-600 hover:bg-rose-700"
                onClick={() => void handleConfirmDeleteCategory()}
                disabled={deleteCategoryPending}
              >
                {deleteCategoryPending ? '删除中…' : '确认删除'}
              </Button>
            </div>
          }
        >
          <p className="text-sm leading-6 text-slate-700">
            确定删除「<span className="font-medium">{deleteCategoryTarget.name}</span>」吗？
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            当前有{' '}
            {resources.filter((resource) => resource.categoryId === deleteCategoryTarget.id).length}{' '}
            条资源使用这个分类。
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            删除分类不会删除这些资源，它们会保留并变为未分类。
          </p>
          {deleteCategoryError && (
            <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
              {deleteCategoryError}
            </p>
          )}
        </Modal>
      )}

      {toast && <Toast message={toast.message} tone={toast.tone} />}
    </>
  )
}