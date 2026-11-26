export class DataServiceError extends Error {
  readonly code?: string

  constructor(message: string, code?: string) {
    super(message)
    this.name = 'DataServiceError'
    this.code = code
  }
}

/** RPC 可能已经在服务端提交，但客户端没有拿到可信结果。 */
export class ResourceCreateAmbiguousError extends DataServiceError {
  constructor(message = '提交结果尚未确认，资源可能已经保存。请直接重试，重试不会重复创建。') {
    super(message, 'AMBIGUOUS_CREATE')
    this.name = 'ResourceCreateAmbiguousError'
  }
}

export function isAmbiguousResourceCreateError(
  error: unknown,
): error is ResourceCreateAmbiguousError {
  return error instanceof ResourceCreateAmbiguousError
}

/**
 * 只把能够证明创建事务已失败的数据库错误视为确定失败。
 * PGRST、网关、网络、未知 SQLSTATE 一律保守地视为结果不确定。
 */
const DEFINITIVE_RESOURCE_CREATE_CODES = new Set([
  '22023', // 参数/标签校验失败
  '42501', // 权限、RLS 或创建触发器拒绝
  '23503', // 分类等外键不存在
  '23505', // 唯一约束（例如请求冲突）
  '23514', // CHECK 约束
  'PT409', // 同 request_id 不同 payload
])

export function isDefinitiveResourceCreateError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && DEFINITIVE_RESOURCE_CREATE_CODES.has(code)
}

interface PostgrestLikeError {
  message?: string
  code?: string
  details?: string
  hint?: string
}

const ERROR_MESSAGES: Record<string, string> = {
  '23505': '已存在相同的数据，请换一个名称后再试。',
  '23503': '关联的数据不存在，或不属于当前用户。',
  '23514': '提交的内容不符合要求，请检查后重试。',
  '42501': '没有权限执行该操作，请确认已登录且操作的是自己的数据。',
  '22023': '提交的参数无效，请检查后重试。',
  PT409: '该请求标识已有不同内容的资源，请先核对已有资源，或明确放弃本次创建。',
  PGRST116: '没有找到对应的数据。',
}

export function toDataServiceError(
  error: unknown,
  fallback = '操作失败，请稍后重试。',
): DataServiceError {
  if (error instanceof DataServiceError) return error

  if (error && typeof error === 'object') {
    const err = error as PostgrestLikeError
    const mapped = err.code ? ERROR_MESSAGES[err.code] : undefined
    if (mapped) return new DataServiceError(mapped, err.code)

    if (error instanceof Error && error.message) {
      return new DataServiceError(error.message, err.code)
    }
    if (err.message) return new DataServiceError(err.message, err.code)
  }

  return new DataServiceError(fallback)
}

export function getErrorMessage(error: unknown, fallback?: string) {
  return toDataServiceError(error, fallback).message
}