export type PageId =
  | 'dashboard'
  | 'resources'
  | 'categories'
  | 'favorites'
  | 'settings'

export type Route =
  | { page: PageId; categoryId?: string; categoryTab?: 'categories' | 'tags' }
  | { page: 'detail'; resourceId: string }
