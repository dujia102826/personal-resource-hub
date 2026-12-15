import { useEffect, useRef, useState, type ReactNode } from 'react'
import AddResourceDialog from '../components/AddResourceDialog'
import { trackPendingOperation } from './pendingOperations'
import CategoryDialog from '../components/CategoryDialog'
import TagDialog from '../components/TagDialog'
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
import type { Category, NewCategory, NewResource, Resource, Tag } from '../types/resource'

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
    tags,
    createTag,
    renameTag,
    deleteTag,
    tagSyncError,
    tagSyncRetrying,
    reloadTags,
    resetDemoData,
  } = useResources()
  const { userEmail, session, signOut } = useAuth()
  const activeUserId = session?.user.id ?? (mode === 'demo' ? 'demo' : '')
  const activeUserIdRef = useRef(activeUserId)

  const [route, setRoute] = useState<Route>({ page: 'dashboard' })
  const [returnTo, setReturnTo] = useState<Route>({ page: 'resources' })
  const returnScroll = useRef<number | null>(null)
  const detailScroll = useRef(0)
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
  const [tagDialogOpen, setTagDialogOpen] = useState(false)
  const [renamingTag, setRenamingTag] = useState<Tag | null>(null)
  const [deleteTagTarget, setDeleteTagTarget] = useState<Tag | null>(null)
  const [deleteTagPending, setDeleteTagPending] = useState(false)
  const [deleteTagError, setDeleteTagError] = useState<string | null>(null)
  const deleteTagPendingRef = useRef(false)
  const [toast, setToast] = useState<ToastState | null>(null)

  const currentPage: PageId = route.page === 'detail' ? 'resources' : route.page

  useEffect(() => {
    activeUserIdRef.current = activeUserId
  }, [activeUserId])

  useEffect(() => {
    window.scrollTo({ top: returnScroll.current ?? 0 })
    returnScroll.current = null
  }, [route])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (route.page !== 'categories') return
    void reloadTags()
  }, [route.page, reloadTags])

  const showToast = (message: string, tone: ToastState['tone'] = 'default') => {
    setToast({ message, tone })
  }

  const navigate = (page: PageId) => {
    setRoute({ page })
  }

  const openResource = (id: string) => {
    detailScroll.current = window.scrollY
    setReturnTo(route)
    setRoute({ page: 'detail', resourceId: id })
  }

  const closeDetail = () => {
    returnScroll.current = detailScroll.current
    setRoute(returnTo.page === 'detail' ? { page: 'resources' } : returnTo)
  }

  /**
   * 3.2-B 离线守卫：断网时不接受任何写操作，直接给出明确错误，
   * 避免在离线状态下出现“已添加/已更新/已删除”这类虚假成功提示。
   */
  const ensureOnline = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('网络不可用，操作未提交。请恢复网络后重试。')
    }
  }

  const handleCreate = async (input: NewResource, requestId?: string) => {
    if (!requestId) throw new Error('缺少请求标识，无法创建资源。')
    ensureOnline()

    const requestUserId = activeUserId
    const { resource, tagsSynced } = await addResource(input, requestId)

    // 用户已经切换：旧请求可以完成，但不能关闭/覆盖新用户的弹窗。
    if (requestUserId !== activeUserIdRef.current) return

    // 创建弹窗由 AddResourceDialog 在确认本地清理成功后再关闭；
    // 清理失败时需要保持冻结，不能在这里提前关闭。

    if (tagsSynced) {
      showToast(`已添加「${resource.title}」`)
      return
    }

    showToast(
      `资源「${resource.title}」已保存，但标签列表同步失败，请到分类管理中重新加载。`,
      'error',
    )
  }

  const handleUpdate = async (input: NewResource) => {
    ensureOnline()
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
      ensureOnline()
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
    ensureOnline()
    const created = await createCategory(input)
    setCategoryDialogOpen(false)
    showToast(`已创建分类「${created.name}」`)
  }

  const handleUpdateCategory = async (input: NewCategory) => {
    ensureOnline()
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
      ensureOnline()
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

  const handleCreateTag = async (name: string) => {
    ensureOnline()
    const created = await createTag(name)
    setTagDialogOpen(false)
    showToast(`已创建标签「${created.name}」`)
    if (tagSyncError) void reloadTags()
  }

  const handleRenameTag = async (name: string) => {
    ensureOnline()
    if (!renamingTag) return

    const updated = await renameTag(renamingTag.id, name)
    setRenamingTag(null)
    showToast(`已重命名标签「${updated.name}」`)
    if (tagSyncError) void reloadTags()
  }

  const handleConfirmDeleteTag = async () => {
    if (!deleteTagTarget || deleteTagPendingRef.current) return

    deleteTagPendingRef.current = true
    setDeleteTagPending(true)
    setDeleteTagError(null)
    try {
      ensureOnline()
      const deletedName = deleteTagTarget.name
      await deleteTag(deleteTagTarget.id)
      setDeleteTagTarget(null)
      showToast(`已删除标签「${deletedName}」`)
      if (tagSyncError) void reloadTags()
    } catch (deleteFailure) {
      setDeleteTagError(getErrorMessage(deleteFailure, '删除标签失败，请稍后重试。'))
    } finally {
      deleteTagPendingRef.current = false
      setDeleteTagPending(false)
    }
  }

  const closeDeleteTagDialog = () => {
    if (deleteTagPendingRef.current) return
    setDeleteTagTarget(null)
    setDeleteTagError(null)
  }

  const handleToggleFavorite = async (id: string) => {
    try {
      ensureOnline()
      await trackPendingOperation(() => toggleFavorite(id))
    } catch (favoriteError) {
      showToast(getErrorMessage(favoriteError, '更新收藏状态失败。'), 'error')
    }
  }

  const handleSignOut = async () => {
    try {
      await trackPendingOperation(() => signOut())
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
            onNavigate={navigate}
            onOpenTags={() => setRoute({ page: 'categories', categoryTab: 'tags' })}
            totalTags={tags.length}
          />
        )
        break

      case 'resources':
        content = null
        break

      case 'categories':
        content = (
          <CategoriesPage
            key={route.categoryTab ?? 'categories'}
            initialTab={route.categoryTab}
            categories={categories}
            resources={resources}
            onOpenCategory={(categoryId) => setRoute({ page: 'resources', categoryId })}
            onNewCategory={() => setCategoryDialogOpen(true)}
            onEditCategory={setEditingCategory}
            onDeleteCategory={(target) => {
              setDeleteCategoryError(null)
              setDeleteCategoryTarget(target)
            }}
            tags={tags}
            tagSyncError={tagSyncError}
            tagSyncRetrying={tagSyncRetrying}
            onRetryTagSync={() => void reloadTags()}
            onNewTag={() => setTagDialogOpen(true)}
            onRenameTag={setRenamingTag}
            onDeleteTag={(target) => {
              setDeleteTagError(null)
              setDeleteTagTarget(target)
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
            <h1 className="text-lg font-semibold text-fg">资源不存在</h1>
            <p className="mt-2 text-sm text-muted">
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

  const resourceRoute = route.page === 'resources' ? route :
    route.page === 'detail' && returnTo.page === 'resources' ? returnTo : null

  return (
    <>
      <AppShell
        currentPage={currentPage}
        onAddResource={() => setDialogOpen(true)}
        onNavigate={navigate}
        detailOpen={route.page === 'detail'}
      >
        {status === 'ready' && resourceRoute && (
          <div hidden={route.page === 'detail'}>
            <ResourcesPage key={resourceRoute.categoryId ?? 'all'}
              resources={resources} categories={categories}
              initialCategoryId={resourceRoute.categoryId}
              onAdd={() => setDialogOpen(true)}
              onOpenResource={openResource}
              onToggleFavorite={(id) => void handleToggleFavorite(id)} />
          </div>
        )}
        {content}
      </AppShell>

      {(dialogOpen || editingResource) && (
        <AddResourceDialog
          key={`${activeUserId}:${editingResource?.id ?? 'create'}`}
          open
          userId={activeUserId}
          categories={categories}
          mode={editingResource ? 'edit' : 'create'}
          initialResource={editingResource ?? undefined}
          initialCategoryId={route.page === 'resources' ? route.categoryId : undefined}
          onClose={() => {
            setDialogOpen(false)
            setEditingResource(null)
          }}
          onSubmit={editingResource ? handleUpdate : handleCreate}
          onCleanupWarning={(message) => showToast(message, 'error')}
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
                className="bg-danger hover:bg-danger-hover"
                onClick={() => void handleConfirmDelete()}
                disabled={deletePending}
              >
                {deletePending ? '删除中…' : '确认删除'}
              </Button>
            </div>
          }
        >
          <p className="text-sm leading-6 text-fg">
            确定删除「<span className="font-medium">{deleteTarget.title}</span>」吗？
          </p>
          <p className="mt-2 text-xs leading-5 text-muted">
            关联的标签关系和附件元数据会一并删除；标签本身会保留。
          </p>
          {deleteError && (
            <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-xs leading-5 text-danger">
              {deleteError}
            </p>
          )}
        </Modal>
      )}

      {(tagDialogOpen || renamingTag) && (
        <TagDialog
          key={renamingTag?.id ?? 'create'}
          open
          mode={renamingTag ? 'rename' : 'create'}
          initialTag={renamingTag ?? undefined}
          onClose={() => {
            setTagDialogOpen(false)
            setRenamingTag(null)
          }}
          onSubmit={renamingTag ? handleRenameTag : handleCreateTag}
        />
      )}

      {deleteTagTarget && (
        <Modal
          open
          title="删除标签"
          description="删除后无法恢复，请确认。"
          onClose={closeDeleteTagDialog}
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="secondary"
                onClick={closeDeleteTagDialog}
                disabled={deleteTagPending}
              >
                取消
              </Button>
              <Button
                className="bg-danger hover:bg-danger-hover"
                onClick={() => void handleConfirmDeleteTag()}
                disabled={deleteTagPending}
              >
                {deleteTagPending ? '删除中…' : '确认删除'}
              </Button>
            </div>
          }
        >
          <p className="text-sm leading-6 text-fg">
            确定删除标签「<span className="font-medium">{deleteTagTarget.name}</span>」吗？
          </p>
          <p className="mt-2 text-xs leading-5 text-muted">
            当前有{' '}
            {resources.filter((resource) => resource.tags.includes(deleteTagTarget.name)).length}{' '}
            条资源使用这个标签。
          </p>
          <p className="mt-1 text-xs leading-5 text-muted">
            删除标签只会解除资源与标签的关联，不会删除任何资源。
          </p>
          {deleteTagError && (
            <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-xs leading-5 text-danger">
              {deleteTagError}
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
                className="bg-danger hover:bg-danger-hover"
                onClick={() => void handleConfirmDeleteCategory()}
                disabled={deleteCategoryPending}
              >
                {deleteCategoryPending ? '删除中…' : '确认删除'}
              </Button>
            </div>
          }
        >
          <p className="text-sm leading-6 text-fg">
            确定删除「<span className="font-medium">{deleteCategoryTarget.name}</span>」吗？
          </p>
          <p className="mt-2 text-xs leading-5 text-muted">
            当前有{' '}
            {resources.filter((resource) => resource.categoryId === deleteCategoryTarget.id).length}{' '}
            条资源使用这个分类。
          </p>
          <p className="mt-1 text-xs leading-5 text-muted">
            删除分类不会删除这些资源，它们会保留并变为未分类。
          </p>
          {deleteCategoryError && (
            <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-xs leading-5 text-danger">
              {deleteCategoryError}
            </p>
          )}
        </Modal>
      )}

      {toast && <Toast message={toast.message} tone={toast.tone} />}
    </>
  )
}
