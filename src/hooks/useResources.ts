import { useContext } from 'react'
import { ResourcesContext } from '../contexts/resourcesContext'

export function useResources() {
  const context = useContext(ResourcesContext)
  if (!context) throw new Error('useResources 必须在 ResourcesProvider 内使用。')
  return context
}