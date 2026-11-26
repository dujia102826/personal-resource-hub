import { useContext } from 'react'
import { ThemeContext } from '../contexts/themeContext'

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme 必须在 ThemeProvider 内使用')
  return value
}