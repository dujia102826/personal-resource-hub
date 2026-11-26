import {
  BookOpen,
  FileText,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Mic,
  Shapes,
  Video,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { RESOURCE_TYPES, type ResourceType } from '../types/resource'

export interface ResourceTypeMeta {
  value: ResourceType
  label: string
  icon: LucideIcon
  /** 语义色调：只使用设计系统令牌，不再直接写具体色阶 */
  badgeClass: string
}

/**
 * 类型徽章统一走语义令牌：主体用科技蓝系，少量中性/收藏色用于区分。
 * 具体色值由 src/index.css 的 CSS 变量提供。
 */
export const RESOURCE_TYPE_META: Record<ResourceType, ResourceTypeMeta> = {
  article: {
    value: 'article',
    label: '文章',
    icon: FileText,
    badgeClass: 'bg-brand-soft text-accent',
  },
  video: {
    value: 'video',
    label: '视频',
    icon: Video,
    badgeClass: 'bg-subtle text-fg',
  },
  tool: {
    value: 'tool',
    label: '工具',
    icon: Wrench,
    badgeClass: 'bg-brand-soft text-accent',
  },
  course: {
    value: 'course',
    label: '课程',
    icon: GraduationCap,
    badgeClass: 'bg-subtle text-fg',
  },
  document: {
    value: 'document',
    label: '文档',
    icon: BookOpen,
    badgeClass: 'bg-favorite-soft text-favorite-text',
  },
  website: {
    value: 'website',
    label: '网站',
    icon: Globe,
    badgeClass: 'bg-brand-soft text-accent',
  },
  podcast: {
    value: 'podcast',
    label: '播客',
    icon: Mic,
    badgeClass: 'bg-subtle text-fg',
  },
  image: {
    value: 'image',
    label: '图片',
    icon: ImageIcon,
    badgeClass: 'bg-subtle text-muted',
  },
  other: {
    value: 'other',
    label: '其他',
    icon: Shapes,
    badgeClass: 'bg-subtle text-muted',
  },
}

export const resourceTypeOptions = RESOURCE_TYPES.map((type) => RESOURCE_TYPE_META[type])