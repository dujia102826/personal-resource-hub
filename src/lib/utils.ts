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

export const TAG_NAME_MAX_LENGTH = 30
export const MAX_RESOURCE_TAGS = 20
export const TAG_NAME_DELIMITER_PATTERN = /[,，、\s]/

/** 单个标签名称校验：与数据库规则保持一致。 */
export function getTagNameError(value: string): string | null {
  const name = value.trim()
  if (!name) return '请输入标签名称。'
  if ([...name].length > TAG_NAME_MAX_LENGTH) {
    return `标签名称不能超过 ${TAG_NAME_MAX_LENGTH} 个字符。`
  }
  if (TAG_NAME_DELIMITER_PATTERN.test(name)) {
    return '标签名称不能包含逗号、顿号或空白字符。'
  }
  return null
}

/** 标签输入支持中文逗号、英文逗号、顿号与空格分隔，并按不区分大小写去重。 */
export function splitTags(value: string) {
  const seen = new Set<string>()
  const tags: string[] = []

  for (const rawTag of value.split(TAG_NAME_DELIMITER_PATTERN)) {
    const tag = rawTag.trim()
    if (!tag) continue

    const key = tag.toLowerCase()
    if (seen.has(key)) continue

    seen.add(key)
    tags.push(tag)
  }

  return tags
}