import type { CategoryAccent, ResourceType } from './resource'

export type ProfileRow = {
  id: string
  email: string | null
  display_name: string | null
  created_at: string
  updated_at: string
}

export type CategoryRow = {
  id: string
  user_id: string
  name: string
  description: string
  accent: CategoryAccent
  created_at: string
  updated_at: string
}

export type ResourceRow = {
  id: string
  user_id: string
  category_id: string | null
  title: string
  url: string
  type: ResourceType
  description: string
  note: string
  is_favorite: boolean
  request_id: string | null
  request_fingerprint: string | null
  created_at: string
  updated_at: string
}

export interface CreatedResourcePayload {
  id: string
  user_id: string
  type: ResourceType
  title: string
  url: string
  description: string
  note: string
  is_favorite: boolean
  category_id: string | null
  created_at: string
  updated_at: string
  tags: string[]
}

export type TagRow = {
  id: string
  user_id: string
  name: string
  created_at: string
  updated_at: string
}

export type ResourceTagRow = {
  resource_id: string
  tag_id: string
  created_at: string
  updated_at: string
}

export type AttachmentRow = {
  id: string
  user_id: string
  resource_id: string
  file_name: string
  storage_path: string
  mime_type: string
  size_bytes: number
  created_at: string
  updated_at: string
}

/**
 * 手写的 Database 类型，字段与 supabase/migrations 中的表结构保持一致。
 * 修改 Migration 后需要同步更新这里。
 */
export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow
        Insert: {
          id?: string
          email?: string | null
          display_name?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          email?: string | null
          display_name?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      categories: {
        Row: CategoryRow
        Insert: {
          id?: string
          user_id?: string
          name: string
          description?: string
          accent?: CategoryAccent
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          description?: string
          accent?: CategoryAccent
          updated_at?: string
        }
        Relationships: []
      }
      resources: {
        Row: ResourceRow
        Insert: {
          id?: string
          user_id?: string
          category_id?: string | null
          title: string
          url: string
          type?: ResourceType
          description?: string
          note?: string
          is_favorite?: boolean
          request_id?: string | null
          request_fingerprint?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          title?: string
          url?: string
          type?: ResourceType
          description?: string
          note?: string
          is_favorite?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      tags: {
        Row: TagRow
        Insert: {
          id?: string
          user_id?: string
          name: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      resource_tags: {
        Row: ResourceTagRow
        Insert: {
          resource_id: string
          tag_id: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          updated_at?: string
        }
        Relationships: []
      }
      attachments: {
        Row: AttachmentRow
        Insert: {
          id?: string
          user_id?: string
          resource_id: string
          file_name: string
          storage_path: string
          mime_type?: string
          size_bytes?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          file_name?: string
          storage_path?: string
          mime_type?: string
          size_bytes?: number
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: { [_ in never]: never }
    Functions: {
      create_resource: {
        Args: {
          p_title: string
          p_url: string
          p_type: ResourceType
          p_description?: string
          p_note?: string
          p_category_id?: string | null
          p_tags?: string[]
        }
        Returns: string
      }
      create_resource_v2: {
        Args: {
          p_title: string
          p_url: string
          p_type: ResourceType
          p_description?: string
          p_note?: string
          p_category_id?: string | null
          p_tags?: string[]
          p_request_id: string
        }
        Returns: CreatedResourcePayload
      }
    }
    Enums: {
      resource_type: ResourceType
    }
    CompositeTypes: { [_ in never]: never }
  }
}