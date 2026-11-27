import { useSyncExternalStore } from 'react'
import { getInstallState, subscribeInstall, type InstallState } from './install'
import { getOnline, subscribeOnline } from './online'
import { getUpdateStatus, subscribeUpdate, type PwaUpdateStatus } from './updateManager'

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribeOnline, getOnline, () => true)
}

export function usePwaUpdateStatus(): PwaUpdateStatus {
  return useSyncExternalStore(subscribeUpdate, getUpdateStatus, () => 'idle')
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribeInstall, getInstallState, () => 'unavailable')
}