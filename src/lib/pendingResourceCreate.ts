import type { NewResource } from '../types/resource'

export const PENDING_CREATE_VERSION = 1
export const PENDING_CREATE_TTL_MS = 24 * 60 * 60 * 1000
const PENDING_CREATE_PREFIX = 'prh:pending-resource-create:v1:'

export interface PendingCreateDraft {
  version: typeof PENDING_CREATE_VERSION
  userId: string
  requestId: string
  payload: NewResource
  createdAt: number
}

export type PendingReadResult =
  | { status: 'none' | 'corrupt' | 'unavailable' }
  | { status: 'pending' | 'expired'; draft: PendingCreateDraft }

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function sessionStorageOrNull(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null
    return window.sessionStorage
  } catch {
    return null
  }
}

export function pendingCreateKey(userId: string) {
  return `${PENDING_CREATE_PREFIX}${encodeURIComponent(userId)}`
}

function isNewResourcePayload(value: unknown): value is NewResource {
  if (!value || typeof value !== 'object') return false
  const payload = value as Partial<NewResource>
  return (
    typeof payload.title === 'string' &&
    typeof payload.url === 'string' &&
    typeof payload.type === 'string' &&
    typeof payload.description === 'string' &&
    typeof payload.note === 'string' &&
    Array.isArray(payload.tags) &&
    payload.tags.every((tag) => typeof tag === 'string') &&
    (payload.categoryId === null || typeof payload.categoryId === 'string')
  )
}

function isDraft(value: unknown, userId: string): value is PendingCreateDraft {
  if (!value || typeof value !== 'object') return false
  const draft = value as Partial<PendingCreateDraft>
  return (
    draft.version === PENDING_CREATE_VERSION &&
    draft.userId === userId &&
    typeof draft.requestId === 'string' &&
    draft.requestId.length > 0 &&
    typeof draft.createdAt === 'number' &&
    Number.isFinite(draft.createdAt) &&
    isNewResourcePayload(draft.payload)
  )
}

/** 读取当前用户待确认创建请求；损坏记录不会自动清理，也不会生成新 key。 */
export function loadPendingCreate(
  userId: string,
  storage: StorageLike | null = sessionStorageOrNull(),
): PendingReadResult {
  if (!storage) return { status: 'unavailable' }

  let raw: string | null
  try {
    raw = storage.getItem(pendingCreateKey(userId))
  } catch {
    return { status: 'unavailable' }
  }

  if (!raw) return { status: 'none' }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { status: 'corrupt' }
  }

  if (!isDraft(parsed, userId)) return { status: 'corrupt' }

  if (Date.now() - parsed.createdAt > PENDING_CREATE_TTL_MS) {
    // 过期不等于可以安全放弃：保留 requestId 和原始 payload，
    // 由用户明确选择重试或放弃。
    return { status: 'expired', draft: parsed }
  }

  return { status: 'pending', draft: parsed }
}

export function savePendingCreate(
  draft: PendingCreateDraft,
  storage: StorageLike | null = sessionStorageOrNull(),
): boolean {
  if (!storage) return false
  try {
    const serialized = JSON.stringify(draft)
    storage.setItem(pendingCreateKey(draft.userId), serialized)
    // 读回验证：setItem 不抛异常不代表浏览器真的保存成功。
    return storage.getItem(pendingCreateKey(draft.userId)) === serialized
  } catch {
    return false
  }
}

export function clearPendingCreate(
  userId: string,
  storage: StorageLike | null = sessionStorageOrNull(),
): boolean {
  if (!storage) return false
  try {
    storage.removeItem(pendingCreateKey(userId))
    // removeItem 在部分浏览器可能无操作；读回确认。
    return storage.getItem(pendingCreateKey(userId)) === null
  } catch {
    return false
  }
}
