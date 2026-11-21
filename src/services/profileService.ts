import { requireSupabase } from '../lib/supabase'
import type { ProfileRow } from '../types/database'
import { toDataServiceError } from './errors'

export interface Profile {
  id: string
  email: string | null
  displayName: string | null
}

function mapProfile(row: ProfileRow): Profile {
  return { id: row.id, email: row.email, displayName: row.display_name }
}

export async function getProfile(): Promise<Profile | null> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('profiles')
    .select('id, email, display_name')
    .maybeSingle()

  if (error) throw toDataServiceError(error, '加载用户资料失败。')
  return data ? mapProfile(data as ProfileRow) : null
}

export async function updateDisplayName(displayName: string): Promise<Profile> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('profiles')
    .update({ display_name: displayName.trim() })
    .select('id, email, display_name')
    .single()

  if (error) throw toDataServiceError(error, '更新用户资料失败。')
  return mapProfile(data as ProfileRow)
}