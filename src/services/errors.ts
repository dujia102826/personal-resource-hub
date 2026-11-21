export class DataServiceError extends Error {
  readonly code?: string

  constructor(message: string, code?: string) {
    super(message)
    this.name = 'DataServiceError'
    this.code = code
  }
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