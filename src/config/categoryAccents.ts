import type { CategoryAccent } from '../types/resource'

interface AccentStyle {
  dot: string
  surface: string
}

export const CATEGORY_ACCENTS: Record<CategoryAccent, AccentStyle> = {
  indigo: { dot: 'bg-indigo-500', surface: 'bg-indigo-50 text-indigo-700' },
  emerald: { dot: 'bg-emerald-500', surface: 'bg-emerald-50 text-emerald-700' },
  amber: { dot: 'bg-amber-500', surface: 'bg-amber-50 text-amber-700' },
  sky: { dot: 'bg-sky-500', surface: 'bg-sky-50 text-sky-700' },
  rose: { dot: 'bg-rose-500', surface: 'bg-rose-50 text-rose-700' },
  violet: { dot: 'bg-violet-500', surface: 'bg-violet-50 text-violet-700' },
}
export const ACCENT_LABELS: Record<CategoryAccent, string> = {
  indigo: '靛蓝',
  emerald: '翠绿',
  amber: '琥珀',
  sky: '天蓝',
  rose: '玫红',
  violet: '紫罗兰',
}
