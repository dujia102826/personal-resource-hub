import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../types/database'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''

function isValidHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export const supabaseSetupIssues: string[] = [
  ...(supabaseUrl ? [] : ['缺少 VITE_SUPABASE_URL']),
  ...(supabaseAnonKey ? [] : ['缺少 VITE_SUPABASE_ANON_KEY']),
  ...(supabaseUrl && !isValidHttpUrl(supabaseUrl)
    ? ['VITE_SUPABASE_URL 不是有效的 http(s) 地址']
    : []),
]

export const isSupabaseConfigured = supabaseSetupIssues.length === 0

/**
 * 只有 URL 与 anon key 都存在时才创建客户端。
 * 未配置时保持为 null，应用会进入明确标注的演示模式，不会伪造连接。
 */
export const supabase: SupabaseClient<Database> | null = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: (url) => url.searchParams.get('prh-recovery') !== '1',
      },
    })
  : null

export class SupabaseNotConfiguredError extends Error {
  constructor() {
    super('Supabase 尚未配置，无法访问数据库。')
    this.name = 'SupabaseNotConfiguredError'
  }
}

export function requireSupabase(): SupabaseClient<Database> {
  if (!supabase) throw new SupabaseNotConfiguredError()
  return supabase
}
