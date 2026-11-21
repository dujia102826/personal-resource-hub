export type PageId =
  | 'dashboard'
  | 'resources'
  | 'categories'
  | 'favorites'
  | 'settings'

export type Route =
  | { page: PageId; categoryId?: string }
  | { page: 'detail'; resourceId: string }