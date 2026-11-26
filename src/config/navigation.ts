import {
  FolderTree,
  Home,
  LibraryBig,
  Star,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import type { PageId } from '../types/navigation'

export interface NavItem {
  page: PageId
  label: string
  icon: LucideIcon
  /** 无障碍用的完整描述 */
  hint: string
}

/**
 * PRH 3.1 统一导航：首页 / 资源 / 分类 / 收藏 / 我的。
 * 内部 PageId 保留 settings，仅显示名称为「我的」。
 */
export const NAV_ITEMS: NavItem[] = [
  { page: 'dashboard', label: '首页', icon: Home, hint: '总览与快捷入口' },
  { page: 'resources', label: '资源', icon: LibraryBig, hint: '全部资源与筛选' },
  { page: 'categories', label: '分类', icon: FolderTree, hint: '分类与标签管理' },
  { page: 'favorites', label: '收藏', icon: Star, hint: '收藏的资源' },
  { page: 'settings', label: '我的', icon: UserRound, hint: '账号、主题与关于' },
]