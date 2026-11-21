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
  badgeClass: string
}

export const RESOURCE_TYPE_META: Record<ResourceType, ResourceTypeMeta> = {
  article: {
    value: 'article',
    label: '文章',
    icon: FileText,
    badgeClass: 'bg-sky-50 text-sky-700',
  },
  video: {
    value: 'video',
    label: '视频',
    icon: Video,
    badgeClass: 'bg-rose-50 text-rose-700',
  },
  tool: {
    value: 'tool',
    label: '工具',
    icon: Wrench,
    badgeClass: 'bg-emerald-50 text-emerald-700',
  },
  course: {
    value: 'course',
    label: '课程',
    icon: GraduationCap,
    badgeClass: 'bg-violet-50 text-violet-700',
  },
  document: {
    value: 'document',
    label: '文档',
    icon: BookOpen,
    badgeClass: 'bg-amber-50 text-amber-700',
  },
  website: {
    value: 'website',
    label: '网站',
    icon: Globe,
    badgeClass: 'bg-indigo-50 text-indigo-700',
  },
  podcast: {
    value: 'podcast',
    label: '播客',
    icon: Mic,
    badgeClass: 'bg-orange-50 text-orange-700',
  },
  image: {
    value: 'image',
    label: '图片',
    icon: ImageIcon,
    badgeClass: 'bg-teal-50 text-teal-700',
  },
  other: {
    value: 'other',
    label: '其他',
    icon: Shapes,
    badgeClass: 'bg-slate-100 text-slate-600',
  },
}

export const resourceTypeOptions = RESOURCE_TYPES.map((type) => RESOURCE_TYPE_META[type])