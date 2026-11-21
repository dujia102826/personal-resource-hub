import {
  FolderTree,
  LayoutDashboard,
  Library,
  Settings,
  Star,
  type LucideIcon,
} from 'lucide-react'
import type { PageId } from '../types/navigation'

export interface NavItem {
  page: PageId
  label: string
  icon: LucideIcon
}

export const NAV_ITEMS: NavItem[] = [
  { page: 'dashboard', label: '概览', icon: LayoutDashboard },
  { page: 'resources', label: '全部资源', icon: Library },
  { page: 'categories', label: '分类管理', icon: FolderTree },
  { page: 'favorites', label: '收藏夹', icon: Star },
  { page: 'settings', label: '设置', icon: Settings },
]