import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CategoriesPage from '../../src/pages/CategoriesPage'
import DashboardPage from '../../src/pages/DashboardPage'
import FavoritesPage from '../../src/pages/FavoritesPage'
import ResourcesPage from '../../src/pages/ResourcesPage'
import SettingsPage from '../../src/pages/SettingsPage'
import ThemeProvider from '../../src/theme/ThemeProvider'
import { categories as demoCategories } from '../../src/data/categories'
import { initialResources } from '../../src/data/resources'
import type { Category, Resource, Tag } from '../../src/types/resource'
import '../../src/index.css'

type PageKey = 'dashboard' | 'resources' | 'categories' | 'favorites' | 'settings'

const calls: { name: string; arg?: unknown }[] = []
const record = (name: string, arg?: unknown) => {
  calls.push({ name, arg })
  ;(window as unknown as { __pages: { calls: typeof calls } }).__pages = { calls }
}
;(window as unknown as { __pages: { calls: typeof calls } }).__pages = { calls }

// 演示标签：从资源标签聚合，保证数量与资源一致
const demoTags: Tag[] = [...new Set(initialResources.flatMap((resource) => resource.tags))].map(
  (name, index) => ({ id: `tag-${index}`, name }),
)

export function PagesHarness() {
  const [page, setPage] = useState<PageKey>('resources')
  const [resources, setResources] = useState<Resource[]>(initialResources)
  const [categories] = useState<Category[]>(demoCategories)

  const toggleFavorite = (id: string) => {
    record('toggleFavorite', id)
    setResources((current) =>
      current.map((item) => (item.id === id ? { ...item, favorite: !item.favorite } : item)),
    )
  }

  return (
    <div>
      <nav aria-label="测试页面切换" className="flex flex-wrap gap-1 border-b border-line p-2">
        {(['dashboard', 'resources', 'categories', 'favorites', 'settings'] as PageKey[]).map(
          (key) => (
            <button
              key={key}
              type="button"
              id={`page-${key}`}
              aria-pressed={page === key}
              onClick={() => setPage(key)}
              className="rounded border border-line px-2 py-1 text-xs"
            >
              {key}
            </button>
          ),
        )}
      </nav>

      <div id="page-root" className="p-3">
        {page === 'dashboard' && (
          <DashboardPage
            resources={resources}
            categories={categories}
            onOpenResource={(id) => record('openResource', id)}
            onToggleFavorite={toggleFavorite}
            onNavigate={(next) => record('navigate', next)}
          />
        )}
        {page === 'resources' && (
          <ResourcesPage
            resources={resources}
            categories={categories}
            onOpenResource={(id) => record('openResource', id)}
            onToggleFavorite={toggleFavorite}
          />
        )}
        {page === 'categories' && (
          <CategoriesPage
            categories={categories}
            resources={resources}
            onOpenCategory={(id) => record('openCategory', id)}
            onNewCategory={() => record('newCategory')}
            onEditCategory={(category) => record('editCategory', category.id)}
            onDeleteCategory={(category) => record('deleteCategory', category.id)}
            tags={demoTags}
            tagSyncError={null}
            tagSyncRetrying={false}
            onRetryTagSync={() => record('retryTagSync')}
            onNewTag={() => record('newTag')}
            onRenameTag={(tag) => record('renameTag', tag.id)}
            onDeleteTag={(tag) => record('deleteTag', tag.id)}
          />
        )}
        {page === 'favorites' && (
          <FavoritesPage
            resources={resources}
            categories={categories}
            onOpenResource={(id) => record('openResource', id)}
            onToggleFavorite={toggleFavorite}
            onBrowseResources={() => record('navigate', 'resources')}
          />
        )}
        {page === 'settings' && (
          <SettingsPage
            mode="demo"
            userEmail={null}
            onResetDemo={() => {
              record('resetDemo')
              setResources(initialResources)
            }}
            onSignOut={() => record('signOut')}
          />
        )}
      </div>
    </div>
  )
}


const root = document.getElementById('root')
if (!root) throw new Error('missing #root')
createRoot(root).render(
  <ThemeProvider>
    <PagesHarness />
  </ThemeProvider>,
)