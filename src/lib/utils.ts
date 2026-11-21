import type { Resource } from '../types/resource'

export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ')
}

function pad(value: number) {
  return String(value).padStart(2, '0')
}

/** 2026-11-20 */
export function formatDate(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 2026年11月20日 */
export function formatDateLong(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** 按添加时间倒序，新添加的排在最前 */
export function sortByNewest(resources: Resource[]) {
  return [...resources].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )
}

/** 标签输入支持中文逗号、英文逗号、顿号与空格分隔 */
export function splitTags(value: string) {
  const tags = value
    .split(/[,，、\s]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
  return [...new Set(tags)]
}