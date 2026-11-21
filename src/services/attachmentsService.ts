import { requireSupabase } from '../lib/supabase'
import type { AttachmentRow } from '../types/database'
import type { Attachment } from '../types/resource'
import { toDataServiceError } from './errors'

export interface NewAttachment {
  resourceId: string
  fileName: string
  storagePath: string
  mimeType: string
  sizeBytes: number
}

function mapAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    resourceId: row.resource_id,
    fileName: row.file_name,
    storagePath: row.storage_path,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    createdAt: row.created_at,
  }
}

/** 附件元数据；文件本体上传（Storage）在后续阶段实现。 */
export async function listAttachments(resourceId: string): Promise<Attachment[]> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('attachments')
    .select('id, resource_id, file_name, storage_path, mime_type, size_bytes, created_at')
    .eq('resource_id', resourceId)
    .order('created_at', { ascending: true })

  if (error) throw toDataServiceError(error, '加载附件失败。')
  return ((data ?? []) as AttachmentRow[]).map(mapAttachment)
}

export async function createAttachment(input: NewAttachment): Promise<Attachment> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('attachments')
    .insert({
      resource_id: input.resourceId,
      file_name: input.fileName,
      storage_path: input.storagePath,
      mime_type: input.mimeType,
      size_bytes: input.sizeBytes,
    })
    .select('id, resource_id, file_name, storage_path, mime_type, size_bytes, created_at')
    .single()

  if (error) throw toDataServiceError(error, '保存附件信息失败。')
  return mapAttachment(data as AttachmentRow)
}

export async function deleteAttachment(id: string): Promise<void> {
  const client = requireSupabase()
  const { error } = await client.from('attachments').delete().eq('id', id)
  if (error) throw toDataServiceError(error, '删除附件失败。')
}