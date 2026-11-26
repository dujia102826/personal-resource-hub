import type { CategoryAccent } from '../types/resource'

interface AccentStyle {
  /** 分类色点 */
  dot: string
  /** 分类徽标底色/字色 */
  surface: string
}

/**
 * 分类强调色统一收敛到语义令牌，只保留蓝系与少量中性/收藏色，
 * 符合「低饱和科技蓝」的整体基调。
 */
export const CATEGORY_ACCENTS: Record<CategoryAccent, AccentStyle> = {
  indigo: { dot: 'bg-primary', surface: 'bg-brand-soft text-accent' },
  emerald: { dot: 'bg-brand', surface: 'bg-brand-soft text-accent' },
  amber: { dot: 'bg-favorite', surface: 'bg-favorite-soft text-favorite-text' },
  sky: { dot: 'bg-primary/60', surface: 'bg-subtle text-fg' },
  rose: { dot: 'bg-danger', surface: 'bg-danger-soft text-danger' },
  violet: { dot: 'bg-brand/70', surface: 'bg-subtle text-fg' },
}

export const ACCENT_LABELS: Record<CategoryAccent, string> = {
  indigo: '靛蓝',
  emerald: '翠绿',
  amber: '琥珀',
  sky: '天蓝',
  rose: '玫红',
  violet: '紫罗兰',
}