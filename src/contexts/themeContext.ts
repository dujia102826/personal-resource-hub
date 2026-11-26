import { createContext } from 'react'

/** 用户可选的主题偏好；'system' 表示跟随设备 */
export type ThemePreference = 'system' | 'light' | 'dark'

/** 实际生效的主题（system 解析后的结果） */
export type ResolvedTheme = 'light' | 'dark'

export interface ThemeContextValue {
  preference: ThemePreference
  resolved: ResolvedTheme
  setPreference: (next: ThemePreference) => void
}

export const THEME_STORAGE_KEY = 'prh:theme:v1'

export const ThemeContext = createContext<ThemeContextValue | null>(null)